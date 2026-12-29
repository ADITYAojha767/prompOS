# Security and Guardrails

PromptOS is a prototype; these controls and descriptions are not a security certification. The repository-level reporting policy is [SECURITY.md](https://github.com/ADITYAojha767/prompOS/blob/main/SECURITY.md).

## Credential handling

- Keep Gemini provider credentials in server-side environment configuration when using the gateway. Do not put them in committed extension code.
- Direct Gemini mode uses a key supplied by the user in extension settings. Treat it as browser-profile data, not a server-side secret vault.
- Supabase publishable/anon keys are public-client identifiers, not authorization secrets. Enforce least privilege and Row Level Security; never put a service-role key in the extension.
- Revoke exposed provider credentials promptly. Git history cleanup does not revoke a key.

## Untrusted input and prompt injection

Drafts, page text, imported templates, model outputs, and recommendations are untrusted. Prompt instructions and JSON schemas guide model output but are not enforceable security boundaries. Treat prompt injection as a possible model behavior, not a problem solved by prompt wording.

Review generated text before applying or sending it. Do not use generated output to grant permissions, authorize operations, or validate untrusted data. Apply security checks in the application performing any consequential action.

## Data flow and evaluation limits

Direct Gemini mode sends the draft to Google's API; gateway mode sends it to the configured FastAPI service, which may forward it to Gemini or Ollama. Optional history sync stores raw and optimized prompt text in Supabase. Confirm applicable retention, access, and provider terms before sending sensitive text.

The current tests exercise selected code paths and response shapes. They do not establish prompt-injection resistance, correctness, privacy compliance, output quality, or latency guarantees. See [Roadmap and Evals](Roadmap-and-Evals) for the distinction between checks and benchmarks.
