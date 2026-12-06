import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const PromptOSCore = require(path.join(ROOT, "src/shared/promptos-core.js"));
const EditorAdapter = require(path.join(ROOT, "src/content/editor-adapter.js"));

test("manifest.json is valid MV3 and all referenced files exist", () => {
  const manifestPath = path.join(ROOT, "manifest.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));

  assert.equal(manifest.manifest_version, 3);
  assert.ok(Array.isArray(manifest.permissions) && manifest.permissions.includes("storage"));
  assert.ok(Array.isArray(manifest.host_permissions) && manifest.host_permissions.includes("https://*.onrender.com/*"));
  assert.ok(manifest.host_permissions.includes("https://*.supabase.co/*"));
  assert.ok(fs.existsSync(path.join(ROOT, "src/shared/config.js")));
  assert.ok(fs.existsSync(path.join(ROOT, "src/vendor/supabase.min.js")));
  assert.ok(fs.existsSync(path.join(ROOT, "src/shared/supabaseClient.js")));
  assert.ok(fs.existsSync(path.join(ROOT, "supabase_schema.sql")));

  const configMod = require(path.join(ROOT, "src/shared/config.js"));
  assert.equal(configMod.DEFAULT_API_URL, "https://promptos-api.onrender.com");
  assert.equal(configMod.FASTAPI_GATEWAY_URL, "https://promptos-api.onrender.com/optimize");

  const gitignore = fs.readFileSync(path.join(ROOT, ".gitignore"), "utf8");
  for (const entry of [".env", "__pycache__/", "node_modules/", ".venv/"]) {
    assert.ok(gitignore.includes(entry), `Missing ${entry} in .gitignore`);
  }
  assert.ok(manifest.background?.service_worker);
  assert.ok(fs.existsSync(path.join(ROOT, manifest.background.service_worker)));

  assert.ok(manifest.action?.default_popup);
  assert.ok(fs.existsSync(path.join(ROOT, manifest.action.default_popup)));

  assert.ok(manifest.options_page);
  assert.ok(fs.existsSync(path.join(ROOT, manifest.options_page)));

  for (const iconPath of Object.values(manifest.icons || {})) {
    assert.ok(fs.existsSync(path.join(ROOT, iconPath)), `Missing icon: ${iconPath}`);
  }

  assert.ok(Array.isArray(manifest.content_scripts) && manifest.content_scripts.length > 0);
  for (const cs of manifest.content_scripts) {
    for (const jsFile of cs.js || []) {
      assert.ok(fs.existsSync(path.join(ROOT, jsFile)), `Missing content script: ${jsFile}`);
    }
  }
});

test("all JavaScript files pass Node syntax check", () => {
  const jsFiles = [
    "src/shared/config.js",
    "src/shared/promptos-core.js",
    "src/shared/supabaseClient.js",
    "src/background/service-worker.js",
    "src/content/editor-adapter.js",
    "src/content/content-script.js",
    "src/ui/popup.js",
    "src/ui/options.js"
  ];

  for (const rel of jsFiles) {
    const abs = path.join(ROOT, rel);
    execFileSync(process.execPath, ["--check", abs], { stdio: "pipe" });
  }

  for (const htmlRel of ["src/ui/popup.html", "src/ui/options.html"]) {
    const html = fs.readFileSync(path.join(ROOT, htmlRel), "utf8");
    assert.doesNotMatch(html, /<script[^>]+src=["']https?:\/\//i, `External CDN script disallowed in ${htmlRel}`);
  }

  const optionsHtml = fs.readFileSync(path.join(ROOT, "src/ui/options.html"), "utf8");
  assert.doesNotMatch(optionsHtml, /id=["'](supabase-url|supabase-anon-key|gateway-url|api-key)["']/i);
});

test("supabase_schema.sql defines prompt_history table and RLS policies", () => {
  const sql = fs.readFileSync(path.join(ROOT, "supabase_schema.sql"), "utf8");
  assert.match(sql, /create table if not exists public\.prompt_history/i);
  assert.match(sql, /user_id\s+uuid\s+references\s+auth\.users/i);
  assert.match(sql, /raw_prompt\s+text/i);
  assert.match(sql, /enhanced_prompt\s+text/i);
  assert.match(sql, /model_used\s+text/i);
  assert.match(sql, /enable row level security/i);
  assert.match(sql, /for insert[\s\S]*auth\.uid\(\)\s*=\s*user_id/i);
  assert.match(sql, /for select[\s\S]*auth\.uid\(\)\s*=\s*user_id/i);
  assert.match(sql, /for delete[\s\S]*auth\.uid\(\)\s*=\s*user_id/i);
});

test("supabaseClient configures chrome.storage.local adapter and detectSessionInUrl: false", async () => {
  const store = {};
  globalThis.chrome = {
    storage: {
      local: {
        async get(key) {
          return { [key]: store[key] };
        },
        async set(obj) {
          Object.assign(store, obj);
        },
        async remove(key) {
          delete store[key];
        }
      }
    }
  };

  const supaClientMod = require(path.join(ROOT, "src/shared/supabaseClient.js"));
  let capturedOpts = null;
  const mockSdk = {
    createClient(url, key, opts) {
      capturedOpts = { url, key, opts };
      return { auth: { getSession: async () => ({ data: { session: null }, error: null }) } };
    }
  };

  supaClientMod.createExtensionSupabaseClient("https://demo.supabase.co", "anon-key", mockSdk);
  assert.equal(capturedOpts.url, "https://demo.supabase.co");
  assert.equal(capturedOpts.opts.auth.detectSessionInUrl, false);
  assert.equal(typeof capturedOpts.opts.auth.storage.getItem, "function");

  await capturedOpts.opts.auth.storage.setItem("sb-token", "abc123");
  assert.equal(await capturedOpts.opts.auth.storage.getItem("sb-token"), "abc123");
  await capturedOpts.opts.auth.storage.removeItem("sb-token");
  assert.equal(await capturedOpts.opts.auth.storage.getItem("sb-token"), null);
  delete globalThis.chrome;
});

test("extractInteractionText handles Interactions steps, outputs, and output_text", () => {
  assert.equal(
    PromptOSCore.extractInteractionText({
      steps: [
        { type: "thought", summary: [{ type: "text", text: "thinking" }] },
        { type: "model_output", content: [{ type: "text", text: '{"ok":true}' }] }
      ]
    }),
    '{"ok":true}'
  );

  assert.equal(
    PromptOSCore.extractInteractionText({ output_text: "  hello  " }),
    "hello"
  );

  assert.equal(
    PromptOSCore.extractInteractionText({ outputs: [{ text: "first" }, { text: "final" }] }),
    "final"
  );
});

test("parseOptimizationPayload strips fences and builds formatted prompt", () => {
  const raw = [
    "```json",
    JSON.stringify({
      task_category: "coding",
      role_and_objective: "Senior SQL Engineer",
      context_and_constraints: "Optimize Postgres query",
      step_by_step_output_format: "1. Explain\n2. Rewrite",
      optimized_prompt: "",
      routing_recommendation: {
        recommended_platform: "claude",
        recommended_model: "Claude 3.5 Sonnet",
        reason: "Best for code and SQL refactoring.",
        confidence: "high"
      },
      improvements: ["Added role", "Structured steps"]
    }),
    "```"
  ].join("\n");

  const parsed = PromptOSCore.parseOptimizationPayload(raw, "fix slow sql");
  assert.equal(parsed.task_category, "coding");
  assert.equal(parsed.routing_recommendation.recommended_platform, "claude");
  assert.match(parsed.optimized_prompt, /\[Role & Objective\]/);
  assert.match(parsed.optimized_prompt, /\[Context & Constraints\]/);
  assert.match(parsed.optimized_prompt, /\[Step-by-Step Output Format\]/);
});

test("runLocalHeuristicOptimize routes coding and live research accurately", () => {
  const coding = PromptOSCore.runLocalHeuristicOptimize("debug react useEffect infinite loop");
  assert.equal(coding.task_category, "coding");
  assert.equal(coding.routing_recommendation.recommended_platform, "claude");
  assert.match(coding.optimized_prompt, /\[Role & Objective\]/);

  const search = PromptOSCore.runLocalHeuristicOptimize("latest AI benchmarks in 2026");
  assert.equal(search.task_category, "live_search");
  assert.equal(search.routing_recommendation.recommended_platform, "perplexity");
});

test("EditorAdapter.detectPlatform identifies target hosts", () => {
  assert.equal(EditorAdapter.detectPlatform("chatgpt.com"), "chatgpt");
  assert.equal(EditorAdapter.detectPlatform("chat.openai.com"), "chatgpt");
  assert.equal(EditorAdapter.detectPlatform("claude.ai"), "claude");
  assert.equal(EditorAdapter.detectPlatform("gemini.google.com"), "gemini");
  assert.equal(EditorAdapter.detectPlatform("localhost"), "generic");
});

test("EditorAdapter.querySelectorAllDeep traverses Shadow DOM roots", () => {
  const target = { id: "inner-editor" };
  const shadowHost = {
    shadowRoot: {
      querySelectorAll: (sel) => (sel === "textarea" ? [target] : []),
      documentElement: { querySelectorAll: () => [] }
    }
  };
  const mockDoc = {
    querySelectorAll: () => [],
    documentElement: {
      querySelectorAll: () => [shadowHost]
    }
  };

  const found = EditorAdapter.querySelectorAllDeep(mockDoc, "textarea");
  assert.deepEqual(found, [target]);
});

test("EditorAdapter.replaceEditorText updates React-tracked textarea and fires events", () => {
  const events = [];
  let tracked = "old draft";
  const mockTextarea = {
    tagName: "TEXTAREA",
    value: "old draft",
    _valueTracker: {
      setValue(v) {
        tracked = v;
      }
    },
    focus() {},
    setSelectionRange() {},
    dispatchEvent(evt) {
      events.push(evt.type);
    }
  };

  const mockDoc = {
    execCommand() {
      return false;
    }
  };

  const mockWin = {
    HTMLTextAreaElement: {
      prototype: Object.getOwnPropertyDescriptor(
        {
          get value() {
            return this._v;
          },
          set value(v) {
            this._v = v;
          }
        },
        "value"
      )
    },
    InputEvent: class {
      constructor(type) {
        this.type = type;
      }
    },
    Event: class {
      constructor(type) {
        this.type = type;
      }
    }
  };

  // Use simple property on mockTextarea for prototype setter test
  Object.defineProperty(mockWin.HTMLTextAreaElement.prototype, "value", {
    configurable: true,
    set(v) {
      this.value = v;
    }
  });

  // Reset value property so setter doesn't recurse on itself
  let backing = "old draft";
  Object.defineProperty(mockTextarea, "value", {
    configurable: true,
    get() {
      return backing;
    },
    set(v) {
      backing = v;
    }
  });
  Object.defineProperty(mockWin.HTMLTextAreaElement.prototype, "value", {
    configurable: true,
    set(v) {
      backing = v;
    }
  });

  const res = EditorAdapter.replaceEditorText(mockTextarea, "optimized prompt", mockDoc, mockWin);
  assert.equal(res.ok, true);
  assert.equal(mockTextarea.value, "optimized prompt");
  assert.equal(tracked, "old draft");
  assert.deepEqual(events, ["input", "change"]);
});
