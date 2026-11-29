import test from "node:test";
import assert from "node:assert/strict";
import { validateWorkflowGovernance } from "../scripts/workflow-governance.mjs";

const checkout = `      - name: Checkout
        uses: actions/checkout@0123456789012345678901234567890123456789
        with:
          persist-credentials: false
`;

test("accepts a read-only pull-request test workflow", () => {
  const workflow = `name: Runtime Tests

on:
  pull_request:
    branches: [main]

permissions:
  contents: read

jobs:
  test:
    steps:
${checkout}`;
  assert.deepEqual(validateWorkflowGovernance("runtime-tests.yml", workflow), []);
});

test("rejects privileged pull_request_target triggers", () => {
  const workflow = `permissions: {}
on:
  pull_request_target:
    types: [opened]
`;
  assert.ok(validateWorkflowGovernance("other.yml", workflow)
    .some((error) => error.includes("pull_request_target")));
});

test("rejects checkout steps that persist credentials", () => {
  const workflow = `permissions: {}
on:
  push:
    branches: [main]
jobs:
  test:
    steps:
      - uses: actions/checkout@0123456789012345678901234567890123456789
`;
  assert.ok(validateWorkflowGovernance("other.yml", workflow)
    .some((error) => error.includes("persist-credentials")));
});

test("requires media publishing to be restricted to main", () => {
  const workflow = `permissions: {}
on:
  workflow_dispatch:
jobs:
  publish-previews:
    needs: attest-previews
    permissions:
      contents: write
`;
  assert.ok(validateWorkflowGovernance("video-preview.yml", workflow)
    .some((error) => error.includes("gated to refs/heads/main")));
});

test("rejects inline run commands containing the YAML-sensitive pip option", () => {
  const workflow = `permissions: {}
on:
  push:
    branches: [main]
jobs:
  build:
    steps:
      - name: Install dependency
        run: python -m pip install --only-binary=:all: --no-deps -r requirements.txt
`;
  assert.ok(validateWorkflowGovernance("other.yml", workflow)
    .some((error) => error.includes("YAML block scalar")));
});

test("accepts the YAML-sensitive pip option in a block scalar", () => {
  const workflow = `permissions: {}
on:
  push:
    branches: [main]
jobs:
  build:
    steps:
      - name: Install dependency
        run: |
          python -m pip install --only-binary=:all: --no-deps -r requirements.txt
`;
  assert.deepEqual(validateWorkflowGovernance("other.yml", workflow), []);
});
