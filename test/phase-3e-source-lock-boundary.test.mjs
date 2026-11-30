import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const integration = await readFile(new URL("../.github/workflows/media-lifecycle-integration-tests.yml", import.meta.url), "utf8");
const orchestrator = await readFile(new URL("../.github/workflows/media-lifecycle.yml", import.meta.url), "utf8");

test("Phase 3E Source Lock pins the immutable application commit", () => {
  assert.match(integration, /EXPECTED_SOURCE_SHA: b0185ed70ab459e9a468998ae61a514f34de83d9/);
  assert.match(integration, /EXPECTED_SOURCE_BRANCH: phase-3d\/publication-preparation/);
});

test("Source Lock permits only the reviewed Orchestrator and Publication Preparation workflow deltas", () => {
  assert.match(integration, /Protected workflow changes differ from the two explicitly reviewed workflow boundaries/);
  assert.match(integration, /a7dd785fd94190f90f572b9baca7bb8f426906ba/);
  assert.match(integration, /exact candidate push-trigger addition/);
  assert.match(orchestrator, /push:\n    branches:\n      - phase-3d\/publication-preparation/);
});

test("Candidate Orchestrator trigger excludes test-only pushes and main", () => {
  const push = orchestrator.split("  push:")[1]?.split("  pull_request:")[0] || "";
  assert.ok(push.includes("'data/projects.json'"));
  assert.ok(push.includes("'.github/workflows/media-lifecycle.yml'"));
  assert.ok(!push.includes("'test/**'"));
  assert.ok(!push.includes("main"));
});
