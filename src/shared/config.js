(function (root) {
  "use strict";

  const DEFAULT_API_URL = "https://promptos-api.onrender.com";

  const CONFIG = {
    DEFAULT_API_URL,
    SUPABASE_URL: "https://valxkydqzjiezexpppae.supabase.co",
    SUPABASE_ANON_KEY: "sb_publishable_pupi331v5tGJgk0IJNCHHg_0Nj4Zpql",
    FASTAPI_GATEWAY_URL: `${DEFAULT_API_URL}/optimize`,
    FASTAPI_HEALTH_URL: `${DEFAULT_API_URL}/health`
  };

  root.PromptOSConfig = CONFIG;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = CONFIG;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
