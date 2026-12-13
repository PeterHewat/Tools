import { expect, test } from "bun:test";
import { readValue, writeAll, writeValue } from "./convert.js";

test("writes every format from the bytes, and no text when they are not UTF-8", () => {
  expect(writeAll(readValue("Hello, 🌍!\n", "text"))).toEqual({
    text: "Hello, 🌍!\n",
    url: "Hello%2C%20%F0%9F%8C%8D!%0A",
    base64: "SGVsbG8sIPCfjI0hCg==",
    base64url: "SGVsbG8sIPCfjI0hCg",
    hex: "48 65 6c 6c 6f 2c 20 f0 9f 8c 8d 21 0a",
  });
  expect(writeAll(readValue("ff 00", "hex"))).toEqual({
    text: null,
    url: "%FF%00",
    base64: "/wA=",
    base64url: "_wA",
    hex: "ff 00",
  });
  expect(writeAll(new Uint8Array())).toEqual({
    text: "",
    url: "",
    base64: "",
    base64url: "",
    hex: "",
  });
});

test("reads each format strictly", () => {
  expect(writeValue(readValue("48656c 6c6f", "hex"), "text")).toBe("Hello");
  expect(writeValue(readValue("a+b%20c", "url"), "text")).toBe("a+b c");
  expect(() => readValue("100%", "url")).toThrow("two hex digits");
  expect(() => readValue("abc", "hex")).toThrow("pairs");
  expect(() => readValue("SGVsbG8=", "base64url")).toThrow("Base64url");
  expect(() => readValue("\ud800", "text")).toThrow("surrogate");
});
