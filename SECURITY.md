# Security Policy

## Supported version

PromptOS is an experimental prototype. Security fixes are considered for the current `main` branch; there are no production support or patch-time guarantees.

## Secrets and API keys

- Never commit provider credentials, access tokens, passwords, private keys, or `.env` files. Use environment variables or your deployment platform's secret manager for server-side values.
- Keep `GEMINI_API_KEY` on the FastAPI server. Do not put a provider secret in extension JavaScript, HTML, a checked-in config file, logs, screenshots, or issue reports.
- A Supabase publishable/anon key is intended for public clients, not a secret. Its exposure is not authorization: configure database Row Level Security and least-privilege policies, and never substitute a service-role key in the extension.
- Extension settings and sign-in state are stored in the browser profile. Treat API keys entered there as user-controlled local data, not as protected server-side secrets.
- If a credential is committed or exposed, revoke or rotate it with its provider immediately; removing it from a later commit does not invalidate it.

## Untrusted prompts and prompt injection

Draft prompts, page content, model output, and imported templates are untrusted input. PromptOS structures text; its instructions and output schema are not a security boundary and do not guarantee that a model will ignore malicious instructions. Do not use prompt optimization as authorization, policy enforcement, or a substitute for application-level validation.

Review generated prompts and model recommendations before use. Do not submit confidential or sensitive information unless you have confirmed the destination provider's data handling terms and have permission to share it. The optional gateway sends prompt content to its configured model provider; optional history sync sends prompt content to the configured Supabase project.

## Reporting a vulnerability

Please do not publish exploitable details in a public issue or discussion. Use GitHub's private vulnerability reporting for this repository if it is enabled. Otherwise, contact the maintainers privately through GitHub and request a secure reporting channel before sending technical details.

Include affected versions or commit, impact, and concise reproduction steps once a private channel is established. Please allow maintainers reasonable time to investigate and coordinate a fix before public disclosure. No response-time or bounty commitment is made.
