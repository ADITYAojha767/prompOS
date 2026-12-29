# PromptOS Wiki

PromptOS is a Manifest V3 Chrome extension prototype for structuring draft prompts and suggesting a destination model. It integrates with ChatGPT, Claude, and Gemini composers. Start with the [repository README](https://github.com/ADITYAojha767/prompOS#readme) for installation.

## Status matrix

| Area | Status | What is established |
|---|---|---|
| Chrome extension | Implemented | Manifest V3 extension and composer integration are present in the repository. |
| Prompt structure | Implemented | Shared core formats role/objective, context/constraints, and output steps. |
| Optimization paths | Implemented | Local heuristic, direct Gemini, and optional FastAPI gateway paths exist. |
| Cross-model routing | Advisory | The response includes a platform recommendation; it does not dispatch the prompt to that provider. |
| Account and history | Optional | Supabase authentication and prompt-history operations are implemented; deployment configuration is required. |
| Automated checks | Partial | Node and Python tests cover selected contracts. They do not measure production quality or security. |
| Benchmarks | Not established | No independently verified PromptOS benchmark results are published here. |

Statuses describe repository evidence, not a product-readiness or security certification.

## Reading paths

- **Extension user:** [Deployment and Usage](Deployment-and-Usage) → [Security and Guardrails](Security-and-Guardrails)
- **Contributor:** [Architecture](Architecture) → [Roadmap and Evals](Roadmap-and-Evals) → repository [contribution guide](https://github.com/ADITYAojha767/prompOS/blob/main/.github/CONTRIBUTING.md)
- **Operator:** [Deployment and Usage](Deployment-and-Usage) → [Security and Guardrails](Security-and-Guardrails)
- **Evaluator:** [Roadmap and Evals](Roadmap-and-Evals) → [Architecture](Architecture)

## Prototype boundary

PromptOS is version `0.1.0`. Models, provider APIs, and routing suggestions can change. Optimized output is generated content and should be reviewed before use. See the [security policy](https://github.com/ADITYAojha767/prompOS/blob/main/SECURITY.md) before reporting a vulnerability or handling credentials.
