import { describe, expect, it } from "vitest";
import { formatJson, jsonSyntaxError } from "~/lib/json";

const format = (text: string, style: "pretty" | "minified") =>
  [...formatJson(text, style)].join("");

describe("formatJson", () => {
  const samples: unknown[] = [
    { a: 1, b: [1, 2, { c: null }], d: {}, e: [], f: 'x y, {z}: ["q"] \\', "": true },
    [[[]], [{}], [[1]]],
    "text",
    -1.5e-7,
    null,
    [],
  ];
  it.each(samples)("JSON.stringify と同じ形になる: %j", (value) => {
    const loose = JSON.stringify(value, null, "\t").replaceAll("\n", " \r\n ");
    expect(format(loose, "pretty")).toBe(JSON.stringify(value, null, 2));
    expect(format(loose, "minified")).toBe(JSON.stringify(value));
  });

  it("値の字句を変えない", () => {
    const text = '{"b":12345678901234567890,"2":1.0,"1":1e400,"b":"\\u3042\\/"}';
    expect(format(text, "minified")).toBe(text);
    expect(format(format(text, "pretty"), "minified")).toBe(text);
  });

  it("空の配列に空白があっても詰める", () => {
    expect(format('{ "a" : [ \n ] , "b" : { } }', "pretty")).toBe('{\n  "a": [],\n  "b": {}\n}');
  });

  it("極端に深い入れ子でも、全体を連結せずに取り出せる", () => {
    const text = "[".repeat(500_000) + "]".repeat(500_000);
    expect(jsonSyntaxError(text)).toBeNull();
    const parts = formatJson(text, "pretty");
    for (let i = 0; i < 1000; i++) parts.next();
    expect(parts.next().value).toBe(`[\n${"  ".repeat(1001)}`);
  });
});

describe("jsonSyntaxError", () => {
  it.each(["{}", "[1]", "1", '"a"', "null", " true "])("正しい JSON: %s", (text) => {
    expect(jsonSyntaxError(text)).toBeNull();
  });
  it.each([
    ["{", "2 列付近|途中で終わって"],
    ["[1,2", "途中で終わって|列付近"],
    ['"abc', "途中で終わって"],
    ["{a:1}", "1 行 2 列付近"],
    ['{\n"a": 1,\n}', "3 行 1 列付近"],
    ["abc", "予期しない文字 a"],
    ["NaN", "構文が正しくありません"],
    ["[1] x", "列付近|予期しない文字"],
  ])("理由を日本語で示す: %j", (text, reason) => {
    expect(jsonSyntaxError(text)).toMatch(new RegExp(reason));
  });
});
