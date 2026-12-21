import { expect, test } from "bun:test";
import jsQR from "jsqr";
import { encodeQr } from "./qr.js";
import { wifiContent } from "./content.js";
import { DEFAULT_DESIGN, qrScene } from "./design.js";
import { exportSize, sceneSvg } from "./render.js";

/** Independent decoder used only by tests; never imported by the app entry. */
function decode(text: string, level: "L" | "M" | "Q" | "H", version = 1, mask?: number): void {
  const qr = encodeQr(text, level, version, mask);
  const scale = 4,
    margin = 4,
    size = (qr.modules.length + 2 * margin) * scale;
  const pixels = new Uint8ClampedArray(size * size * 4).fill(255);
  qr.modules.forEach((row, y) =>
    row.forEach((dark, x) => {
      if (!dark) return;
      for (let dy = 0; dy < scale; dy++)
        for (let dx = 0; dx < scale; dx++) {
          const i =
            ((y * scale + margin * scale + dy) * size + x * scale + margin * scale + dx) * 4;
          pixels[i] = pixels[i + 1] = pixels[i + 2] = 0;
        }
    })
  );
  const result = jsQR(pixels, size, size);
  expect(result).not.toBeNull();
  expect(result?.data).toBe(text);
}
test("an independent decoder reads Unicode across correction levels and all masks", () => {
  for (const level of ["L", "M", "Q", "H"] as const)
    for (let mask = 0; mask < 8; mask++) decode("Hello, 世界 🌍\n\u0000", level, 1, mask);
});
test("all 40 versions decode, including version information and unequal block lengths", () => {
  for (let version = 1; version <= 40; version++) decode(`Version ${version}`, "M", version);
  for (const level of ["L", "M", "Q", "H"] as const) decode("x".repeat(800), level);
  // Decoding forty pictures takes about five seconds, Bun's limit, on a busy CI machine.
}, 30_000);
test("digits and capitals take less room than text, and decode whatever is left over", () => {
  for (const text of ["7", "42", "007", "0123456789012345"]) decode(text, "M");
  for (const text of ["A", "HTTPS://EXAMPLE.COM/A-B", "50% *+$:. 0Z"]) decode(text, "Q");
  for (const [text, version] of [
    ["1234567890".repeat(30), 10],
    ["ABC 123/".repeat(400), 30],
  ] as const)
    decode(text, "L", version);
  // Lower case and other scripts are still text.
  for (const text of ["12a", "É1", "１２"]) decode(text, "M");
});
test("capacity boundaries and SVG quiet zone", () => {
  // What ISO/IEC 18004 says a version holds: digits, capitals, any ASCII, at each count's length.
  for (const [version, digits, capitals, ascii] of [
    [1, 41, 25, 17],
    [9, 552, 335, 230],
    [10, 652, 395, 271],
    [26, 3283, 1990, 1367],
    [27, 3517, 2132, 1465],
    [40, 7089, 4296, 2953],
  ] as const)
    for (const [character, most] of [
      ["7", digits],
      ["A", capitals],
      ["a", ascii],
    ] as const) {
      expect(encodeQr(character.repeat(most), "L").version).toBe(version);
      const more = () => encodeQr(character.repeat(most + 1), "L").version;
      if (version === 40) expect(more).toThrow("too long");
      else expect(more()).toBe(version + 1);
    }
  expect(() => encodeQr("\ud800")).toThrow();
  expect(() => encodeQr("x", "M", 0)).toThrow();
  expect(() => encodeQr("x", "M", 1, 8)).toThrow();
  const scene = qrScene(encodeQr("<script>"), DEFAULT_DESIGN);
  const svg = sceneSvg(scene, exportSize(scene, "m"));
  expect(svg).toContain('viewBox="0 0 29 29"');
  expect(svg).not.toContain("script");
});
test("Wi-Fi escaping and open networks", () => {
  const content = wifiContent('office;:"\\', "p,;\\", "WPA", true);
  expect(content).toBe('WIFI:T:WPA;S:office\\;\\:\\"\\\\;P:p\\,\\;\\\\;H:true;;');
  decode(content, "M");
  expect(wifiContent("guest", "ignored", "nopass", false)).toBe("WIFI:T:nopass;S:guest;H:false;;");
  expect(() => wifiContent("", "x", "WPA", false)).toThrow();
  expect(() => wifiContent("guest", "", "WPA", false)).toThrow();
});
