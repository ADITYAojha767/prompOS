/* global chrome, importScripts, PromptOSConfig, PromptOSCore, PromptOSSupabase */
"use strict";

importScripts("../shared/config.js");
importScripts("../shared/promptos-core.js");
importScripts("../vendor/supabase.min.js");
importScripts("../shared/supabaseClient.js");

const INTERACTIONS_ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/interactions";
const API_REVISION = "2026-05-20";
const REQUEST_TIMEOUT_MS = 45000;
const GATEWAY_TIMEOUT_MS = 28000;

function todayKey() {
  return new Date().toISOString().slice(0, 10);
}

async function getSettings() {
  const stored = await chrome.storage.local.get("promptos_settings");
  const storedSettings = stored.promptos_settings || {};
  if (!storedSettings.userCustomized) {
    return {
      ...PromptOSCore.DEFAULT_SETTINGS,
      ...storedSettings,
      gatewayMode: PromptOSCore.DEFAULT_SETTINGS.gatewayMode,
      model: PromptOSCore.DEFAULT_SETTINGS.model,
      thinkingLevel: PromptOSCore.DEFAULT_SETTINGS.thinkingLevel,
      apiKey: storedSettings.apiKey || PromptOSCore.DEFAULT_SETTINGS.apiKey
    };
  }
  return {
    ...PromptOSCore.DEFAULT_SETTINGS,
    ...storedSettings,
    gatewayMode: PromptOSCore.DEFAULT_SETTINGS.gatewayMode,
    gatewayUrl: PromptOSConfig.FASTAPI_GATEWAY_URL,
    apiKey: storedSettings.apiKey || PromptOSCore.DEFAULT_SETTINGS.apiKey
  };
}

async function saveSettings(partial) {
  const current = await getSettings();
  const next = { ...current, ...(partial || {}) };
  await chrome.storage.local.set({ promptos_settings: next });
  return next;
}

async function recordUsageStats(latencyMs) {
  const today = todayKey();
  const stored = await chrome.storage.local.get("promptos_stats");
  const prev = stored.promptos_stats || {};
  const isSameDay = prev.date === today;

  const next = {
    date: today,
    count: (isSameDay ? prev.count || 0 : 0) + 1,
    totalCount: (prev.totalCount || 0) + 1,
    totalLatencyMs: (isSameDay ? prev.totalLatencyMs || 0 : 0) + latencyMs,
    lastLatencyMs: latencyMs
  };

  await chrome.storage.local.set({ promptos_stats: next });
  return next;
}

async function getUsageStats() {
  const today = todayKey();
  const stored = await chrome.storage.local.get("promptos_stats");
  const prev = stored.promptos_stats || {};
  if (prev.date !== today) {
    return {
      date: today,
      count: 0,
      totalCount: prev.totalCount || 0,
      totalLatencyMs: 0,
      lastLatencyMs: prev.lastLatencyMs || 0
    };
  }
  return prev;
}

function formatApiError(status, bodyText) {
  let detail = bodyText;
  try {
    const parsed = JSON.parse(bodyText);
    detail = parsed?.error?.message || parsed?.message || bodyText;
  } catch {
    // Keep raw text if not JSON
  }

  if (status === 400) {
    return `Gemini API 400 Bad Request: ${detail}`;
  }
  if (status === 401 || status === 403) {
    return `Invalid or unauthorized Gemini API key (${status}). Check your Google AI Studio key in PromptOS Settings.`;
  }
  if (status === 429) {
    return `Rate limit exceeded (429). Wait a moment or switch to Gemini 3.1 Flash-Lite in Settings.`;
  }
  return `Gemini API error (${status}): ${detail}`;
}

async function callGeminiInteractions({ apiKey, model, thinkingLevel, rawPrompt, mode, currentPlatform }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const payload = {
      model: model || PromptOSCore.DEFAULT_MODEL,
      system_instruction: PromptOSCore.SYSTEM_INSTRUCTION,
      input: PromptOSCore.buildUserPrompt(rawPrompt, { mode, currentPlatform }),
      generation_config: {
        thinking_level: thinkingLevel || "low",
        temperature: 0.25,
        max_output_tokens: 2048
      },
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: PromptOSCore.RESPONSE_JSON_SCHEMA
      }
    };

    const response = await fetch(INTERACTIONS_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
        "Api-Revision": API_REVISION
      },
      body: JSON.stringify(payload),
      signal: controller.signal
    });

    const responseText = await response.text();
    if (!response.ok) {
      throw new Error(formatApiError(response.status, responseText));
    }

    const data = JSON.parse(responseText);
    const extractedText = PromptOSCore.extractInteractionText(data);
    if (!extractedText) {
      throw new Error("Gemini returned an empty response payload.");
    }

    return PromptOSCore.parseOptimizationPayload(extractedText, rawPrompt);
  } catch (err) {
    if (err.name === "AbortError") {
      throw new Error(`Optimization request timed out (>${Math.round(REQUEST_TIMEOUT_MS / 1000)}s). Please try again.`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function callCustomGateway({ gatewayUrl, accessToken, rawPrompt, mode, currentPlatform, model, thinkingLevel }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GATEWAY_TIMEOUT_MS);

  try {
    const headers = { "Content-Type": "application/json" };
    if (accessToken) {
      headers.Authorization = `Bearer ${accessToken}`;
    }

    const response = await fetch(gatewayUrl, {
      method: "POST",
      headers,
      body: JSON.stringify({
        prompt: rawPrompt,
        mode: mode || "auto",
        current_platform: currentPlatform || "unknown",
        model: model || PromptOSCore.DEFAULT_MODEL,
        thinking_level: thinkingLevel || "minimal"
      }),
      signal: controller.signal
    });

    const text = await response.text();
    if (response.status === 401) {
      const authErr = new Error("Session expired or unauthorized. Please sign in to PromptOS.");
      authErr.code = "AUTH_REQUIRED";
      throw authErr;
    }
    if (!response.ok) {
      throw new Error(`Gateway error (${response.status}): ${text}`);
    }

    const data = JSON.parse(text);
    const payloadText = typeof data === "string" ? data : JSON.stringify(data);
    const parsed = PromptOSCore.parseOptimizationPayload(payloadText, rawPrompt);
    return {
      parsed,
      engine: data.cached ? "fastapi-cached" : (data.engine || "fastapi-gateway"),
      modelUsed: data.model_used || "gateway"
    };
  } catch (err) {
    if (err.name === "AbortError") {
      throw new Error("FastAPI gateway request timed out.");
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function handleOptimize(message) {
  const rawPrompt = String(message.prompt || "").trim();
  if (!rawPrompt) {
    return { ok: false, code: "EMPTY_PROMPT", error: "Type a draft prompt first before clicking Optimize." };
  }

  const settings = await getSettings();
  const gatewayUrl = (typeof PromptOSConfig !== "undefined" && PromptOSConfig.FASTAPI_GATEWAY_URL)
    ? PromptOSConfig.FASTAPI_GATEWAY_URL
    : settings.gatewayUrl;
  const mode = message.mode || settings.defaultMode || "auto";
  const currentPlatform = message.currentPlatform || "unknown";
  const startedAt = Date.now();

  try {
    let result;
    let engine = "gemini";
    let modelUsed = settings.model || PromptOSCore.DEFAULT_MODEL;

    if (settings.gatewayMode === "fastapi" && gatewayUrl) {
      const sessionInfo = await PromptOSSupabase.getCurrentSession();
      const accessToken = sessionInfo?.session?.access_token || "";

      if (!accessToken) {
        if (!settings.allowDemoFallback) {
          return {
            ok: false,
            code: "AUTH_REQUIRED",
            error: "Sign in to PromptOS to use the AI optimization gateway."
          };
        }
        result = PromptOSCore.runLocalHeuristicOptimize(rawPrompt, { mode, currentPlatform });
        engine = "local-demo";
        modelUsed = "local-heuristic";
      } else {
        try {
          const gw = await callCustomGateway({
            gatewayUrl,
            accessToken,
            rawPrompt,
            mode,
            currentPlatform,
            model: modelUsed,
            thinkingLevel: settings.thinkingLevel || "minimal"
          });
          result = gw.parsed;
          engine = gw.engine;
          modelUsed = gw.modelUsed;
        } catch (gwErr) {
          if (gwErr.code === "AUTH_REQUIRED") {
            return { ok: false, code: "AUTH_REQUIRED", error: gwErr.message };
          }
          if (!settings.allowDemoFallback) {
            throw new Error(`Optimization gateway unreachable (${gwErr.message}).`);
          }
          result = PromptOSCore.runLocalHeuristicOptimize(rawPrompt, { mode, currentPlatform });
          engine = "fastapi-offline-fallback";
          modelUsed = "local-heuristic";
        }
      }
    } else if (settings.gatewayMode === "demo" || (!settings.apiKey && settings.allowDemoFallback)) {
      result = PromptOSCore.runLocalHeuristicOptimize(rawPrompt, { mode, currentPlatform });
      engine = "local-demo";
      modelUsed = "local-heuristic";
    } else {
      if (!settings.apiKey) {
        return {
          ok: false,
          code: "MISSING_API_KEY",
          error: "Add your free Google AI Studio API key in PromptOS Settings (or enable Demo Fallback)."
        };
      }
      try {
        result = await callGeminiInteractions({
          apiKey: settings.apiKey.trim(),
          model: modelUsed,
          thinkingLevel: settings.thinkingLevel || "minimal",
          rawPrompt,
          mode,
          currentPlatform
        });
      } catch (directErr) {
        if (!settings.allowDemoFallback) {
          throw directErr;
        }
        result = PromptOSCore.runLocalHeuristicOptimize(rawPrompt, { mode, currentPlatform });
        engine = "timeout-fallback";
        modelUsed = "local-heuristic";
      }
    }

    const latencyMs = Math.max(1, Date.now() - startedAt);
    const stats = await recordUsageStats(latencyMs);

    let historySaved = false;
    try {
      if (typeof PromptOSSupabase !== "undefined") {
        const saveRes = await PromptOSSupabase.savePromptHistory({
          raw_prompt: rawPrompt,
          enhanced_prompt: result.optimized_prompt,
          model_used: `${modelUsed} (${engine})`
        });
        historySaved = Boolean(saveRes && saveRes.saved);
      }
    } catch {
      // Do not fail prompt optimization if Supabase history sync fails
      historySaved = false;
    }

    return {
      ok: true,
      result,
      latencyMs,
      engine,
      modelUsed,
      stats,
      historySaved
    };
  } catch (err) {
    return {
      ok: false,
      code: "OPTIMIZE_FAILED",
      error: err?.message || "Unexpected optimization error."
    };
  }
}

async function handleTestConnection(message) {
  const apiKey = String(message.apiKey || "").trim();
  const model = String(message.model || PromptOSCore.DEFAULT_MODEL).trim();
  if (!apiKey) {
    return { ok: false, error: "Please enter a Google AI Studio API key first." };
  }

  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(INTERACTIONS_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
        "Api-Revision": API_REVISION
      },
      body: JSON.stringify({
        model,
        input: "Reply with the word OK.",
        generation_config: {
          thinking_level: "low",
          max_output_tokens: 128
        }
      }),
      signal: controller.signal
    });

    const text = await response.text();
    if (!response.ok) {
      return { ok: false, error: formatApiError(response.status, text) };
    }

    const data = JSON.parse(text);
    const reply = PromptOSCore.extractInteractionText(data);
    return {
      ok: true,
      latencyMs: Math.max(1, Date.now() - startedAt),
      model,
      reply: reply || "OK"
    };
  } catch (err) {
    return {
      ok: false,
      error: err?.name === "AbortError" ? "Connection test timed out." : (err?.message || "Connection failed.")
    };
  } finally {
    clearTimeout(timer);
  }
}

chrome.runtime.onInstalled.addListener(async () => {
  const existing = await chrome.storage.local.get("promptos_settings");
  if (!existing.promptos_settings) {
    await chrome.storage.local.set({ promptos_settings: PromptOSCore.DEFAULT_SETTINGS });
  }
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== "optimize-active-prompt") return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab && tab.id) {
    chrome.tabs.sendMessage(tab.id, { type: "PROMPTOS_TRIGGER_OPTIMIZE" }).catch(() => {});
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || !message.type) return false;

  (async () => {
    switch (message.type) {
      case "PROMPTOS_OPTIMIZE":
        sendResponse(await handleOptimize(message));
        break;
      case "PROMPTOS_TEST_KEY":
        sendResponse(await handleTestConnection(message));
        break;
      case "PROMPTOS_GET_SETTINGS":
        sendResponse({ ok: true, settings: await getSettings() });
        break;
      case "PROMPTOS_SAVE_SETTINGS":
        sendResponse({ ok: true, settings: await saveSettings(message.settings) });
        break;
      case "PROMPTOS_GET_STATS":
        sendResponse({ ok: true, stats: await getUsageStats() });
        break;
      case "PROMPTOS_OPEN_OPTIONS":
        await chrome.runtime.openOptionsPage();
        sendResponse({ ok: true });
        break;
      default:
        sendResponse({ ok: false, error: `Unknown message type: ${message.type}` });
    }
  })();

  return true; // Keep message channel open for async response
});
