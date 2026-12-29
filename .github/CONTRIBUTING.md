# Contributing to PromptOS

PromptOS is a prototype. Contributions should be focused, reproducible, and clear about what is implemented versus proposed.

## Branches and pull requests

- Start from an up-to-date `main` and use a short descriptive branch name, such as `docs/gateway-setup` or `fix/editor-undo`.
- Keep pull requests focused. Explain the problem, the user-visible change, and any tradeoffs; link a related issue when available.
- For behavior changes, describe manual verification steps and include focused tests where practical. Do not include real prompts, credentials, or personal data in fixtures.
- Confirm that the CI checks pass before requesting review. A maintainer may ask for changes before merging.

## Issues and labels

Search existing issues before opening a new one. Include expected and actual behavior, a minimal reproduction, browser/OS details when relevant, and sanitized logs only.

When labeling an issue, use the repository's existing labels where they fit. Useful categories include `bug`, `enhancement`, `documentation`, `security`, and `good first issue`; do not assume a label exists or create duplicates. Security reports must follow [SECURITY.md](../SECURITY.md), not a public issue.

## Checks

Run the relevant checks from the repository root:

```bash
node --test tests/promptos.test.mjs
python -m unittest backend/test_gateway.py
python -m compileall -q backend
find src -type f -name '*.js' ! -path 'src/vendor/*' -print0 | xargs -0 -r -n1 node --check
```

GitHub Actions also packages the Chrome extension. There are currently no TypeScript sources or configured dedicated linter/type checker; if a contribution adds a typed language or build toolchain, include its configuration and CI checks rather than claiming syntax validation is type checking.

## Prompts and templates

- Preserve user-provided facts and constraints; use explicit placeholders rather than inventing missing context.
- Treat prompt text as untrusted input. Do not add instructions that claim to override a provider's safety, permission, or system controls.
- Keep templates provider-neutral unless a provider-specific behavior is necessary and documented.
- Describe what an evaluation actually measures. Separate repeatable test results from subjective prompt-quality judgments; do not claim latency, accuracy, or safety guarantees without reproducible evidence.
- Add or update focused tests for changes to prompt formatting, parsing, or routing behavior. Use synthetic data and avoid secrets in fixtures.
