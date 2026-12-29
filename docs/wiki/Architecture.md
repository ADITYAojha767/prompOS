# Architecture

PromptOS is split between a Chrome content script, a Manifest V3 service worker, shared prompt utilities, and an optional FastAPI service.

## Prompt lifecycle

1. The content script detects supported composer pages and the editor adapter locates editable controls, including shadow roots where available.
2. The user starts optimization. The content script sends a message with the draft and selected mode to the service worker.
3. The worker reads settings and selects its configured path: local heuristic fallback, a direct request to Gemini, or the FastAPI gateway.
4. The shared core parses the response into structured sections and a routing recommendation.
5. The content script updates the editor using the platform adapter and offers undo.
6. If the user wants another provider, the recommendation can guide their next action; PromptOS does not automatically transmit the prompt to that provider.

```mermaid
flowchart TD
    A[Supported AI composer] --> B[Content script]
    B --> C[Editor adapter and undo state]
    B --> D[MV3 service worker]
    D --> E{Optimization path}
    E -->|Demo| F[Local heuristic]
    E -->|Direct| G[Gemini API]
    E -->|Gateway| H[FastAPI gateway]
    H --> I{Provider}
    I -->|Gemini| G
    I -->|Optional local model| J[Ollama]
    F --> K[Shared response parsing]
    G --> K
    J --> K
    H --> K
    K --> L[Structured prompt and advisory route]
    L --> B
    B --> M[Review and apply to composer]
```

## Orchestration and routing

The shared core builds the model input and schema, parses the returned JSON, and can format the three prompt sections. Local demo mode uses heuristic task classification and template text; it does not require a model call. The direct path sends a Gemini request from the extension. The FastAPI path accepts authenticated requests, verifies a Supabase access token, then calls the configured provider and can cache responses or fall back on provider failure.

The returned cross-model recommendation is data for the user interface. It is not a provider handoff and does not guarantee that the named model is available or suitable.

## State and context boundaries

- Extension settings, session storage, and usage statistics use Chrome local storage through the extension.
- The editor's current draft and undo value are handled in the page integration. Review any content before applying it.
- The FastAPI process holds short-lived caches and rate-limit state in memory; these are not a durable queue or shared distributed store.
- Optional history sync stores prompt and optimized-prompt content in the configured Supabase `prompt_history` table.
- The gateway forwards prompt content to its selected model provider. Do not send sensitive information without assessing provider and deployment data handling.

See [Security and Guardrails](Security-and-Guardrails) for the trust boundaries and [Deployment and Usage](Deployment-and-Usage) for configuration.
