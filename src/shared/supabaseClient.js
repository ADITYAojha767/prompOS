/* global chrome, supabase, PromptOSConfig */
(function (root) {
  "use strict";

  const cfgRef = root.PromptOSConfig || (typeof require === "function" ? require("./config.js") : {});
  const SUPABASE_URL = String(cfgRef.SUPABASE_URL || "").trim();
  const SUPABASE_ANON_KEY = String(cfgRef.SUPABASE_ANON_KEY || "").trim();
  const CONFIG_STORAGE_KEY = "promptos_supabase_config";

  const chromeStorageAdapter = {
    async getItem(key) {
      if (typeof chrome === "undefined" || !chrome.storage || !chrome.storage.local) {
        return null;
      }
      const result = await chrome.storage.local.get(key);
      return result[key] ?? null;
    },
    async setItem(key, value) {
      if (typeof chrome === "undefined" || !chrome.storage || !chrome.storage.local) {
        return;
      }
      await chrome.storage.local.set({ [key]: value });
    },
    async removeItem(key) {
      if (typeof chrome === "undefined" || !chrome.storage || !chrome.storage.local) {
        return;
      }
      await chrome.storage.local.remove(key);
    }
  };

  function isValidConfig(url, anonKey) {
    const cleanUrl = String(url || "").trim();
    const cleanKey = String(anonKey || "").trim();
    return Boolean(
      cleanUrl &&
      cleanKey &&
      cleanUrl !== "YOUR_SUPABASE_URL" &&
      cleanKey !== "YOUR_SUPABASE_ANON_KEY" &&
      /^https:\/\/.+/i.test(cleanUrl)
    );
  }

  async function getSupabaseConfig() {
    const url = SUPABASE_URL;
    const anonKey = SUPABASE_ANON_KEY;
    return {
      url,
      anonKey,
      configured: isValidConfig(url, anonKey)
    };
  }

  async function saveSupabaseConfig({ url, anonKey }) {
    const next = {
      url: String(url || "").trim(),
      anonKey: String(anonKey || "").trim()
    };
    if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) {
      await chrome.storage.local.set({ [CONFIG_STORAGE_KEY]: next });
    }
    cachedClient = null;
    cachedKeySignature = "";
    return getSupabaseConfig();
  }

  let cachedClient = null;
  let cachedKeySignature = "";

  function createExtensionSupabaseClient(url, anonKey, sdkRef) {
    const sdk = sdkRef || root.supabase || (typeof supabase !== "undefined" ? supabase : null);
    if (!sdk || typeof sdk.createClient !== "function") {
      throw new Error("Local Supabase bundle is not loaded.");
    }
    return sdk.createClient(url, anonKey, {
      auth: {
        storage: chromeStorageAdapter,
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false
      }
    });
  }

  async function getSupabaseClient() {
    const cfg = await getSupabaseConfig();
    if (!cfg.configured) {
      return null;
    }
    const sig = `${cfg.url}::${cfg.anonKey}`;
    if (!cachedClient || cachedKeySignature !== sig) {
      cachedClient = createExtensionSupabaseClient(cfg.url, cfg.anonKey);
      cachedKeySignature = sig;
    }
    return cachedClient;
  }

  async function getCurrentSession() {
    const client = await getSupabaseClient();
    if (!client) return { configured: false, session: null, user: null };
    const { data, error } = await client.auth.getSession();
    if (error) {
      throw error;
    }
    return {
      configured: true,
      session: data?.session || null,
      user: data?.session?.user || null
    };
  }

  async function signIn(email, password) {
    const client = await getSupabaseClient();
    if (!client) {
      throw new Error("Supabase URL and Anon Key are not configured.");
    }
    const { data, error } = await client.auth.signInWithPassword({ email, password });
    if (error) throw error;
    return data;
  }

  async function signUp(email, password) {
    const client = await getSupabaseClient();
    if (!client) {
      throw new Error("Supabase URL and Anon Key are not configured.");
    }
    const { data, error } = await client.auth.signUp({ email, password });
    if (error) throw error;
    return data;
  }

  async function signOut() {
    const client = await getSupabaseClient();
    if (!client) return;
    const { error } = await client.auth.signOut();
    if (error) throw error;
  }

  async function savePromptHistory({ raw_prompt, enhanced_prompt, model_used }) {
    const client = await getSupabaseClient();
    if (!client) return { saved: false, reason: "not_configured" };
    const { data: sessionData, error: sessionErr } = await client.auth.getSession();
    if (sessionErr) throw sessionErr;
    const user = sessionData?.session?.user;
    if (!user) return { saved: false, reason: "unauthenticated" };

    const { data, error } = await client
      .from("prompt_history")
      .insert({
        user_id: user.id,
        raw_prompt: String(raw_prompt || ""),
        enhanced_prompt: String(enhanced_prompt || ""),
        model_used: String(model_used || "")
      })
      .select()
      .single();

    if (error) throw error;
    return { saved: true, row: data };
  }

  async function fetchPromptHistory(limit = 30) {
    const client = await getSupabaseClient();
    if (!client) return [];
    const { data: sessionData } = await client.auth.getSession();
    if (!sessionData?.session?.user) return [];

    const { data, error } = await client
      .from("prompt_history")
      .select("id, user_id, raw_prompt, enhanced_prompt, model_used, created_at")
      .order("created_at", { ascending: false })
      .limit(limit);

    if (error) throw error;
    return data || [];
  }

  async function deletePromptHistory(id) {
    const client = await getSupabaseClient();
    if (!client) throw new Error("Supabase is not configured.");
    const { error } = await client
      .from("prompt_history")
      .delete()
      .eq("id", id);
    if (error) throw error;
    return { deleted: true, id };
  }

  const api = {
    SUPABASE_URL,
    SUPABASE_ANON_KEY,
    CONFIG_STORAGE_KEY,
    chromeStorageAdapter,
    isValidConfig,
    getSupabaseConfig,
    saveSupabaseConfig,
    createExtensionSupabaseClient,
    getSupabaseClient,
    getCurrentSession,
    signIn,
    signUp,
    signOut,
    savePromptHistory,
    fetchPromptHistory,
    deletePromptHistory
  };

  root.PromptOSSupabase = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
