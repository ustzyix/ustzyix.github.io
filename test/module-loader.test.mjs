import test from "node:test";
import assert from "node:assert/strict";
import { createModuleLoader } from "../assets/js/module-loader.mjs";

test("starts independent module imports concurrently", async () => {
  const started = [];
  const releases = new Map();

  const loadModule = createModuleLoader((specifier) => {
    started.push(specifier);
    return new Promise((resolve) => {
      releases.set(specifier, resolve);
    });
  });

  const first = loadModule("./first.js");
  const second = loadModule("./second.js");

  await new Promise((resolve) => setImmediate(resolve));

  assert.deepEqual(started, ["./first.js", "./second.js"]);

  releases.get("./first.js")({ default: { id: "first" } });
  releases.get("./second.js")({ default: { id: "second" } });

  assert.deepEqual(await Promise.all([first, second]), [
    { id: "first" },
    { id: "second" }
  ]);
});

test("deduplicates concurrent requests for the same module", async () => {
  let calls = 0;
  let release;

  const loadModule = createModuleLoader(() => {
    calls++;
    return new Promise((resolve) => {
      release = resolve;
    });
  });

  const first = loadModule("./shared.js");
  const second = loadModule("./shared.js");

  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(calls, 1);

  release({ default: { shared: true } });

  const [a, b] = await Promise.all([first, second]);
  assert.strictEqual(a, b);
  assert.deepEqual(a, { shared: true });
});

test("removes rejected imports from the cache so a later call can retry", async () => {
  let calls = 0;

  const loadModule = createModuleLoader(async () => {
    calls++;
    if (calls === 1) throw new Error("temporary import failure");
    return { default: { recovered: true } };
  });

  await assert.rejects(loadModule("./retry.js"), /temporary import failure/);
  assert.deepEqual(await loadModule("./retry.js"), { recovered: true });
  assert.equal(calls, 2);
});

test("rejects invalid module exports", async () => {
  const loadModule = createModuleLoader(async () => ({ default: [] }));

  await assert.rejects(loadModule("./invalid.js"), /must export an object/);
});

test("rejects empty module specifiers", async () => {
  const loadModule = createModuleLoader();

  await assert.rejects(loadModule(" "), /non-empty string/);
});
