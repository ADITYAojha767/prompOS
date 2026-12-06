"""PromptOS Backend Gateway (Layer 3 & Layer 4).

Provides an asynchronous FastAPI middleware that:
- Protects the Gemini API key server-side
- Calls Gemini Flash via the official google-genai SDK (async client.aio.interactions)
- Caches repeat optimizations and enforces lightweight per-IP rate limiting
- Falls back cleanly to a deterministic local optimizer if upstream Gemini times out
- Optionally routes to a local Ollama endpoint when PROMPTOS_PROVIDER=ollama
"""

from __future__ import annotations

import asyncio
import json
import os
import re
import time
from collections import defaultdict, deque
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Literal, Optional

import httpx
from dotenv import load_dotenv
from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from google import genai
from pydantic import BaseModel, Field

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")

DEFAULT_MODEL = os.getenv("PROMPTOS_MODEL", "gemini-3.1-flash-lite")
DEFAULT_THINKING_LEVEL = os.getenv("PROMPTOS_THINKING_LEVEL", "minimal")
GEMINI_TIMEOUT_SECONDS = float(os.getenv("PROMPTOS_TIMEOUT_SECONDS", "20"))
PROVIDER = os.getenv("PROMPTOS_PROVIDER", "gemini").lower()
OLLAMA_BASE_URL = os.getenv("OLLAMA_BASE_URL", "http://127.0.0.1:11434")
OLLAMA_MODEL = os.getenv("OLLAMA_MODEL", "llama3.2")
CACHE_TTL_SECONDS = 600
TOKEN_CACHE_TTL_SECONDS = 60
RATE_LIMIT_MAX_REQUESTS = 60
RATE_LIMIT_WINDOW_SECONDS = 60
SUPABASE_URL = os.getenv("SUPABASE_URL", "https://valxkydqzjiezexpppae.supabase.co").strip()
SUPABASE_ANON_KEY = os.getenv("SUPABASE_ANON_KEY", "sb_publishable_pupi331v5tGJgk0IJNCHHg_0Nj4Zpql").strip()

OPTIMIZE_MODES: dict[str, str] = {
    "auto": "Automatically infer task type and best target structure.",
    "coding": "Optimize for software engineering, debugging, and architecture.",
    "research": "Optimize for synthesis, citations, and edge-case analysis.",
    "writing": "Optimize for clarity, tone, audience, and structure.",
    "concise": "Keep the upgraded prompt crisp, direct, and minimal.",
}

SYSTEM_INSTRUCTION = "\n".join(
    [
        "You are PromptOS, a sub-1.5-second meta-prompting and cross-model routing engine.",
        "Transform the user's raw or vague draft prompt into a high-signal structured prompt using three explicit sections:",
        "1. [Role & Objective]",
        "2. [Context & Constraints]",
        "3. [Step-by-Step Output Format]",
        "Rules:",
        "- Preserve every concrete fact, code snippet, variable name, URL, language, or constraint from the user's draft.",
        "- Do NOT invent fabricated user files, metrics, or facts; state sensible assumptions or placeholders where needed.",
        "- Keep optimized_prompt crisp, scannable, and immediately executable by an LLM.",
        "- Choose the optimal target model & platform in routing_recommendation:",
        "  * 'claude' (e.g., 'Claude 3.5 Sonnet') for software engineering, debugging, refactoring, and nuanced prose.",
        "  * 'perplexity' (e.g., 'Perplexity') for live web search, current events, and source-grounded research.",
        "  * 'gemini' (e.g., 'Gemini 3.8 Flash' or 'Gemini 3.1 Flash-Lite') for large-context synthesis, extraction, and analysis.",
        "  * 'chatgpt' (e.g., 'GPT-4o') for general brainstorming and conversational iteration.",
        "- Return ONLY valid JSON adhering to the response schema.",
    ]
)

RESPONSE_JSON_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "task_category": {
            "type": "string",
            "enum": ["coding", "live_search", "writing", "analysis", "reasoning", "creative", "general"],
        },
        "role_and_objective": {"type": "string"},
        "context_and_constraints": {"type": "string"},
        "step_by_step_output_format": {"type": "string"},
        "optimized_prompt": {"type": "string"},
        "routing_recommendation": {
            "type": "object",
            "properties": {
                "recommended_platform": {
                    "type": "string",
                    "enum": ["claude", "perplexity", "gemini", "chatgpt"],
                },
                "recommended_model": {"type": "string"},
                "reason": {"type": "string"},
                "confidence": {"type": "string", "enum": ["high", "medium", "low"]},
            },
            "required": ["recommended_platform", "recommended_model", "reason", "confidence"],
        },
        "improvements": {
            "type": "array",
            "items": {"type": "string"},
        },
    },
    "required": [
        "task_category",
        "role_and_objective",
        "context_and_constraints",
        "step_by_step_output_format",
        "optimized_prompt",
        "routing_recommendation",
        "improvements",
    ],
}


class OptimizeRequest(BaseModel):
    prompt: str = Field(..., min_length=1, max_length=20000)
    mode: str = Field(default="auto")
    current_platform: str = Field(default="unknown")
    model: Optional[str] = Field(default=None)
    thinking_level: Optional[str] = Field(default=None)


class RoutingRecommendation(BaseModel):
    recommended_platform: Literal["claude", "perplexity", "gemini", "chatgpt"]
    recommended_model: str
    reason: str
    confidence: Literal["high", "medium", "low"] = "medium"


class OptimizeResponse(BaseModel):
    task_category: str
    role_and_objective: str
    context_and_constraints: str
    step_by_step_output_format: str
    optimized_prompt: str
    routing_recommendation: RoutingRecommendation
    improvements: list[str]
    original_prompt: str
    engine: str
    model_used: str
    latency_ms: int
    cached: bool = False


class GatewayState:
    def __init__(self) -> None:
        self.genai_client: Optional[genai.Client] = None
        self.http_client: Optional[httpx.AsyncClient] = None
        self.cache: dict[tuple[str, str, str], tuple[float, OptimizeResponse]] = {}
        self.token_cache: dict[str, tuple[float, str]] = {}
        self.rate_buckets: dict[str, deque[float]] = defaultdict(deque)


state = GatewayState()


def build_user_prompt(raw_prompt: str, mode: str, current_platform: str) -> str:
    safe_mode = mode if mode in OPTIMIZE_MODES else "auto"
    mode_hint = OPTIMIZE_MODES[safe_mode]
    return "\n".join(
        [
            f"Current Web Interface: {current_platform}",
            f"Optimization Mode: {safe_mode} ({mode_hint})",
            "Raw User Prompt:",
            '"""',
            raw_prompt.strip(),
            '"""',
        ]
    )


def format_structured_prompt(role: str, constraints: str, output_format: str) -> str:
    return "\n".join(
        [
            "[Role & Objective]",
            role.strip(),
            "",
            "[Context & Constraints]",
            constraints.strip(),
            "",
            "[Step-by-Step Output Format]",
            output_format.strip(),
        ]
    ).strip()


def extract_interaction_text(interaction: Any) -> str:
    """Extract model text cleanly across google-genai Interaction objects or dicts."""
    output_text = getattr(interaction, "output_text", None)
    if isinstance(output_text, str) and output_text.strip():
        return output_text.strip()

    steps = getattr(interaction, "steps", None) or []
    parts: list[str] = []
    for step in steps:
        if getattr(step, "type", None) == "model_output":
            for block in getattr(step, "content", None) or []:
                text = getattr(block, "text", None)
                if isinstance(text, str):
                    parts.append(text)
    if parts:
        return "".join(parts).strip()

    outputs = getattr(interaction, "outputs", None) or []
    for out in reversed(outputs):
        text = getattr(out, "text", None)
        if isinstance(text, str) and text.strip():
            return text.strip()

    return ""


def strip_json_fences(raw_text: str) -> str:
    trimmed = raw_text.strip()
    match = re.match(r"^```(?:json)?\s*([\s\S]*?)\s*```$", trimmed, re.IGNORECASE)
    return match.group(1).strip() if match else trimmed


def parse_model_json(raw_text: str, original_prompt: str, engine: str, model_used: str, latency_ms: int) -> OptimizeResponse:
    data = json.loads(strip_json_fences(raw_text))
    role = str(data.get("role_and_objective") or "").strip()
    constraints = str(data.get("context_and_constraints") or "").strip()
    output_format = str(data.get("step_by_step_output_format") or "").strip()

    optimized = str(data.get("optimized_prompt") or "").strip()
    if not optimized and (role or constraints or output_format):
        optimized = format_structured_prompt(role, constraints, output_format)
    if not optimized:
        raise ValueError("Model returned empty optimized_prompt")

    rec = data.get("routing_recommendation") or {}
    platform = rec.get("recommended_platform", "gemini")
    if platform not in {"claude", "perplexity", "gemini", "chatgpt"}:
        platform = "gemini"

    confidence = rec.get("confidence", "medium")
    if confidence not in {"high", "medium", "low"}:
        confidence = "medium"

    improvements = data.get("improvements")
    if not isinstance(improvements, list) or not improvements:
        improvements = ["Added structured role", "Clarified constraints", "Defined output steps"]

    return OptimizeResponse(
        task_category=str(data.get("task_category") or "general"),
        role_and_objective=role,
        context_and_constraints=constraints,
        step_by_step_output_format=output_format,
        optimized_prompt=optimized,
        routing_recommendation=RoutingRecommendation(
            recommended_platform=platform,
            recommended_model=str(rec.get("recommended_model") or platform.title()),
            reason=str(rec.get("reason") or "Best overall fit for this task."),
            confidence=confidence,
        ),
        improvements=[str(x) for x in improvements[:4]],
        original_prompt=original_prompt,
        engine=engine,
        model_used=model_used,
        latency_ms=latency_ms,
    )


def run_local_heuristic_optimize(raw_prompt: str, mode: str, latency_ms: int, engine: str = "fastapi-fallback") -> OptimizeResponse:
    text = raw_prompt.strip()
    lower = text.lower()
    active_mode = mode if mode in OPTIMIZE_MODES and mode != "auto" else None

    category = "general"
    platform: Literal["claude", "perplexity", "gemini", "chatgpt"] = "gemini"
    model = "Gemini 3.8 Flash"
    reason = "Balanced reasoning and structured output for general tasks."
    role = "Act as a domain expert and clear technical communicator."
    constraints = f'Address the core request directly: "{text}". Avoid filler, state assumptions explicitly, and prioritize accuracy.'
    output_format = "1. Direct answer or solution first.\n2. Key rationale, tradeoffs, or edge cases.\n3. Concrete next steps or verification checklist."

    is_coding = active_mode == "coding" or bool(
        re.search(r"\b(code|bug|debug|fix|refactor|api|react|python|js|typescript|sql|postgres|regex|function|class|error|docker|css|html)\b", lower)
    )
    is_search = active_mode == "research" or bool(
        re.search(r"\b(latest|today|2026|2025|news|price|current|who is|compare|market|sources|cite|search)\b", lower)
    )
    is_writing = active_mode == "writing" or bool(
        re.search(r"\b(write|email|blog|essay|tweet|linkedin|copy|rewrite|tone|pitch|cover letter)\b", lower)
    )
    is_analysis = bool(re.search(r"\b(analy[sz]e|summariz|extract|table|json|csv|pdf|compare|pros and cons|strategy|plan)\b", lower))

    if is_coding:
        category = "coding"
        platform = "claude"
        model = "Claude 3.5 Sonnet"
        reason = "Strongest accuracy for code generation, SQL/API debugging, and architectural tradeoffs."
        role = "Act as a senior staff software engineer specializing in clean, production-grade implementation and performance debugging."
        constraints = f'Solve the technical request: "{text}". Address edge cases, indexing/complexity, error handling, and idiomatic patterns without inventing unsupported APIs.'
        output_format = "1. Root-cause or architectural diagnosis.\n2. Clean, copy-ready solution or query.\n3. Edge cases and quick verification steps."
    elif is_search:
        category = "live_search"
        platform = "perplexity"
        model = "Perplexity"
        reason = "Ideal for live web search, up-to-date facts, and source-grounded citations."
        role = "Act as an evidence-driven research analyst."
        constraints = f'Investigate: "{text}". Prioritize recent, authoritative sources, distinguish verified facts from estimates, and include citations.'
        output_format = "1. Executive summary (3-5 bullets).\n2. Detailed findings with dates and sources.\n3. Key caveats or open questions."
    elif is_writing:
        category = "writing"
        platform = "chatgpt"
        model = "GPT-4o"
        reason = "Strong conversational tone control and iterative copywriting fluency."
        role = "Act as an experienced editor and persuasive writer."
        constraints = f'Draft content for: "{text}". Match the intended audience, avoid clichés, and keep every sentence purposeful.'
        output_format = "1. Primary polished draft.\n2. One punchier/shorter alternative.\n3. Brief note on tone choices."
    elif is_analysis:
        category = "analysis"
        platform = "gemini"
        model = "Gemini 3.8 Flash"
        reason = "Optimized for structured synthesis, multi-constraint extraction, and clear formatting."
        role = "Act as a principal systems and data analyst."
        constraints = f'Analyze: "{text}". Use structured comparisons, highlight key tradeoffs, and surface hidden assumptions.'
        output_format = "1. Structured summary or comparison table.\n2. Key insights & risk factors.\n3. Recommended action plan."

    if active_mode == "concise":
        output_format = "1. Concise direct answer (under 150 words).\n2. Bullet points for essential steps or caveats only."

    return OptimizeResponse(
        task_category=category,
        role_and_objective=role,
        context_and_constraints=constraints,
        step_by_step_output_format=output_format,
        optimized_prompt=format_structured_prompt(role, constraints, output_format),
        routing_recommendation=RoutingRecommendation(
            recommended_platform=platform,
            recommended_model=model,
            reason=reason,
            confidence="medium",
        ),
        improvements=["Added [Role & Objective]", "Specified constraints & scope", "Structured step-by-step output"],
        original_prompt=text,
        engine=engine,
        model_used="local-heuristic",
        latency_ms=max(1, latency_ms),
    )


def enforce_rate_limit(client_ip: str) -> None:
    now = time.monotonic()
    bucket = state.rate_buckets[client_ip]
    while bucket and (now - bucket[0]) > RATE_LIMIT_WINDOW_SECONDS:
        bucket.popleft()
    if len(bucket) >= RATE_LIMIT_MAX_REQUESTS:
        raise HTTPException(status_code=429, detail="Rate limit exceeded. Try again in a minute.")
    bucket.append(now)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if api_key:
        state.genai_client = genai.Client(api_key=api_key)
    state.http_client = httpx.AsyncClient(timeout=GEMINI_TIMEOUT_SECONDS)
    try:
        yield
    finally:
        if state.http_client:
            await state.http_client.aclose()


app = FastAPI(title="PromptOS Backend Gateway", version="0.1.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
async def health() -> dict[str, Any]:
    return {
        "status": "ok",
        "provider": PROVIDER,
        "model": DEFAULT_MODEL,
        "thinking_level": DEFAULT_THINKING_LEVEL,
        "timeout_seconds": GEMINI_TIMEOUT_SECONDS,
        "gemini_key_configured": bool(state.genai_client or os.getenv("GEMINI_API_KEY", "").strip()),
        "cache_entries": len(state.cache),
    }


async def call_gemini_via_sdk(req: OptimizeRequest, model: str, thinking_level: str) -> OptimizeResponse:
    if state.genai_client is None:
        api_key = os.getenv("GEMINI_API_KEY", "").strip()
        if not api_key:
            raise RuntimeError("GEMINI_API_KEY is not configured on the FastAPI server.")
        state.genai_client = genai.Client(api_key=api_key)

    started = time.perf_counter()
    user_input = build_user_prompt(req.prompt, req.mode, req.current_platform)

    interaction = await asyncio.wait_for(
        state.genai_client.aio.interactions.create(
            model=model,
            system_instruction=SYSTEM_INSTRUCTION,
            input=user_input,
            generation_config={
                "thinking_level": thinking_level,
                "temperature": 0.25,
                "max_output_tokens": 2048,
            },
            response_format={
                "type": "text",
                "mime_type": "application/json",
                "schema": RESPONSE_JSON_SCHEMA,
            },
            timeout=GEMINI_TIMEOUT_SECONDS,
        ),
        timeout=GEMINI_TIMEOUT_SECONDS + 1.0,
    )

    raw_text = extract_interaction_text(interaction)
    if not raw_text:
        raise ValueError("Empty response from Gemini Interactions API.")

    elapsed_ms = max(1, int((time.perf_counter() - started) * 1000))
    return parse_model_json(raw_text, req.prompt, engine="fastapi-gemini", model_used=model, latency_ms=elapsed_ms)


async def call_ollama(req: OptimizeRequest) -> OptimizeResponse:
    if state.http_client is None:
        state.http_client = httpx.AsyncClient(timeout=GEMINI_TIMEOUT_SECONDS)

    started = time.perf_counter()
    payload = {
        "model": OLLAMA_MODEL,
        "stream": False,
        "format": "json",
        "messages": [
            {"role": "system", "content": SYSTEM_INSTRUCTION},
            {"role": "user", "content": build_user_prompt(req.prompt, req.mode, req.current_platform)},
        ],
    }
    resp = await state.http_client.post(f"{OLLAMA_BASE_URL.rstrip('/')}/api/chat", json=payload)
    resp.raise_for_status()
    data = resp.json()
    content = data.get("message", {}).get("content", "")
    elapsed_ms = max(1, int((time.perf_counter() - started) * 1000))
    return parse_model_json(content, req.prompt, engine="fastapi-ollama", model_used=OLLAMA_MODEL, latency_ms=elapsed_ms)


async def verify_supabase_token(authorization: Optional[str] = Header(default=None)) -> str:
    """Verify the caller's Supabase access token against Supabase Auth before hitting Gemini."""
    if not authorization:
        raise HTTPException(status_code=401, detail="Missing Authorization header.")

    scheme, _, token = authorization.strip().partition(" ")
    if scheme.lower() != "bearer" or not token.strip():
        raise HTTPException(status_code=401, detail="Authorization header must use Bearer <token>.")

    clean_token = token.strip()
    now = time.monotonic()
    cached = state.token_cache.get(clean_token)
    if cached and cached[0] > now:
        return cached[1]

    if not SUPABASE_URL or not SUPABASE_ANON_KEY:
        raise HTTPException(status_code=500, detail="Supabase verification config missing on server.")

    if state.http_client is None:
        state.http_client = httpx.AsyncClient(timeout=GEMINI_TIMEOUT_SECONDS)

    try:
        resp = await state.http_client.get(
            f"{SUPABASE_URL.rstrip('/')}/auth/v1/user",
            headers={
                "apikey": SUPABASE_ANON_KEY,
                "Authorization": f"Bearer {clean_token}",
            },
            timeout=8.0,
        )
    except Exception as exc:
        raise HTTPException(status_code=401, detail=f"Supabase token verification failed: {exc}") from exc

    if resp.status_code != 200:
        raise HTTPException(status_code=401, detail="Invalid or expired Supabase access token.")

    user_data = resp.json()
    user_id = str(user_data.get("id") or "").strip()
    if not user_id:
        raise HTTPException(status_code=401, detail="Invalid Supabase user payload.")

    state.token_cache[clean_token] = (now + TOKEN_CACHE_TTL_SECONDS, user_id)
    return user_id


@app.post("/optimize", response_model=OptimizeResponse)
async def optimize(
    req: OptimizeRequest,
    request: Request,
    user_id: str = Depends(verify_supabase_token),
) -> OptimizeResponse:
    client_ip = request.client.host if request.client else "local"
    enforce_rate_limit(f"{user_id}:{client_ip}")

    prompt_clean = req.prompt.strip()
    if not prompt_clean:
        raise HTTPException(status_code=400, detail="Prompt cannot be empty.")

    model = req.model or DEFAULT_MODEL
    thinking_level = req.thinking_level or ("minimal" if "flash-lite" in model else DEFAULT_THINKING_LEVEL)
    cache_key = (prompt_clean, req.mode, model)

    now = time.monotonic()
    cached_entry = state.cache.get(cache_key)
    if cached_entry and (now - cached_entry[0]) < CACHE_TTL_SECONDS:
        return cached_entry[1].model_copy(update={"cached": True, "latency_ms": 1})

    started = time.perf_counter()
    try:
        if PROVIDER == "ollama":
            result = await call_ollama(req)
        else:
            result = await call_gemini_via_sdk(req, model=model, thinking_level=thinking_level)
    except Exception:
        # Resilient fallback: never return a timeout/hang to the browser extension
        elapsed_ms = max(1, int((time.perf_counter() - started) * 1000))
        return run_local_heuristic_optimize(prompt_clean, req.mode, latency_ms=elapsed_ms, engine="fastapi-fallback")

    state.cache[cache_key] = (now, result)
    return result
