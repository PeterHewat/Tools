/**
 * A small zip writer and reader: what Export all writes and Import reads.
 *
 * Writing: one local header and the data per entry, then the central directory and the end
 * record. Names are UTF-8 (flag bit 11). An entry is deflated (method 8) when a deflater is given
 * and the result is smaller, else stored (method 0). No data descriptors, no zip64.
 *
 * Reading trusts the central directory for names, sizes, methods and offsets, since an entry
 * written with a data descriptor (flag bit 3) leaves its sizes out of the local header. Every
 * offset and length is checked against the bytes, so a damaged zip is a named problem rather than
 * a throw. Compression is injected (`streamDeflate` / `streamInflate` in the browser), so the code
 * is pure and the tests can use Node's zlib.
 */

/** Raw deflate (no zlib header). */
export type Deflate = (data: Uint8Array) => Promise<Uint8Array>;
/**
 * Raw inflate. With a `limit`, it may stop early once its output passes that many bytes: it then
 * returns more than `limit` bytes (or rejects), never a silently cut result of `limit` or fewer.
 */
export type Inflate = (data: Uint8Array, limit?: number) => Promise<Uint8Array>;

const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const END = 0x06054b50;
const END64_LOCATOR = 0x07064b50;
const UTF8_FLAG = 0x0800;
const ENCRYPTED_FLAG = 0x0001;
const STORED = 0;
const DEFLATED = 8;

const concat = (chunks: readonly Uint8Array[], total: number) => {
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
};

/** How much is written to a compression stream at a time. */
const SLICE = 16 * 1024;

/**
 * Runs `data` through a compression transform, reading at most just past `limit` bytes. Browsers
 * inflate all of one written chunk before anything can be read, so the input goes in slices: once
 * the output passes `limit`, nothing more is written, and at most one slice's output is held.
 */
export async function runTransform(
  data: Uint8Array,
  stream: TransformStream<BufferSource, Uint8Array>,
  limit: number
): Promise<Uint8Array> {
  const writer = stream.writable.getWriter();
  const reader = stream.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  let stop = false;
  const reading = (async () => {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      chunks.push(value);
      total += value.length;
      if (total > limit) {
        stop = true;
        await reader.cancel().catch(() => {});
        return;
      }
    }
  })();
  // Awaited below; this only keeps an early failure from being reported as unhandled.
  reading.catch(() => {});
  try {
    for (let at = 0; at < data.length && !stop; at += SLICE)
      await writer.write(data.subarray(at, at + SLICE) as Uint8Array<ArrayBuffer>);
    if (!stop) await writer.close();
  } catch {
    // The stream failed or was cancelled; the reading side says which.
  }
  await reading;
  return concat(chunks, total);
}

const supported = (make: () => unknown) => {
  try {
    make();
    return true;
  } catch {
    return false;
  }
};

/** `CompressionStream("deflate-raw")`, where the browser has it. */
export const streamDeflate: Deflate | null =
  typeof CompressionStream === "function" && supported(() => new CompressionStream("deflate-raw"))
    ? (data) => runTransform(data, new CompressionStream("deflate-raw"), Infinity)
    : null;

/** `DecompressionStream("deflate-raw")`, where the browser has it. */
export const streamInflate: Inflate | null =
  typeof DecompressionStream === "function" &&
  supported(() => new DecompressionStream("deflate-raw"))
    ? (data, limit = Infinity) => runTransform(data, new DecompressionStream("deflate-raw"), limit)
    : null;

let crcTable: Uint32Array | null = null;

/** CRC-32 (IEEE), as zip uses it. */
export function crc32(data: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) crc = crcTable[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** A local time as MS-DOS packs it: to 2 seconds, clamped to 1980–2107. */
export function dosTime(date: Date): { time: number; date: number } {
  const year = date.getFullYear();
  if (Number.isNaN(year) || year < 1980) return { time: 0, date: (1 << 5) | 1 };
  if (year > 2107) return { time: (23 << 11) | (59 << 5) | 29, date: (127 << 9) | (12 << 5) | 31 };
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1),
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

/** The local time an MS-DOS time and date stand for. */
export function fromDosTime(time: number, date: number): Date {
  return new Date(
    (date >> 9) + 1980,
    ((date >> 5) & 0xf) - 1,
    date & 0x1f,
    time >> 11,
    (time >> 5) & 0x3f,
    (time & 0x1f) * 2
  );
}

export interface ZipInput {
  name: string;
  data: Uint8Array;
  modified: Date;
}

/** A zip of `entries`, in order. */
export async function writeZip(
  entries: readonly ZipInput[],
  deflate: Deflate | null
): Promise<Uint8Array> {
  if (entries.length > 0xfffe) throw new RangeError("Too many files for a zip.");
  const encoder = new TextEncoder();
  const parts: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = encoder.encode(entry.name);
    const crc = crc32(entry.data);
    let method = STORED;
    let body = entry.data;
    if (deflate && entry.data.length > 0) {
      const packed = await deflate(entry.data);
      if (packed.length < entry.data.length) {
        method = DEFLATED;
        body = packed;
      }
    }
    if (offset + body.length > 0xfffffffe || entry.data.length > 0xfffffffe)
      throw new RangeError("The zip would be too large.");
    const { time, date } = dosTime(entry.modified);
    const version = method === DEFLATED ? 20 : 10;

    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, LOCAL, true);
    lv.setUint16(4, version, true);
    lv.setUint16(6, UTF8_FLAG, true);
    lv.setUint16(8, method, true);
    lv.setUint16(10, time, true);
    lv.setUint16(12, date, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, body.length, true);
    lv.setUint32(22, entry.data.length, true);
    lv.setUint16(26, name.length, true);
    local.set(name, 30);

    const central = new Uint8Array(46 + name.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, CENTRAL, true);
    cv.setUint16(4, version, true);
    cv.setUint16(6, version, true);
    cv.setUint16(8, UTF8_FLAG, true);
    cv.setUint16(10, method, true);
    cv.setUint16(12, time, true);
    cv.setUint16(14, date, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, body.length, true);
    cv.setUint32(24, entry.data.length, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    central.set(name, 46);

    parts.push(local, body);
    centrals.push(central);
    offset += local.length + body.length;
  }
  const centralSize = centrals.reduce((n, c) => n + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, END, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  const all = [...parts, ...centrals, end];
  return concat(
    all,
    all.reduce((n, c) => n + c.length, 0)
  );
}

export interface ZipEntry {
  name: string;
  data: Uint8Array;
  modified: Date;
}

export type ZipRead =
  | {
      ok: true;
      /** The entries wanted, read and checked. */
      entries: ZipEntry[];
      /** The names of the other entries, never inflated or checked. */
      skipped: string[];
    }
  | { ok: false; problem: string };

const DAMAGED = "It is not a zip file, or it is damaged.";
const ZIP64 = "It uses zip64, which Notes does not read.";

/** Code page 437's upper half, for names written without the UTF-8 flag that are not UTF-8. */
const CP437 =
  "ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■ ";

function decodeName(bytes: Uint8Array, utf8: boolean): string {
  try {
    return new TextDecoder("utf-8", { fatal: !utf8 }).decode(bytes);
  } catch {
    let s = "";
    for (const b of bytes) s += b < 0x80 ? String.fromCharCode(b) : CP437[b - 0x80];
    return s;
  }
}

const formatSize = (bytes: number) =>
  bytes >= 1024 * 1024 ? `${Math.round(bytes / (1024 * 1024))} MB` : `${bytes} bytes`;

interface CentralEntry {
  name: string;
  flags: number;
  method: number;
  time: number;
  date: number;
  crc: number;
  packed: number;
  size: number;
  offset: number;
}

/**
 * The files in a zip, in central directory order, without directory entries. Refuses zip64 in the
 * end record or the central directory. Of the entries `want` takes (all, without it), refuses
 * encryption, methods other than stored and deflated (and deflated with no `inflate`), more than
 * `maxTotal` bytes unpacked (it stops there), and an entry whose size or checksum does not match.
 * The other entries are only named.
 */
export async function readZip(
  bytes: Uint8Array,
  options: { inflate: Inflate | null; maxTotal: number; want?: (name: string) => boolean }
): Promise<ZipRead> {
  const fail = (problem: string): ZipRead => ({ ok: false, problem });
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const fits = (at: number, length: number) =>
    at >= 0 && length >= 0 && at + length <= bytes.length;

  // The end record: 22 bytes and a comment of up to 65535, found from the back.
  let end = -1;
  for (let at = bytes.length - 22; at >= 0 && at >= bytes.length - 22 - 0xffff; at--) {
    if (v.getUint32(at, true) === END && at + 22 + v.getUint16(at + 20, true) <= bytes.length) {
      end = at;
      break;
    }
  }
  if (end < 0) return fail(DAMAGED);
  if (end >= 20 && v.getUint32(end - 20, true) === END64_LOCATOR) return fail(ZIP64);
  const count = v.getUint16(end + 10, true);
  const centralSize = v.getUint32(end + 12, true);
  const centralOffset = v.getUint32(end + 16, true);
  if (count === 0xffff || centralSize === 0xffffffff || centralOffset === 0xffffffff)
    return fail(ZIP64);
  if (!fits(centralOffset, centralSize) || centralOffset + centralSize > end) return fail(DAMAGED);

  const central: CentralEntry[] = [];
  const skipped: string[] = [];
  const centralEnd = centralOffset + centralSize;
  let at = centralOffset;
  for (let i = 0; i < count; i++) {
    if (!fits(at, 46) || at + 46 > centralEnd || v.getUint32(at, true) !== CENTRAL)
      return fail(DAMAGED);
    const nameLength = v.getUint16(at + 28, true);
    const next = at + 46 + nameLength + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
    if (next > centralEnd) return fail(DAMAGED);
    const entry: CentralEntry = {
      flags: v.getUint16(at + 8, true),
      name: "",
      method: v.getUint16(at + 10, true),
      time: v.getUint16(at + 12, true),
      date: v.getUint16(at + 14, true),
      crc: v.getUint32(at + 16, true),
      packed: v.getUint32(at + 20, true),
      size: v.getUint32(at + 24, true),
      offset: v.getUint32(at + 42, true),
    };
    entry.name = decodeName(
      bytes.subarray(at + 46, at + 46 + nameLength),
      (entry.flags & UTF8_FLAG) !== 0
    );
    if (entry.packed === 0xffffffff || entry.size === 0xffffffff || entry.offset === 0xffffffff)
      return fail(ZIP64);
    // A name ending in "/" is a directory.
    if (!entry.name.endsWith("/")) {
      if (options.want && !options.want(entry.name)) skipped.push(entry.name);
      else central.push(entry);
    }
    at = next;
  }

  for (const e of central) {
    if (e.flags & ENCRYPTED_FLAG) return fail(`“${e.name}” is encrypted.`);
    if (e.method !== STORED && e.method !== DEFLATED)
      return fail(`“${e.name}” is compressed in a way Notes cannot read.`);
    if (e.method === DEFLATED && !options.inflate)
      return fail(`“${e.name}” is compressed, and this browser cannot unpack it.`);
  }
  const tooMuch = fail(`It holds more than ${formatSize(options.maxTotal)} unpacked.`);
  if (central.reduce((n, e) => n + e.size, 0) > options.maxTotal) return tooMuch;

  const entries: ZipEntry[] = [];
  let total = 0;
  for (const e of central) {
    const damaged = fail(`“${e.name}” is damaged.`);
    if (!fits(e.offset, 30) || v.getUint32(e.offset, true) !== LOCAL) return damaged;
    const start =
      e.offset + 30 + v.getUint16(e.offset + 26, true) + v.getUint16(e.offset + 28, true);
    if (!fits(start, e.packed)) return damaged;
    const packed = bytes.subarray(start, start + e.packed);
    let data: Uint8Array;
    if (e.method === STORED) data = packed;
    else {
      try {
        data = await options.inflate!(packed, e.size);
      } catch {
        return damaged;
      }
    }
    total += data.length;
    if (total > options.maxTotal) return tooMuch;
    if (data.length !== e.size || crc32(data) !== e.crc) return damaged;
    entries.push({ name: e.name, data, modified: fromDosTime(e.time, e.date) });
  }
  return { ok: true, entries, skipped };
}
