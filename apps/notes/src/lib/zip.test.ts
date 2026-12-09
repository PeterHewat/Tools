import { expect, test } from "bun:test";
// The platform streams: happy-dom, registered for the DOM tests, puts its own on the globals.
import { TransformStream as PlatformTransform } from "node:stream/web";
import { deflateRawSync, inflateRawSync } from "node:zlib";
import {
  crc32,
  dosTime,
  fromDosTime,
  readZip,
  runTransform,
  streamDeflate,
  streamInflate,
  writeZip,
  type Deflate,
  type Inflate,
  type ZipInput,
} from "./zip.js";

const utf8 = (s: string) => new TextEncoder().encode(s);
const deflate: Deflate = async (data) => new Uint8Array(deflateRawSync(data));
const inflate: Inflate = async (data) => new Uint8Array(inflateRawSync(data));
const options = { inflate, maxTotal: 1024 * 1024 };

const when = new Date(2026, 11, 8, 9, 30, 14);
const files: ZipInput[] = [
  {
    name: "Shopping.md",
    data: utf8("# Shopping\n\n- milk\n- milk\n- milk\n- milk\n"),
    modified: when,
  },
  { name: "Ünïcode 😀.md", data: utf8("héllo"), modified: new Date(2001, 0, 2, 3, 4, 6) },
  { name: "empty.md", data: new Uint8Array(0), modified: when },
];

const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);
/** The offset of the central directory, from the end record (no comment). */
const centralStart = (zip: Uint8Array) => view(zip).getUint32(zip.length - 22 + 16, true);

test("crc32", () => {
  expect(crc32(utf8("123456789"))).toBe(0xcbf43926);
  expect(crc32(new Uint8Array(0))).toBe(0);
});

test("DOS times keep local time to 2 seconds", () => {
  const d = new Date(2026, 11, 8, 9, 30, 15);
  const { time, date } = dosTime(d);
  expect(fromDosTime(time, date)).toEqual(new Date(2026, 11, 8, 9, 30, 14));
  expect(fromDosTime(dosTime(when).time, dosTime(when).date)).toEqual(when);
});

test("DOS times clamp to the years a zip can hold", () => {
  const early = dosTime(new Date(1970, 0, 1));
  expect(fromDosTime(early.time, early.date)).toEqual(new Date(1980, 0, 1, 0, 0, 0));
  const late = dosTime(new Date(2200, 5, 1));
  expect(fromDosTime(late.time, late.date)).toEqual(new Date(2107, 11, 31, 23, 59, 58));
});

for (const [label, d] of [
  ["stored", null],
  ["deflated", deflate],
] as const) {
  test(`write then read gives the same files, ${label}`, async () => {
    const zip = await writeZip(files, d);
    const read = await readZip(zip, options);
    if (!read.ok) throw new Error(read.problem);
    expect(read.entries.map((e) => e.name)).toEqual(files.map((f) => f.name));
    read.entries.forEach((e, i) => {
      expect(e.data).toEqual(files[i].data);
      expect(e.modified).toEqual(files[i].modified);
    });
  });
}

test("writeZip deflates only what gets smaller, with UTF-8 names", async () => {
  const zip = await writeZip(files, deflate);
  const v = view(zip);
  let at = centralStart(zip);
  const methods: number[] = [];
  for (let i = 0; i < files.length; i++) {
    expect(v.getUint32(at, true)).toBe(0x02014b50);
    expect(v.getUint16(at + 8, true) & 0x0800).toBe(0x0800);
    methods.push(v.getUint16(at + 10, true));
    at += 46 + v.getUint16(at + 28, true) + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
  expect(methods).toEqual([8, 0, 0]);
});

/** A zip whose one entry uses a data descriptor (flag bit 3), as streaming writers make. */
async function descriptorZip(): Promise<Uint8Array> {
  const name = utf8("dir/Streamed.md");
  const data = utf8("streamed text, streamed text, streamed text");
  const packed = new Uint8Array(deflateRawSync(data));
  const crc = crc32(data);
  const { time, date } = dosTime(when);
  const local = new Uint8Array(30 + name.length);
  const lv = view(local);
  lv.setUint32(0, 0x04034b50, true);
  lv.setUint16(4, 20, true);
  lv.setUint16(6, 0x0808, true);
  lv.setUint16(8, 8, true);
  lv.setUint16(10, time, true);
  lv.setUint16(12, date, true);
  lv.setUint16(26, name.length, true);
  local.set(name, 30);
  const descriptor = new Uint8Array(16);
  const dv = view(descriptor);
  dv.setUint32(0, 0x08074b50, true);
  dv.setUint32(4, crc, true);
  dv.setUint32(8, packed.length, true);
  dv.setUint32(12, data.length, true);
  const central = new Uint8Array(46 + name.length);
  const cv = view(central);
  cv.setUint32(0, 0x02014b50, true);
  cv.setUint16(4, 20, true);
  cv.setUint16(6, 20, true);
  cv.setUint16(8, 0x0808, true);
  cv.setUint16(10, 8, true);
  cv.setUint16(12, time, true);
  cv.setUint16(14, date, true);
  cv.setUint32(16, crc, true);
  cv.setUint32(20, packed.length, true);
  cv.setUint32(24, data.length, true);
  cv.setUint16(28, name.length, true);
  central.set(name, 46);
  const cdStart = local.length + packed.length + descriptor.length;
  const end = new Uint8Array(22 + 5);
  const ev = view(end);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, 1, true);
  ev.setUint16(10, 1, true);
  ev.setUint32(12, central.length, true);
  ev.setUint32(16, cdStart, true);
  ev.setUint16(20, 5, true);
  end.set(utf8("hello"), 22);
  const out = new Uint8Array(cdStart + central.length + end.length);
  out.set(local, 0);
  out.set(packed, local.length);
  out.set(descriptor, local.length + packed.length);
  out.set(central, cdStart);
  out.set(end, cdStart + central.length);
  return out;
}

test("reads entries written with a data descriptor, past a comment", async () => {
  const read = await readZip(await descriptorZip(), options);
  if (!read.ok) throw new Error(read.problem);
  expect(read.entries).toHaveLength(1);
  expect(read.entries[0].name).toBe("dir/Streamed.md");
  expect(new TextDecoder().decode(read.entries[0].data)).toBe(
    "streamed text, streamed text, streamed text"
  );
  expect(read.entries[0].modified).toEqual(when);
});

test("skips directory entries", async () => {
  const zip = await writeZip(
    [
      { name: "folder/", data: new Uint8Array(0), modified: when },
      { name: "folder/a.md", data: utf8("a"), modified: when },
    ],
    null
  );
  const read = await readZip(zip, options);
  expect(read.ok && read.entries.map((e) => e.name)).toEqual(["folder/a.md"]);
});

/** Sets a field of the first central directory entry. */
function patchCentral(zip: Uint8Array, offset: number, value: number, size: 2 | 4) {
  const copy = zip.slice();
  const at = centralStart(copy) + offset;
  if (size === 2) view(copy).setUint16(at, value, true);
  else view(copy).setUint32(at, value, true);
  return copy;
}

const problem = async (
  zip: Uint8Array,
  opts: { inflate: Inflate | null; maxTotal: number } = options
) => {
  const read = await readZip(zip, opts);
  return read.ok ? null : read.problem;
};

test("refuses zip64", async () => {
  const zip = await writeZip(files, null);
  expect(await problem(patchCentral(zip, 24, 0xffffffff, 4))).toContain("zip64");
  const counts = zip.slice();
  view(counts).setUint16(counts.length - 22 + 10, 0xffff, true);
  expect(await problem(counts)).toContain("zip64");
});

test("refuses other compression methods, naming the file", async () => {
  const zip = await writeZip(files, null);
  const p = await problem(patchCentral(zip, 10, 12, 2));
  expect(p).toContain("Shopping.md");
  expect(p).toContain("compressed in a way");
});

test("refuses a deflated entry when nothing can inflate it", async () => {
  const zip = await writeZip(files, deflate);
  const p = await problem(zip, { inflate: null, maxTotal: 1024 * 1024 });
  expect(p).toContain("Shopping.md");
  expect(p).toContain("browser");
});

test("refuses encrypted entries", async () => {
  const zip = await writeZip(files, null);
  expect(await problem(patchCentral(zip, 8, 0x0801, 2))).toContain("encrypted");
});

test("refuses more than maxTotal unpacked, from the declared sizes", async () => {
  const zip = await writeZip(files, deflate);
  const total = files.reduce((n, f) => n + f.data.length, 0);
  expect(await problem(zip, { inflate, maxTotal: total })).toBeNull();
  expect(await problem(zip, { inflate, maxTotal: total - 1 })).toContain("more than");
});

test("stops at maxTotal when the declared sizes lie", async () => {
  const big = new Uint8Array(4000);
  const zip = await writeZip([{ name: "bomb.md", data: big, modified: when }], deflate);
  // Declare 10 bytes; the entry inflates to far more.
  let calls = 0;
  const counted: Inflate = async (data, limit) => {
    calls++;
    return new Uint8Array(
      inflateRawSync(data, limit === undefined ? {} : { maxOutputLength: limit + 1 })
    );
  };
  const p = await problem(patchCentral(zip, 24, 10, 4), { inflate: counted, maxTotal: 100 });
  expect(calls).toBe(1);
  expect(p).toContain("bomb.md");
});

test("entries it does not want are listed by name, never inflated or checked", async () => {
  const zip = await writeZip(
    [
      { name: "photo.png", data: new Uint8Array(3000), modified: when },
      { name: "a/Note.md", data: utf8("note"), modified: when },
    ],
    deflate
  );
  const want = (name: string) => name.endsWith(".md");
  for (const [offset, value] of [
    [10, 14], // LZMA
    [8, 0x0801], // encrypted
    [24, 500 * 1024 * 1024], // declared far past maxTotal
    [16, 1234], // checksum
  ] as const) {
    const read = await readZip(
      patchCentral(zip, offset, value, offset === 8 || offset === 10 ? 2 : 4),
      {
        inflate,
        maxTotal: 1000,
        want,
      }
    );
    if (!read.ok) throw new Error(read.problem);
    expect(read.entries.map((e) => e.name)).toEqual(["a/Note.md"]);
    expect(read.skipped).toEqual(["photo.png"]);
  }
  const all = await readZip(zip, options);
  expect(all.ok && all.skipped).toEqual([]);
});

test("zip64 in the central directory refuses the zip even for unwanted entries", async () => {
  const zip = await writeZip(files, null);
  const read = await readZip(patchCentral(zip, 24, 0xffffffff, 4), {
    ...options,
    want: () => false,
  });
  expect(read.ok ? null : read.problem).toContain("zip64");
});

test("refuses a checksum mismatch, naming the file", async () => {
  const zip = await writeZip(files, null);
  const p = await problem(patchCentral(zip, 16, 1234, 4));
  expect(p).toContain("Shopping.md");
  expect(p).toContain("damaged");
});

test("names a file that is not a zip", async () => {
  expect(await problem(utf8("just some text, long enough to look for an end record"))).toContain(
    "not a zip"
  );
  expect(await problem(new Uint8Array(0))).toContain("not a zip");
});

test("a truncated or corrupt zip is a problem, never a throw", async () => {
  const zip = await writeZip(files, deflate);
  for (let cut = 0; cut < zip.length; cut++) {
    const read = await readZip(zip.subarray(0, cut), options);
    expect(read.ok).toBe(false);
  }
  let seed = 1;
  const random = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
  for (let i = 0; i < 400; i++) {
    const copy = zip.slice();
    for (let j = 0; j < 3; j++)
      copy[Math.floor(random() * copy.length)] = Math.floor(random() * 256);
    const read = await readZip(copy, options);
    expect(typeof read.ok).toBe("boolean");
  }
});

test("names without the UTF-8 flag read as UTF-8 when they are, else code page 437", async () => {
  const zip = await writeZip(
    [
      { name: "Ünï.md", data: utf8("a"), modified: when },
      { name: "x.md", data: utf8("b"), modified: when },
    ],
    null
  );
  const v = view(zip);
  const cd = centralStart(zip);
  v.setUint16(cd + 8, 0, true);
  const second = cd + 46 + v.getUint16(cd + 28, true);
  v.setUint16(second + 8, 0, true);
  zip[second + 46] = 0x81; // ü in code page 437
  const read = await readZip(zip, options);
  expect(read.ok && read.entries.map((e) => e.name)).toEqual(["Ünï.md", "ü.md"]);
});

test.if(streamDeflate !== null && streamInflate !== null)(
  "the stream helpers round trip",
  async () => {
    const zip = await writeZip(files, streamDeflate);
    const read = await readZip(zip, { inflate: streamInflate, maxTotal: 1024 * 1024 });
    if (!read.ok) throw new Error(read.problem);
    expect(read.entries.map((e) => e.data)).toEqual(files.map((f) => f.data));
    // Node's inflater reads what the stream deflater wrote, and the other way round.
    const packed = await streamDeflate!(files[0].data);
    const unpacked: Uint8Array = new Uint8Array(inflateRawSync(Buffer.from(packed)));
    expect(unpacked).toEqual(files[0].data);
    expect(await streamInflate!(new Uint8Array(deflateRawSync(files[0].data)))).toEqual(
      files[0].data
    );
  }
);

test.if(streamInflate !== null)("the stream inflater stops past its limit", async () => {
  const packed = new Uint8Array(deflateRawSync(new Uint8Array(1_000_000)));
  const out = await streamInflate!(packed, 1000);
  expect(out.length).toBeGreaterThan(1000);
  expect(out.length).toBeLessThan(1_000_000);
});

/** Inflates as browsers do: all of one written chunk at once, 1000 bytes out per byte in. */
function greedyInflater(written: number[]) {
  return platformTransform({
    transform(chunk, controller) {
      const n = (chunk as Uint8Array).byteLength;
      written.push(n);
      for (let i = 0; i < n; i++) controller.enqueue(new Uint8Array(1000));
    },
  });
}

const platformTransform = (transformer?: Transformer<BufferSource, Uint8Array>) =>
  new PlatformTransform(transformer) as unknown as TransformStream<BufferSource, Uint8Array>;

test("runTransform feeds slices and stops writing past its limit", async () => {
  const written: number[] = [];
  const out = await runTransform(new Uint8Array(1024 * 1024), greedyInflater(written), 100_000);
  // One slice in, at most one slice's output past the limit, and nothing more written.
  expect(out.length).toBeGreaterThan(100_000);
  expect(out.length).toBeLessThanOrEqual(100_000 + 64 * 1024 * 1000);
  expect(Math.max(...written)).toBeLessThanOrEqual(64 * 1024);
  expect(written.reduce((a, b) => a + b, 0)).toBeLessThan(1024 * 1024);
});

test("runTransform passes everything through without a limit", async () => {
  const data = new Uint8Array(200_000).map((_, i) => i % 251);
  const out = await runTransform(data, platformTransform(), Infinity);
  expect(out).toEqual(data);
});

test.if(streamInflate !== null)("the stream inflater rejects damaged data", async () => {
  await expect(streamInflate!(utf8("not deflate data at all \xff\xfe"))).rejects.toBeDefined();
});
