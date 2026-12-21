import { inferShape } from "./convert.js";
import { describe, expect, test } from "bun:test";
import { parse, type JsonNode } from "./ast.js";
import {
  exactCandidates,
  MAX_EXACT,
  toCsv,
  toJsonSchema,
  toTypeScript,
  toYaml,
} from "./convert.js";
import { SAMPLE } from "./sample.js";

function root(text: string): JsonNode {
  const r = parse(text);
  if (!r.ok) throw new Error(r.message);
  return r.root;
}

describe("toYaml", () => {
  test("writes block style, quoting only strings that need it", () => {
    const text = JSON.stringify({
      name: "SVG",
      id: 12,
      tags: ["svg", "yes", "a: b", "12", ""],
      size: { w: 640, h: 1040 },
      empty: {},
      none: [],
      on: true,
      note: null,
    });
    expect(toYaml(root(text))).toBe(
      [
        "name: SVG",
        "id: 12",
        "tags:",
        "  - svg",
        '  - "yes"',
        '  - "a: b"',
        '  - "12"',
        '  - ""',
        "size:",
        "  w: 640",
        "  h: 1040",
        "empty: {}",
        "none: []",
        '"on": true',
        "note: null",
        "",
      ].join("\n")
    );
  });

  test("writes characters outside the BMP as themselves, not as two escapes", () => {
    const text = String.raw`["a: \ud83d\uDE00 \/", "b: \\ud83d\\ude00", "c: \u0001"]`;
    expect(toYaml(root(text))).toBe(
      ['- "a: 😀 /"', String.raw`- "b: \\ud83d\\ude00"`, String.raw`- "c: \u0001"`, ""].join("\n")
    );
  });

  test("an exponent gets the point and sign older readers need to see a number", () => {
    // YAML 1.1 (PyYAML) reads 1e5 and 1.5e5 as text.
    expect(toYaml(root("[1e5, 1.5E5, -2e-7, 1.0e+3, 0.5, -0, 100]"))).toBe(
      "- 1.0e+5\n- 1.5E+5\n- -2.0e-7\n- 1.0e+3\n- 0.5\n- -0\n- 100\n"
    );
  });

  test("puts an object in a list on the dash line, and keeps big numbers exact", () => {
    expect(toYaml(root('[{"id": 12345678901234567890, "d": "M1 2"}, [1, [2]]]'))).toBe(
      ["- id: 12345678901234567890", "  d: M1 2", "- - 1", "  - - 2", ""].join("\n")
    );
  });
});

describe("toCsv", () => {
  test("makes a row per item and a column per key, escaping as RFC 4180 asks", () => {
    const r = toCsv(
      root('[{"a": 1, "b": "x, y"}, {"b": "say \\"hi\\"", "c": [1, 2]}, {"a": null}]')
    );
    expect(r).toEqual({
      ok: true,
      text: 'a,b,c\r\n1,"x, y",\r\n,"say ""hi""","[1,2]"\r\n,,\r\n',
    });
  });

  test("puts items that are not objects in a value column", () => {
    expect(toCsv(root('[1, "two"]'))).toEqual({ ok: true, text: "value\r\n1\r\ntwo\r\n" });
  });

  test("keeps a string a spreadsheet would run as a formula as text", () => {
    const r = toCsv(root('[{"a": "=1+1", "b": "-x", "c": -5, "d": "@me"}]'));
    expect(r).toEqual({ ok: true, text: "a,b,c,d\r\n'=1+1,'-x,-5,'@me\r\n" });
  });

  test("says what it needs when given something other than an array", () => {
    expect(toCsv(root('{"a": 1}')).ok).toBe(false);
  });
});

describe("toTypeScript", () => {
  test("names interfaces after keys, marks keys some items lack as optional", () => {
    const text =
      '{"name": "x", "shapes": [{"id": "a", "w": 1}, {"id": "b", "tags": ["t"]}], "meta": null}';
    expect(toTypeScript(inferShape(root(text)))).toBe(
      [
        "export interface Root {",
        "  name: string;",
        "  shapes: Shape[];",
        "  meta: null;",
        "}",
        "",
        "export interface Shape {",
        "  id: string;",
        "  w?: number;",
        "  tags?: string[];",
        "}",
        "",
      ].join("\n")
    );
  });

  test("a key named root never declares the name the alias has", () => {
    const declared = (json: string) =>
      [...toTypeScript(inferShape(root(json))).matchAll(/export (?:type|interface) (\w+)/g)].map(
        (m) => m[1]
      );
    expect(declared('[{"root": {"a": 1}}]')).toEqual(["Root", "RootItem", "Root2"]);
    expect(declared('{"root": {"a": 1}}')).toEqual(["Root", "Root2"]);
  });

  test("unions mixed values, quotes odd keys, and aliases a root that is not an object", () => {
    expect(toTypeScript(inferShape(root('[{"a b": 1}, {"a b": "x"}, {"a b": null}, []]')))).toBe(
      [
        "export type Root = (RootItem | unknown[])[];",
        "",
        "export interface RootItem {",
        '  "a b": string | number | null;',
        "}",
        "",
      ].join("\n")
    );
  });
});

describe("toJsonSchema", () => {
  test("describes types, required keys and array items", () => {
    const schema = JSON.parse(
      toJsonSchema(inferShape(root('{"id": 1, "items": [{"x": 1.5}, {"x": 2, "y": "z"}]}')))
    );
    expect(schema).toEqual({
      $schema: "https://json-schema.org/draft/2020-12/schema",
      type: "object",
      properties: {
        id: { type: "integer" },
        items: {
          type: "array",
          items: {
            type: "object",
            properties: { x: { type: "number" }, y: { type: "string" } },
            required: ["x"],
          },
        },
      },
      required: ["id", "items"],
    });
  });

  test("a key named __proto__ is a property like any other", () => {
    const schema = JSON.parse(toJsonSchema(inferShape(root('{"__proto__": 1}'))));
    expect(Object.keys(schema.properties)).toEqual(["__proto__"]);
    expect(schema.required).toEqual(["__proto__"]);
  });

  test("uses a type list for mixed scalars and anyOf when structure varies", () => {
    expect(JSON.parse(toJsonSchema(inferShape(root('["a", null]')))).items).toEqual({
      type: ["string", "null"],
    });
    expect(JSON.parse(toJsonSchema(inferShape(root('[1, {"a": 1}]')))).items.anyOf).toHaveLength(2);
  });
});

describe("exact values", () => {
  test("places with a handful of strings are offered, in document order", () => {
    expect(exactCandidates(inferShape(root(SAMPLE)))).toEqual([
      { place: "name", values: ["Tools"] },
      { place: "tags[]", values: ["json", "svg"] },
      { place: "apps[].id", values: ["svg", "json"] },
    ]);
    const many = Array.from({ length: MAX_EXACT + 1 }, (_, k) => `"s${k}"`).join(",");
    expect(exactCandidates(inferShape(root(`[${many}]`)))).toEqual([]);
  });

  test("Types lists a chosen place's strings instead of string", () => {
    const text = toTypeScript(inferShape(root(SAMPLE)), {
      exact: new Set(["tags[]", "apps[].id"]),
    });
    expect(text).toContain('  tags: ("json" | "svg")[];');
    expect(text).toContain('  id: "svg" | "json";');
    expect(text).toContain("  name: string;");
  });

  test("Schema makes a chosen place an enum, with null in it when null was seen", () => {
    const exact = { exact: new Set(["[].a"]) };
    const schema = JSON.parse(toJsonSchema(inferShape(root('[{"a": "x"}, {"a": null}]')), exact));
    expect(schema.items.properties.a).toEqual({ enum: ["x", null] });
    const mixed = JSON.parse(toJsonSchema(inferShape(root('[{"a": "x"}, {"a": 1}]')), exact));
    expect(mixed.items.properties.a).toEqual({ anyOf: [{ enum: ["x"] }, { type: "integer" }] });
  });
});
