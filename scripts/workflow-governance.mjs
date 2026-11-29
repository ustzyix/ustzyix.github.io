export function validateWorkflowGovernance(name, content) {
  const errors = [];

  for (const [index, line] of content.split(/\r?\n/).entries()) {
    const inlineRun = line.match(/^\\s*run:\\s+(.+)$/);
    if (inlineRun && inlineRun[1].includes("--only-binary=:all:")) {
      errors.push(`line ${index + 1}: commands containing --only-binary=:all: must use a YAML block scalar (run: |).`);
    }
  }

  if (!/^permissions:\s*(?:\{\}\s*)?$/m.test(content)
      && !/^permissions:\s*\n/m.test(content)) {
    errors.push("workflow must declare an explicit top-level permissions policy.");
  }

  if (/^\s{2}(?:pull_request_target|workflow_run):/m.test(content)) {
    errors.push("privileged pull_request_target/workflow_run triggers require a separate security review.");
  }

  for (const match of content.matchAll(/uses:\s*actions\/checkout@[^\s]+/g)) {
    const checkoutBlock = content.slice(match.index, match.index + 500);
    if (!/persist-credentials:\s*false/.test(checkoutBlock)) {
      errors.push("every actions/checkout step must set persist-credentials: false.");
      break;
    }
  }

  const mediaPublishJobs = {
    "make-thumbs.yml": "publish-thumbnails",
    "video-preview.yml": "publish-previews"
  };
  const publishJob = mediaPublishJobs[name];

  if (publishJob) {
    if (!/^permissions:\s*\{\}\s*$/m.test(content)) {
      errors.push("media workflows must default to an empty top-level permissions set.");
    }

    const start = content.indexOf(`  ${publishJob}:\n`);
    const rest = start < 0 ? "" : content.slice(start);
    const next = rest.slice(1).search(/\n  [a-zA-Z0-9_-]+:\n/);
    const block = start < 0 ? "" : next < 0 ? rest : rest.slice(0, next + 1);

    if (!block.includes("if: github.ref == 'refs/heads/main'")) {
      errors.push(`${publishJob} must be gated to refs/heads/main.`);
    }
  }

  if (name === "runtime-tests.yml") {
    if (!/pull_request:\s*\n\s+branches:\s*\[main\]/.test(content)) {
      errors.push("runtime-tests.yml must run for pull requests targeting main.");
    }
    if (!/^permissions:\s*\n\s+contents:\s*read\s*$/m.test(content)) {
      errors.push("runtime-tests.yml must retain contents: read-only workflow permissions.");
    }
  }

  return errors;
}
