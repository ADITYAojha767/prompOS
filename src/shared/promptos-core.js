(function (root) {
  "use strict";

  const DEFAULT_MODEL = "gemini-3.1-flash-lite";

  const MODELS = [
    {
      id: "gemini-3.1-flash-lite",
      label: "Gemini 3.1 Flash-Lite (Recommended · Fastest Free Tier)",
      defaultThinkingLevel: "minimal"
    },
    {
      id: "gemini-3.8-flash",
      label: "Gemini 3.8 Flash (Deeper Reasoning · Free Tier)",
      defaultThinkingLevel: "low"
    },
    {
      id: "gemini-4-neon",
      label: "Gemini 4 Neon (Frontier · Paid Tier)",
      defaultThinkingLevel: "low"
    }
  ];

  const OPTIMIZE_MODES = {
    auto: { id: "auto", label: "Auto", hint: "Automatically infer task type and best target structure." },
    coding: { id: "coding", label: "Code", hint: "Optimize for software engineering, debugging, and architecture." },
    research: { id: "research", label: "Research", hint: "Optimize for synthesis, citations, and edge-case analysis." },
    writing: { id: "writing", label: "Write", hint: "Optimize for clarity, tone, audience, and structure." },
    concise: { id: "concise", label: "Concise", hint: "Keep the upgraded prompt crisp, direct, and minimal." }
  };

  const PLATFORM_INFO = {
    claude: {
      id: "claude",
      name: "Claude",
      url: "https://claude.ai/new",
      badgeColor: "#d97757"
    },
    perplexity: {
      id: "perplexity",
      name: "Perplexity",
      url: "https://www.perplexity.ai/",
      badgeColor: "#20b2aa"
    },
    gemini: {
      id: "gemini",
      name: "Gemini",
      url: "https://gemini.google.com/app",
      badgeColor: "#4285f4"
    },
    chatgpt: {
      id: "chatgpt",
      name: "ChatGPT",
      url: "https://chatgpt.com/",
      badgeColor: "#10a37f"
    }
  };

  const cfgRef = root.PromptOSConfig || (typeof require === "function" ? require("./config.js") : {});

  const DEFAULT_SETTINGS = {
    apiKey: "",
    model: DEFAULT_MODEL,
    thinkingLevel: "minimal",
    gatewayMode: "fastapi",
    gatewayUrl: cfgRef.FASTAPI_GATEWAY_URL || "http://127.0.0.1:8000/optimize",
    defaultMode: "auto",
    preferredTargetModel: "best",
    autoShowToolbar: true,
    allowDemoFallback: true
  };

  const RESPONSE_JSON_SCHEMA = {
    type: "object",
    properties: {
      task_category: {
        type: "string",
        enum: ["coding", "live_search", "writing", "analysis", "reasoning", "creative", "general"],
        description: "Primary task category detected from the user's draft prompt."
      },
      role_and_objective: {
        type: "string",
        description: "Concise expert role and clear objective statement."
      },
      context_and_constraints: {
        type: "string",
        description: "Key background context, assumptions, edge cases, and explicit constraints."
      },
      step_by_step_output_format: {
        type: "string",
        description: "Actionable step-by-step instructions and expected response structure."
      },
      optimized_prompt: {
        type: "string",
        description: "Complete ready-to-send prompt using [Role & Objective], [Context & Constraints], and [Step-by-Step Output Format] sections."
      },
      routing_recommendation: {
        type: "object",
        properties: {
          recommended_platform: {
            type: "string",
            enum: ["claude", "perplexity", "gemini", "chatgpt"]
          },
          recommended_model: {
            type: "string",
            description: "Human-readable recommended target model, e.g. 'Claude 3.5 Sonnet', 'Perplexity Sonar', 'Gemini 3.8 Flash', or 'GPT-4o'."
          },
          reason: {
            type: "string",
            description: "One concise sentence explaining why this model fits the task."
          },
          confidence: {
            type: "string",
            enum: ["high", "medium", "low"]
          }
        },
        required: ["recommended_platform", "recommended_model", "reason", "confidence"]
      },
      improvements: {
        type: "array",
        items: { type: "string" },
        description: "2 to 4 short tags describing what was improved."
      }
    },
    required: [
      "task_category",
      "role_and_objective",
      "context_and_constraints",
      "step_by_step_output_format",
      "optimized_prompt",
      "routing_recommendation",
      "improvements"
    ]
  };

  const SYSTEM_INSTRUCTION = [
    "You are PromptOS, a sub-1.5-second meta-prompting and cross-model routing engine.",
    "Transform the user's raw or vague draft prompt into a high-signal structured prompt using three explicit sections:",
    "1. [Role & Objective]",
    "2. [Context & Constraints]",
    "3. [Step-by-Step Output Format]",
    "Rules:",
    "- Preserve every concrete fact, code snippet, variable name, URL, language, or constraint from the user's draft.",
    "- Do NOT invent fabricated user files, metrics, or facts; where context is missing, state sensible clarifying assumptions or placeholders.",
    "- Keep optimized_prompt crisp, scannable, and immediately executable by an LLM (no meta-commentary).",
    "- Choose the optimal target model & platform in routing_recommendation:",
    "  * 'claude' (e.g., 'Claude 3.5 Sonnet') for software engineering, debugging, refactoring, and nuanced prose.",
    "  * 'perplexity' (e.g., 'Perplexity') for live web search, current events, market/fact verification, and cited research.",
    "  * 'gemini' (e.g., 'Gemini 3.8 Flash' or 'Gemini 4 Neon') for large-context synthesis, structured extraction, and multimodal/analytical workflows.",
    "  * 'chatgpt' (e.g., 'GPT-4o') for general brainstorming, conversational iteration, and creative ideation.",
    "- Return ONLY valid JSON adhering to the response schema."
  ].join("\n");

  function buildUserPrompt(rawPrompt, options = {}) {
    const mode = OPTIMIZE_MODES[options.mode] ? options.mode : "auto";
    const currentPlatform = options.currentPlatform || "unknown";
    const modeHint = OPTIMIZE_MODES[mode].hint;

    return [
      `Current Web Interface: ${currentPlatform}`,
      `Optimization Mode: ${mode} (${modeHint})`,
      "Raw User Prompt:",
      "\"\"\"",
      String(rawPrompt || "").trim(),
      "\"\"\""
    ].join("\n");
  }

  function formatStructuredPrompt(sections) {
    const role = (sections.role_and_objective || "").trim();
    const context = (sections.context_and_constraints || "").trim();
    const format = (sections.step_by_step_output_format || "").trim();

    return [
      "[Role & Objective]",
      role,
      "",
      "[Context & Constraints]",
      context,
      "",
      "[Step-by-Step Output Format]",
      format
    ].join("\n").trim();
  }

  function extractInteractionText(apiResponse) {
    if (!apiResponse || typeof apiResponse !== "object") {
      return "";
    }

    if (typeof apiResponse.output_text === "string" && apiResponse.output_text.trim()) {
      return apiResponse.output_text.trim();
    }

    if (Array.isArray(apiResponse.steps)) {
      const textParts = [];
      for (const step of apiResponse.steps) {
        if (step && step.type === "model_output" && Array.isArray(step.content)) {
          for (const part of step.content) {
            if (part && part.type === "text" && typeof part.text === "string") {
              textParts.push(part.text);
            }
          }
        }
      }
      if (textParts.length > 0) {
        return textParts.join("").trim();
      }
    }

    if (Array.isArray(apiResponse.outputs) && apiResponse.outputs.length > 0) {
      for (let i = apiResponse.outputs.length - 1; i >= 0; i -= 1) {
        const out = apiResponse.outputs[i];
        if (out && typeof out.text === "string" && out.text.trim()) {
          return out.text.trim();
        }
      }
    }

    // Fallback for classic generateContent shape if a proxy returns it
    const candidateText = apiResponse?.candidates?.[0]?.content?.parts
      ?.map((p) => (typeof p?.text === "string" ? p.text : ""))
      .join("")
      .trim();
    if (candidateText) {
      return candidateText;
    }

    return "";
  }

  function stripMarkdownJsonFences(text) {
    const trimmed = String(text || "").trim();
    const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
    return match ? match[1].trim() : trimmed;
  }

  function parseOptimizationPayload(rawText, originalPrompt) {
    const cleaned = stripMarkdownJsonFences(rawText);
    const parsed = JSON.parse(cleaned);

    const role = String(parsed.role_and_objective || "").trim();
    const context = String(parsed.context_and_constraints || "").trim();
    const format = String(parsed.step_by_step_output_format || "").trim();

    let optimizedPrompt = String(parsed.optimized_prompt || "").trim();
    if (!optimizedPrompt && (role || context || format)) {
      optimizedPrompt = formatStructuredPrompt({
        role_and_objective: role,
        context_and_constraints: context,
        step_by_step_output_format: format
      });
    }

    if (!optimizedPrompt) {
      throw new Error("Model returned an empty optimized prompt.");
    }

    const rec = parsed.routing_recommendation || {};
    const platformId = PLATFORM_INFO[rec.recommended_platform] ? rec.recommended_platform : "gemini";

    return {
      task_category: parsed.task_category || "general",
      role_and_objective: role,
      context_and_constraints: context,
      step_by_step_output_format: format,
      optimized_prompt: optimizedPrompt,
      routing_recommendation: {
        recommended_platform: platformId,
        recommended_model: String(rec.recommended_model || PLATFORM_INFO[platformId].name),
        reason: String(rec.reason || "Best overall fit for this prompt structure."),
        confidence: ["high", "medium", "low"].includes(rec.confidence) ? rec.confidence : "medium"
      },
      improvements: Array.isArray(parsed.improvements)
        ? parsed.improvements.slice(0, 4).map((x) => String(x))
        : ["Added structured role", "Clarified constraints", "Defined output steps"],
      original_prompt: String(originalPrompt || "")
    };
  }

  function runLocalHeuristicOptimize(rawPrompt, options = {}) {
    const text = String(rawPrompt || "").trim();
    const lower = text.toLowerCase();
    const mode = options.mode && options.mode !== "auto" ? options.mode : null;

    let category = "general";
    let platform = "gemini";
    let model = "Gemini 3.8 Flash";
    let reason = "Balanced reasoning and structured output for general tasks.";
    let role = "Act as a domain expert and clear technical communicator.";
    let constraints = `Address the core request directly: "${text}". Avoid filler, state any assumptions explicitly, and prioritize accuracy.`;
    let format = "1. Direct answer or solution first.\n2. Key rationale, tradeoffs, or edge cases.\n3. Concrete next steps or verification checklist.";

    const isCoding = mode === "coding" || /\b(code|bug|debug|fix|refactor|api|react|python|js|typescript|sql|regex|function|class|error|stack|docker|css|html)\b/i.test(lower);
    const isLiveSearch = mode === "research" || /\b(latest|today|2026|2025|news|price|current|who is|compare|market|sources|cite|search)\b/i.test(lower);
    const isWriting = mode === "writing" || /\b(write|email|blog|essay|tweet|linkedin|copy|rewrite|tone|pitch|cover letter)\b/i.test(lower);
    const isAnalysis = /\b(analy[sz]e|summariz|extract|table|json|csv|pdf|compare|pros and cons|strategy|plan)\b/i.test(lower);

    if (isCoding) {
      category = "coding";
      platform = "claude";
      model = "Claude 3.5 Sonnet";
      reason = "Strongest accuracy for code generation, debugging, and architectural tradeoffs.";
      role = "Act as a senior staff software engineer specializing in clean, production-grade implementation and debugging.";
      constraints = `Solve the user's technical request: "${text}". Ensure edge cases, error handling, and idiomatic patterns are addressed without inventing unsupported APIs.`;
      format = "1. Brief root-cause or architecture overview.\n2. Clean, copy-ready implementation or fix.\n3. Edge cases & quick verification steps.";
    } else if (isLiveSearch) {
      category = "live_search";
      platform = "perplexity";
      model = "Perplexity";
      reason = "Ideal for live web search, up-to-date facts, and source-grounded citations.";
      role = "Act as an evidence-driven research analyst.";
      constraints = `Investigate: "${text}". Prioritize recent, authoritative sources, distinguish verified facts from estimates, and include citations.`;
      format = "1. Executive summary (3-5 bullets).\n2. Detailed findings with dates and sources.\n3. Key caveats or open questions.";
    } else if (isWriting) {
      category = "writing";
      platform = "chatgpt";
      model = "GPT-4o";
      reason = "Great conversational tone control and iterative copywriting fluency.";
      role = "Act as an experienced editor and persuasive writer.";
      constraints = `Draft content for: "${text}". Match the intended audience, avoid clichés, and keep every sentence purposeful.`;
      format = "1. Primary polished draft.\n2. One punchier/shorter alternative.\n3. Quick note on tone and framing choices.";
    } else if (isAnalysis) {
      category = "analysis";
      platform = "gemini";
      model = "Gemini 3.8 Flash";
      reason = "Optimized for structured synthesis, multi-constraint extraction, and clear formatting.";
      role = "Act as a principal systems and data analyst.";
      constraints = `Analyze: "${text}". Use structured comparisons, highlight key tradeoffs, and surface hidden assumptions.`;
      format = "1. Structured summary or comparison table.\n2. Key insights & risk factors.\n3. Recommended decision or action plan.";
    }

    if (mode === "concise") {
      format = "1. Concise direct answer (under 150 words).\n2. Bullet points for essential steps or caveats only.";
    }

    const optimized_prompt = formatStructuredPrompt({
      role_and_objective: role,
      context_and_constraints: constraints,
      step_by_step_output_format: format
    });

    return {
      task_category: category,
      role_and_objective: role,
      context_and_constraints: constraints,
      step_by_step_output_format: format,
      optimized_prompt,
      routing_recommendation: {
        recommended_platform: platform,
        recommended_model: model,
        reason,
        confidence: "medium"
      },
      improvements: [
        "Added [Role & Objective]",
        "Specified constraints & scope",
        "Structured step-by-step output"
      ],
      original_prompt: text,
      engine: "local-demo"
    };
  }

  const api = {
    DEFAULT_MODEL,
    MODELS,
    OPTIMIZE_MODES,
    PLATFORM_INFO,
    DEFAULT_SETTINGS,
    RESPONSE_JSON_SCHEMA,
    SYSTEM_INSTRUCTION,
    buildUserPrompt,
    formatStructuredPrompt,
    extractInteractionText,
    stripMarkdownJsonFences,
    parseOptimizationPayload,
    runLocalHeuristicOptimize
  };

  root.PromptOSCore = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
