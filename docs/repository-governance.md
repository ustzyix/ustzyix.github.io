# Repository security governance

## Current audit result

As of 2026-11-29, the repository's `main` branch reports `protected: false`. The GitHub branch-protection endpoint was not readable by the connected integration, so the exact server-side rule configuration could not be enumerated. The branch metadata is sufficient to establish that classic branch protection is not enabled. No repository rulesets were returned by the public rulesets endpoint.

This is a repository-settings issue. A file committed to the repository cannot itself activate branch protection, require reviews, or make a status check mandatory.

## Recommended `main` rules

Configure these controls in GitHub repository settings (Settings → Rules → Rulesets, or Settings → Branches):

1. Target the `main` branch.
2. Require changes to enter through a pull request; disable direct pushes and force pushes.
3. Require the `Runtime Tests / runtime-tests` status check before merging. Confirm the exact check name from a completed pull-request run before selecting it.
4. Require conversation resolution before merging.
5. Prevent branch deletion and force pushes.
6. Do not require an approval count that the repository's maintainer cannot satisfy. If a second trusted maintainer becomes available, require at least one independent approval.
7. Keep bypass permissions limited to the minimum number of trusted administrators. Avoid broad bypass roles.

A required status check is only useful if it is produced by the intended workflow. Reconfirm the selected check after workflow renames or CI restructuring.

## GitHub Actions controls in the repository

The repository workflows should preserve these invariants:

- Every workflow declares an explicit top-level `permissions` policy.
- No workflow uses `pull_request_target` or `workflow_run` without a separate threat review.
- Every checkout disables persisted Git credentials.
- Runtime tests use read-only repository permissions and run for pull requests targeting `main`.
- Media processing jobs remain read-only; attestation permissions stay in the dedicated attestation job; repository write permission stays in the publishing job.
- Media publishing is allowed only for `refs/heads/main`, including manually dispatched runs.
- Third-party Actions remain pinned to full commit SHAs and are checked by the workflow validator.

These invariants are checked by `scripts/validate-workflow-pins.mjs` and its regression tests. They do not replace GitHub's server-side branch rules.

## Scope and limitations

The connected GitHub integration can inspect public repository metadata and source files, but it cannot administer the branch-protection settings for this repository. No branch rules, repository permissions, Pages settings, secrets, or deployment settings are changed by this audit branch.

GitHub Pages response headers and TLS settings remain hosting-layer controls. Repository workflow checks cannot enforce `Strict-Transport-Security`, `X-Frame-Options`, `X-Content-Type-Options`, or TLS cipher policy.
