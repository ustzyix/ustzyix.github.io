import test from "node:test";
import assert from "node:assert/strict";
import { safeDecode } from "../assets/js/url-utils.mjs";

test("safeDecode decodes valid percent-encoded project identifiers", () => {
  assert.equal(safeDecode("archive%2D01"), "archive-01");
  assert.equal(safeDecode("a%20b"), "a b");
});

test("safeDecode preserves malformed percent-encoding without throwing", () => {
  assert.equal(safeDecode("%"), "%");
  assert.equal(safeDecode("%E0%A4%A"), "%E0%A4%A");
});

test("safeDecode normalizes non-string input safely", () => {
  assert.equal(safeDecode(null), "");
  assert.equal(safeDecode(42), "42");
});

test("main runtime uses safe decoding for initial and changed hash fragments", async () => {
  const { readFile } = await import("node:fs/promises");
  const main = await readFile(new URL("../assets/js/main.js", import.meta.url), "utf8");
  assert.match(main, /safeDecode\\(location\\.hash\\.replace/);
  assert.doesNotMatch(main, /decodeURIComponent\\(location\\.hash/);
});
