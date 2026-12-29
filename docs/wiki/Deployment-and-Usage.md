# Deployment and Usage

## Local extension

1. Open `chrome://extensions` in Chrome and enable **Developer mode**.
2. Choose **Load unpacked** and select the repository root (the directory with `manifest.json`).
3. Open ChatGPT, Claude, or Gemini; click the inline optimization control or press **Alt+O**.
4. Use local demo mode for heuristic structuring, or configure a Gemini key for direct requests.

The extension's default gateway URL is in `src/shared/config.js`. A different local or hosted gateway requires changing that configuration and reloading the unpacked extension.

## Gateway setup

Install dependencies and run the API locally:

```bash
python -m venv .venv
source .venv/bin/activate
python -m pip install -r backend/requirements.txt
export GEMINI_API_KEY="..."
export SUPABASE_URL="https://your-project.supabase.co"
export SUPABASE_ANON_KEY="..."
uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

On Windows, activate the virtual environment with `.venv\Scripts\activate` and set environment variables using the shell's syntax. Do not commit the values.

The gateway `/health` endpoint provides a basic status check. `/optimize` requires a valid Supabase bearer token. The extension's gateway path therefore requires an authenticated session; the local heuristic and direct Gemini paths do not use that gateway authentication flow.

## Gateway environment variables

| Variable | Purpose | Default / requirement |
|---|---|---|
| `GEMINI_API_KEY` | Server-side key for Gemini | Required for Gemini provider calls; no default. |
| `SUPABASE_URL` | Supabase Auth project URL | Repository has a configured default; set explicitly for your deployment. |
| `SUPABASE_ANON_KEY` | Supabase publishable/anon key used for Auth verification | Repository has a configured default; never substitute a service-role key. |
| `PROMPTOS_PROVIDER` | Provider selection (`gemini` or `ollama`) | `gemini` |
| `PROMPTOS_MODEL` | Default provider model | `gemini-3.1-flash-lite` |
| `PROMPTOS_THINKING_LEVEL` | Default Gemini thinking level | `minimal` |
| `PROMPTOS_TIMEOUT_SECONDS` | Upstream timeout | `20` seconds |
| `OLLAMA_BASE_URL` | Ollama server URL | `http://127.0.0.1:11434` |
| `OLLAMA_MODEL` | Local Ollama model | `llama3.2` |
| `PORT` | Hosting platform listener port, if required | Set by the host; the application does not read it directly. |

The backend loads `backend/.env` when present. Keep that file untracked and use the deployment platform's secret manager for hosted services.

## Hosted setup

Deploy the FastAPI app to a trusted HTTPS host with the required environment variables configured server-side. A typical start command is:

```bash
uvicorn backend.main:app --host 0.0.0.0 --port "$PORT"
```

Configure the extension to call the trusted gateway URL and verify the host and Supabase project before signing in. The example deployment is not a production hardening guide; review authentication, rate limiting, CORS, resource limits, logging, and data retention for your deployment.

## Troubleshooting

- **Gateway returns 401:** sign in again and confirm that the request has a valid Supabase session.
- **Gateway returns 500 about missing Gemini configuration:** set `GEMINI_API_KEY` on the server and restart the service.
- **Connection or timeout error:** confirm the gateway URL, server health, network reachability, and provider availability.
- **Gemini 401/403 or 429:** verify the user-configured direct key and provider access, or wait for rate limits to clear.
- **Toolbar is missing:** reload the extension and supported AI page; confirm the site's composer is available.
- **Prompt history does not sync:** check Supabase project configuration, authentication, and the `prompt_history` table/RLS setup.

See [Security and Guardrails](Security-and-Guardrails) before processing sensitive prompts.
