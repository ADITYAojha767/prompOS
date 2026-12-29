# PromptOS

PromptOS is an experimental Chrome extension that turns a draft into a structured prompt and suggests a destination model for the task. Its inline toolbar is designed for ChatGPT, Claude, and Gemini composers. It can run a local heuristic demo, call Gemini directly from the extension, or use the optional FastAPI gateway.

> **Prototype notice:** PromptOS is version `0.1.0`. It is an evolving prototype, not a production-ready or independently validated prompt-quality, latency, or routing service. Model names, APIs, provider availability, and recommendations can change.

## What it does

- Builds an optimized prompt with `[Role & Objective]`, `[Context & Constraints]`, and `[Step-by-Step Output Format]` sections.
- Replaces the active editor text through platform-aware editor adapters, with an in-page undo control.
- Offers local demo, direct Gemini, and configurable gateway paths.
- Returns a routing recommendation; it does not automatically send prompts to another provider.
- Optionally authenticates users and syncs prompt history through Supabase.

## Architecture at a glance

1. **Capture:** The content script detects supported composers and sends a draft and selected mode to the MV3 service worker.
2. **Optimize:** The worker uses the local heuristic, the Gemini Interactions API, or the configured FastAPI gateway.
3. **Parse and route:** The shared core parses the structured response and exposes its recommendation. Routing is advisory; the user chooses whether to open another model.
4. **Apply:** The content script asks the editor adapter to replace the draft and provides an undo action.
5. **Evaluate:** Node and Python tests cover selected contracts and fallback behavior. They are not a benchmark of prompt quality, model accuracy, or latency.

See [Architecture](docs/wiki/Architecture.md) for the execution flow and state boundaries.

## Quickstart: Chrome extension

1. Clone or download this repository.
2. In Chrome, open `chrome://extensions` and enable **Developer mode**.
3. Select **Load unpacked** and choose the repository directory containing `manifest.json`.
4. Open ChatGPT, Claude, or Gemini and use the inline **Optimize** control or press **Alt+O**.
5. Use demo mode to try local structuring without a provider key. For direct Gemini requests, enter your own Google AI Studio API key in PromptOS settings. For the hosted gateway, sign in and use the configured gateway.

## Example

For the draft `debug a React useEffect infinite loop`, PromptOS structures the request into its three sections, preserves the concrete task, and may recommend a coding-oriented destination. Review the result before sending it. Demo output is heuristic, and model-generated output can be inaccurate.

## Optional FastAPI gateway

The gateway keeps the Gemini API key on the server and requires a valid Supabase access token for `/optimize`.

```bash
python -m venv .venv
source .venv/bin/activate
python -m pip install -r backend/requirements.txt
export GEMINI_API_KEY="your-server-side-key"
export SUPABASE_URL="https://your-project.supabase.co"
export SUPABASE_ANON_KEY="your-project-publishable-or-anon-key"
uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

Set the extension's gateway URL to the local service when using it locally. A hosted deployment additionally needs a trusted HTTPS endpoint, its own server-side secrets, and appropriate network access. The extension's default gateway URL is configured in `src/shared/config.js`; changing that URL is a source configuration change.

## Verification

Run these from the repository root:

```bash
node --test tests/promptos.test.mjs
python -m unittest backend/test_gateway.py
python -m compileall -q backend
find src -type f -name '*.js' ! -path 'src/vendor/*' -print0 | xargs -0 -r -n1 node --check
```

The repository currently has no dedicated linter, static type checker, TypeScript sources, or application build script. CI checks source syntax, runs the existing tests, guards against adding typed sources without configuring a checker, and packages the extension files.

## Documentation

- [Wiki knowledge base](docs/wiki/Home.md)
- [Security policy](SECURITY.md)
- [Contributing](.github/CONTRIBUTING.md)
