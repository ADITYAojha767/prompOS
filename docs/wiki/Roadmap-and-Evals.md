# Roadmap and Evals

This page separates reproducible repository evidence from qualitative product direction. It does not publish unsupported performance, quality, or security claims.

## Verified checks (repository evidence)

| Check | What it verifies | What it does not verify |
|---|---|---|
| `node --test tests/promptos.test.mjs` | Selected manifest references, shared-core parsing/routing, and editor-adapter behavior. | Real-browser integration reliability or model output quality. |
| `python -m unittest backend/test_gateway.py` | Selected FastAPI health, auth rejection, mocked Gemini response/cache, and timeout fallback behavior. | Live provider availability, load behavior, or deployed configuration. |
| JavaScript syntax checks and Python compilation | Parse/syntax validity of source files. | Static type correctness or style conformance. |
| Extension archive in CI | Packages `manifest.json`, `icons/`, and `src/`. | Chrome Web Store acceptance or runtime compatibility across all sites. |

There are **no independently verified PromptOS benchmark results published here**. Repository tests are not benchmarks.

## Qualitative notes (not benchmark findings)

- The inline workflow aims to reduce context switching while editing a draft.
- Structured prompt sections and a routing suggestion are intended to improve clarity and model selection.
- Model output and local heuristic output can differ; users should inspect both before use.

These are design intentions, not measured outcomes.

## Possible future work

Ideas for future evaluation and development, subject to maintainer prioritization:

- Add browser-level tests for supported composers, editor replacement, and undo behavior.
- Build a versioned, consented, non-sensitive prompt evaluation set with documented scoring and repeatable runs.
- Measure latency distributions separately for local, direct-provider, and gateway paths, identifying provider/model versions and network conditions.
- Add a configured lint and static type-check toolchain if typed sources or project scripts are introduced.
- Document operational hardening and data retention expectations for hosted deployments.

Any future result should state the dataset, method, sample size, model/provider version, date, and limitations; distinguish machine-measured results from qualitative review.
