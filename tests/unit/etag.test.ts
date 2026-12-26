import { expect, it } from "vitest";
import { matchesEtag } from "~/lib/etag";

const cases: [string | null, boolean][] = [
  [null, false],
  ["", false],
  ['W/"abc"', true],
  ['"abc"', true],
  ['"x", W/"abc" , "y"', true],
  ["*", true],
  ['"abcd"', false],
  ['"x*"', false],
  ["abc", false],
];
it.each(cases)("F-API-2: If-None-Match が %s", (header, expected) => {
  expect(matchesEtag(header, 'W/"abc"')).toBe(expected);
});
