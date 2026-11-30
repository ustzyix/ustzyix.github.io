import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("Artifact attestation is declared and publication verification remains an external gate", async () => {
  const lifecycle = await readFile(new URL("../.github/workflows/media-lifecycle.yml", import.meta.url), "utf8");
  const publication = await readFile(new URL("../.github/workflows/media-publication-preparation.yml", import.meta.url), "utf8");
  assert.match(lifecycle, /attestations:\s*write/);
  assert.match(lifecycle, /uses:\s*actions\/attest@/);
  assert.match(lifecycle, /subject-path:\s*\.ci-media-lifecycle-manifest\.json/);
  assert.match(publication, /attestations:\s*read/);
  assert.match(publication, /gh attestation verify \.ci-media-lifecycle-manifest\.json/);
  assert.match(publication, /--signer-workflow "\$GITHUB_REPOSITORY\/\.github\/workflows\/media-lifecycle\.yml"/);
  assert.match(publication, /--deny-self-hosted-runners/);
});
