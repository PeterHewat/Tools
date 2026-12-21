import { describe, expect, test } from "bun:test";
import { parse } from "./ast.js";
import { columnNames, csvToJson, detectSeparator, looksLikeCsv, parseCsv } from "./csv-read.js";
import { toCsv } from "./convert.js";

describe("reading CSV", () => {
  test("quoted fields hold separators, line breaks and doubled quotes", () => {
    expect(parseCsv('a,b\n"x, y","say ""hi""\nthere"\r\n1,2\n')).toEqual([
      ["a", "b"],
      ["x, y", 'say "hi"\nthere'],
      ["1", "2"],
    ]);
  });

  test("a quote never closed is text, and the rows after it stay rows", () => {
    expect(parseCsv('size,note\n"5 inch,a\n6,b\n')).toEqual([
      ["size", "note"],
      ['"5 inch', "a"],
      ["6", "b"],
    ]);
    expect(parseCsv('a,b\n"x ""y"" z,1\n"ok",2')).toEqual([
      ["a", "b"],
      ['x "y" z,1\nok"', "2"],
    ]);
    expect(detectSeparator('"a;b;c\n1;2;3')).toBe(";");
  });

  test("the separator is found on the first line, outside quotes", () => {
    expect(detectSeparator("a;b;c\n1;2;3")).toBe(";");
    expect(detectSeparator("a\tb\n1\t2")).toBe("\t");
    expect(detectSeparator('"a,b";c;d\n')).toBe(";");
    expect(detectSeparator("just text")).toBe(",");
  });

  test("a byte-order mark is not part of the first column's name", () => {
    expect(parseCsv("﻿id,kb\n1,2")[0]).toEqual(["id", "kb"]);
  });

  test("blank and repeated column names get names of their own", () => {
    expect(columnNames(["id", "", "id", " name "], 5)).toEqual([
      "id",
      "column2",
      "id_2",
      "name",
      "column5",
    ]);
    // A number another column already has is passed over, whichever comes first.
    expect(columnNames(["a", "a", "a_2", "a"], 4)).toEqual(["a", "a_3", "a_2", "a_4"]);
  });
});

describe("CSV to JSON", () => {
  test("each row is an object; numbers, booleans and null are values, the rest strings", () => {
    const out = csvToJson("id,kb,ok,note\nsvg,191,true,\njson,043,false,null\n")!;
    expect(JSON.parse(out)).toEqual([
      { id: "svg", kb: 191, ok: true, note: "" },
      { id: "json", kb: "043", ok: false, note: null },
    ]);
  });

  test("big numbers keep every digit: they are written as the CSV has them", () => {
    const out = csvToJson("id,n\na,12345678901234567890\n")!;
    expect(out).toContain('"n": 12345678901234567890');
  });

  test("short rows fill with empty strings; long ones get extra columns", () => {
    expect(JSON.parse(csvToJson("a,b\n1\n1,2,3")!)).toEqual([
      { a: 1, b: "", column3: "" },
      { a: 1, b: 2, column3: 3 },
    ]);
  });

  test("a table of hundreds of thousands of rows is read", () => {
    // Long enough to overflow the stack of anything that takes the rows as arguments, in Bun too.
    const rows = 700_000;
    const objects = Array(rows).fill('{ "a": 1, "b": 2 }').join(",\n");
    // Compared here, so that a failure does not print megabytes.
    expect(csvToJson("a,b\n" + "1,2\n".repeat(rows), 0) === `[\n${objects}\n]`).toBe(true);
  });

  test("one row, or one column, is not a table", () => {
    expect(csvToJson("a,b")).toBeNull();
    expect(csvToJson("a\nb\nc")).toBeNull();
  });

  test("the CSV view's output reads back as the same table", () => {
    const r = parse('[{"id": "svg", "kb": 191}, {"id": "a \\"b\\", c", "kb": 43}]');
    if (!r.ok) throw new Error(r.message);
    const csv = toCsv(r.root);
    if (!csv.ok) throw new Error(csv.message);
    expect(JSON.parse(csvToJson(csv.text)!)).toEqual([
      { id: "svg", kb: 191 },
      { id: 'a "b", c', kb: 43 },
    ]);
  });

  test("JSON, broken or not, is never taken for CSV", () => {
    expect(looksLikeCsv('{"a": 1, "b": 2,}')).toBe(false);
    expect(looksLikeCsv("[1,2,\n3,4]")).toBe(false);
    expect(looksLikeCsv("id,kb\nsvg,191")).toBe(true);
  });
});
