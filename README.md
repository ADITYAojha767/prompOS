# PromptOS — Web Extension Prototype

Working **Manifest V3** Chrome extension prototype implementing the PromptOS Browser Extension, Background Isolation Worker, and Gemini Flash Optimization & Cross-Model Routing layers.

## Features

- **Shadow DOM Inline `"✨ Optimize"` Toolbar**: Automatically attaches to ChatGPT (`chatgpt.com`), Claude (`claude.ai`), and Gemini (`gemini.google.com`) composers using Shadow DOM traversal and `MutationObserver`.
- **Framework-Safe Atomic Replacement**: Syncs React (`_valueTracker` + native prototype setters), Lexical, and ProseMirror editor states cleanly, preserving native browser undo (`Ctrl+Z`) plus a 1-click `↺ Undo` revert button and activating Send/Submit buttons.
- **Zero-Server Gemini Flash Engine**: The MV3 background service worker isolates calls to `https://generativelanguage.googleapis.com/v1beta/interactions` (`gemini-3.8-flash` default, `thinking_level: "low"`) with strict JSON schema output for `[Role & Objective]`, `[Context & Constraints]`, `[Step-by-Step Output Format]`, and cross-model routing recommendations (`Claude`, `Perplexity`, `Gemini`, `ChatGPT`).
- **Instant Local Demo Mode & Custom Gateway Support**: Works immediately out-of-the-box without an API key via local heuristic fallback, or switch to **Custom FastAPI / Ollama Gateway** in Settings.

## Load in Chrome Developer Mode

1. Open `chrome://extensions` in Google Chrome.
2. Enable **Developer mode** (top-right toggle).
3. Click **Load unpacked** and select this `promptos` folder.
4. Click the **PromptOS** toolbar icon:
   - Click **🔑 API & Settings** to add a free [Google AI Studio API key](https://aistudio.google.com/apikey) and click **Test Gemini Connection** (or use **Demo Mode** immediately with zero setup).
   - Visit ChatGPT / Claude / Gemini and press **Alt+O** or click **Optimize**.

## Cloud Deployment (Render)

1. Push the repository to GitHub (`.gitignore` excludes `.env`, `.venv/`, `__pycache__/`, and `node_modules/`).
2. Create a Render Web Service pointing to this repo:
   - **Build Command:** `pip install -r backend/requirements.txt`
   - **Start Command:** `uvicorn backend.main:app --host 0.0.0.0 --port $PORT`
3. Set environment variables on Render:
   - `GEMINI_API_KEY`
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY`
4. Update `DEFAULT_API_URL` in `src/shared/config.js` if your Render URL differs from `https://promptos-api.onrender.com`.

## Run Verification Tests

```bash
node --test tests/promptos.test.mjs
backend\.venv\Scripts\python.exe -m unittest backend/test_gateway.py
```
