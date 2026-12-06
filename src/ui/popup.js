/* global chrome, PromptOSConfig, PromptOSCore, PromptOSSupabase */
(function () {
  "use strict";

  const authView = document.getElementById("auth-view");
  const mainView = document.getElementById("main-view");
  const setupBanner = document.getElementById("supabase-setup-banner");
  const authFormWrap = document.getElementById("auth-form-wrap");
  const authHeading = document.getElementById("auth-heading");
  const authModeSignin = document.getElementById("auth-mode-signin");
  const authModeSignup = document.getElementById("auth-mode-signup");
  const authForm = document.getElementById("auth-form");
  const authEmailInput = document.getElementById("auth-email");
  const authPasswordInput = document.getElementById("auth-password");
  const togglePwdBtn = document.getElementById("toggle-pwd-btn");
  const authMessageEl = document.getElementById("auth-message");
  const authSubmitBtn = document.getElementById("auth-submit-btn");

  const enginePill = document.getElementById("engine-pill");
  const enginePillText = document.getElementById("engine-pill-text");
  const userEmailChip = document.getElementById("user-email-chip");
  const signoutBtn = document.getElementById("signout-btn");
  const syncDot = document.getElementById("sync-dot");
  const syncLabel = document.getElementById("sync-label");

  const navTabOptimize = document.getElementById("nav-tab-optimize");
  const navTabHistory = document.getElementById("nav-tab-history");
  const tabLineOptimize = document.getElementById("tab-line-optimize");
  const tabLineHistory = document.getElementById("tab-line-history");
  const historyCountBadge = document.getElementById("history-count-badge");

  const panelOptimizer = document.getElementById("panel-optimizer");
  const panelHistory = document.getElementById("panel-history");

  const draftInput = document.getElementById("draft-input");
  const tokenCounter = document.getElementById("token-counter");
  const strategySelect = document.getElementById("strategy-select");
  const routingSelect = document.getElementById("routing-select");
  const optimizeBtn = document.getElementById("optimize-btn");
  const optimizeBtnLabel = document.getElementById("optimize-btn-label");
  const errorBox = document.getElementById("error-box");
  const routedModelLabel = document.getElementById("routed-model-label");
  const resLatency = document.getElementById("res-latency");
  const openTargetBtn = document.getElementById("open-target-btn");
  const copyBtn = document.getElementById("copy-btn");
  const copyLabel = document.getElementById("copy-label");
  const resOutput = document.getElementById("res-output");
  const changelogList = document.getElementById("changelog-list");

  const historySearch = document.getElementById("history-search");
  const historyModelFilter = document.getElementById("history-model-filter");
  const historyListEl = document.getElementById("history-list");

  const SVG_NS = "http://www.w3.org/2000/svg";

  let authMode = "signin";
  let currentUser = null;
  let supabaseConfigured = false;
  let guestBypass = false;
  let lastOptimizedPrompt = "";
  let allHistoryRows = [];

  function createSvg(paths, size = 14) {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("width", String(size));
    svg.setAttribute("height", String(size));
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.75");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    for (const item of paths) {
      const el = document.createElementNS(SVG_NS, item.tag || "path");
      for (const [k, v] of Object.entries(item)) {
        if (k !== "tag") el.setAttribute(k, String(v));
      }
      svg.appendChild(el);
    }
    return svg;
  }

  function truncateEmail(email) {
    const str = String(email || "");
    const at = str.indexOf("@");
    if (at <= 0) return str || "guest";
    const local = str.slice(0, at);
    return local.length > 8 ? `${local.slice(0, 7)}@...` : `${local}@...`;
  }

  function formatRelativeTime(iso) {
    if (!iso) return "";
    const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
    if (Number.isNaN(diffSec)) return "";
    if (diffSec < 60) return "just now";
    if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
    if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
    return `${Math.floor(diffSec / 86400)}d ago`;
  }

  function setAuthMessage(text, isError) {
    if (!text) {
      authMessageEl.classList.add("hidden");
      authMessageEl.textContent = "";
      return;
    }
    authMessageEl.textContent = text;
    authMessageEl.className = isError ? "inline-alert error" : "inline-alert";
    authMessageEl.classList.remove("hidden");
  }

  function setAuthMode(nextMode) {
    authMode = nextMode;
    authModeSignin.classList.toggle("active", authMode === "signin");
    authModeSignup.classList.toggle("active", authMode === "signup");
    authModeSignin.setAttribute("aria-selected", String(authMode === "signin"));
    authModeSignup.setAttribute("aria-selected", String(authMode === "signup"));
    authHeading.textContent = authMode === "signin" ? "Sign in to PromptOS" : "Create your PromptOS account";
    authSubmitBtn.textContent = authMode === "signin" ? "Sign In" : "Create Account";
    authPasswordInput.autocomplete = authMode === "signin" ? "current-password" : "new-password";
    setAuthMessage("", false);
  }

  function switchMainTab(tab) {
    const isOpt = tab === "optimize";
    panelOptimizer.classList.toggle("hidden", !isOpt);
    panelHistory.classList.toggle("hidden", isOpt);
    navTabOptimize.classList.toggle("active", isOpt);
    navTabHistory.classList.toggle("active", !isOpt);
    tabLineOptimize.classList.toggle("hidden", !isOpt);
    tabLineHistory.classList.toggle("hidden", isOpt);
    if (!isOpt) {
      loadHistory();
    }
  }

  function renderAuthOrMainView() {
    const loggedIn = Boolean(currentUser);
    const showMain = loggedIn || guestBypass;

    authView.classList.toggle("hidden", showMain);
    mainView.classList.toggle("hidden", !showMain);

    setupBanner.classList.toggle("hidden", supabaseConfigured);
    authFormWrap.classList.toggle("hidden", !supabaseConfigured);

    if (loggedIn) {
      userEmailChip.textContent = truncateEmail(currentUser.email);
      userEmailChip.title = currentUser.email || "Signed in";
      syncDot.classList.remove("offline");
      syncLabel.textContent = "Synced with Supabase";
      signoutBtn.textContent = "Sign Out";
    } else {
      userEmailChip.textContent = "Guest";
      userEmailChip.title = "Not signed in — click to sign in";
      syncDot.classList.add("offline");
      syncLabel.textContent = supabaseConfigured ? "Guest mode (unsynced)" : "Local mode";
      signoutBtn.textContent = "Sign In";
    }
  }

  function renderStructuredCodeWell(text) {
    while (resOutput.firstChild) resOutput.removeChild(resOutput.firstChild);
    const lines = String(text || "").split("\n");
    lines.forEach((line, idx) => {
      if (/^\[.+\]$/.test(line.trim())) {
        const span = document.createElement("span");
        span.className = "code-key";
        span.textContent = line;
        resOutput.appendChild(span);
      } else {
        resOutput.appendChild(document.createTextNode(line));
      }
      if (idx < lines.length - 1) {
        resOutput.appendChild(document.createTextNode("\n"));
      }
    });
  }

  function renderChangelog(items) {
    while (changelogList.firstChild) changelogList.removeChild(changelogList.firstChild);
    const list = (items && items.length ? items : [
      "Added structured [Role & Objective] framing",
      "Clarified [Context & Constraints]",
      "Formatted actionable [Step-by-Step Output Format]"
    ]).slice(0, 3);

    for (const item of list) {
      const row = document.createElement("div");
      row.className = "changelog-row";
      const plus = document.createElement("span");
      plus.className = "changelog-plus";
      plus.textContent = "+";
      const txt = document.createElement("span");
      txt.className = "changelog-text";
      txt.textContent = item;
      row.append(plus, txt);
      changelogList.appendChild(row);
    }
  }

  function updateTokenCounter() {
    const chars = draftInput.value.length;
    const tok = chars === 0 ? 0 : Math.ceil(chars / 4);
    tokenCounter.textContent = `${chars.toLocaleString()} chars · ${tok.toLocaleString()} tok`;
  }

  async function initSession() {
    try {
      const state = await PromptOSSupabase.getCurrentSession();
      supabaseConfigured = state.configured;
      currentUser = state.user;
      if (currentUser) {
        guestBypass = false;
        loadHistoryCountOnly();
      }
    } catch (err) {
      supabaseConfigured = true;
      currentUser = null;
      setAuthMessage(err?.message || "Failed to restore session.", true);
    }
    renderAuthOrMainView();
  }

  async function loadHistoryCountOnly() {
    if (!currentUser || !supabaseConfigured) return;
    try {
      const rows = await PromptOSSupabase.fetchPromptHistory(50);
      allHistoryRows = rows;
      historyCountBadge.textContent = String(rows.length);
    } catch {
      // Non-blocking badge update
    }
  }

  function populateModelFilter(rows) {
    const prev = historyModelFilter.value;
    while (historyModelFilter.firstChild) historyModelFilter.removeChild(historyModelFilter.firstChild);

    const allOpt = document.createElement("option");
    allOpt.value = "ALL";
    allOpt.textContent = "All Models";
    historyModelFilter.appendChild(allOpt);

    const seen = new Set();
    for (const r of rows) {
      const m = String(r.model_used || "").trim();
      if (m && !seen.has(m)) {
        seen.add(m);
        const opt = document.createElement("option");
        opt.value = m;
        opt.textContent = m;
        historyModelFilter.appendChild(opt);
      }
    }

    if (prev === "ALL" || seen.has(prev)) {
      historyModelFilter.value = prev;
    }
  }

  function renderFilteredHistory() {
    while (historyListEl.firstChild) historyListEl.removeChild(historyListEl.firstChild);

    if (!supabaseConfigured || !currentUser) {
      const empty = document.createElement("div");
      empty.className = "inline-alert";
      empty.textContent = supabaseConfigured
        ? "Sign in to view and sync your prompt history."
        : "Configure Supabase in Settings to save and search prompt history.";
      historyListEl.appendChild(empty);
      return;
    }

    const q = historySearch.value.trim().toLowerCase();
    const modelFilter = historyModelFilter.value;

    const filtered = allHistoryRows.filter((row) => {
      const matchesModel = modelFilter === "ALL" || String(row.model_used || "").trim() === modelFilter;
      const hay = `${row.raw_prompt || ""} ${row.enhanced_prompt || ""} ${row.model_used || ""}`.toLowerCase();
      return matchesModel && (!q || hay.includes(q));
    });

    if (!filtered.length) {
      const empty = document.createElement("div");
      empty.className = "inline-alert";
      empty.textContent = allHistoryRows.length
        ? "No history entries match your search or model filter."
        : "No saved prompts yet. Run an optimization to save it automatically.";
      historyListEl.appendChild(empty);
      return;
    }

    for (const row of filtered) {
      historyListEl.appendChild(buildHistoryCard(row));
    }
  }

  async function loadHistory() {
    if (!supabaseConfigured || !currentUser) {
      renderFilteredHistory();
      return;
    }

    while (historyListEl.firstChild) historyListEl.removeChild(historyListEl.firstChild);
    const loading = document.createElement("div");
    loading.className = "inline-alert";
    loading.textContent = "Loading synced history…";
    historyListEl.appendChild(loading);

    try {
      allHistoryRows = await PromptOSSupabase.fetchPromptHistory(50);
      historyCountBadge.textContent = String(allHistoryRows.length);
      populateModelFilter(allHistoryRows);
      renderFilteredHistory();
    } catch (err) {
      while (historyListEl.firstChild) historyListEl.removeChild(historyListEl.firstChild);
      const errEl = document.createElement("div");
      errEl.className = "inline-alert error";
      errEl.textContent = `Could not fetch history: ${err?.message || "Unknown error"}`;
      historyListEl.appendChild(errEl);
    }
  }

  function buildHistoryCard(row) {
    const card = document.createElement("article");
    card.className = "history-card";

    const top = document.createElement("div");
    top.className = "history-card-top";

    const leftMeta = document.createElement("div");
    leftMeta.style.cssText = "display:flex;align-items:center;gap:8px;min-width:0;";

    const modelBadge = document.createElement("span");
    const modelText = String(row.model_used || "PROMPTOS").toUpperCase();
    const isPrimary = modelText.includes("GEMINI") || modelText.includes("FASTAPI");
    modelBadge.className = isPrimary ? "status-badge" : "status-badge neutral";
    modelBadge.style.fontSize = "9.5px";
    modelBadge.textContent = modelText.length > 26 ? `${modelText.slice(0, 24)}…` : modelText;
    modelBadge.title = row.model_used || "";

    const timeEl = document.createElement("span");
    timeEl.className = "mono-hint tabular-nums";
    timeEl.textContent = formatRelativeTime(row.created_at);

    leftMeta.append(modelBadge, timeEl);

    const actions = document.createElement("div");
    actions.className = "history-card-actions";

    const copyCardBtn = document.createElement("button");
    copyCardBtn.type = "button";
    copyCardBtn.className = "card-icon-btn";
    copyCardBtn.title = "Copy optimized prompt";
    copyCardBtn.setAttribute("aria-label", "Copy");
    copyCardBtn.appendChild(createSvg([
      { tag: "rect", x: 9, y: 9, width: 13, height: 13, rx: 2, ry: 2 },
      { d: "M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" }
    ], 13));
    copyCardBtn.addEventListener("click", async () => {
      await navigator.clipboard.writeText(row.enhanced_prompt || "").catch(() => {});
      copyCardBtn.style.color = "var(--emerald)";
      setTimeout(() => {
        copyCardBtn.style.color = "";
      }, 1200);
    });

    const loadBtn = document.createElement("button");
    loadBtn.type = "button";
    loadBtn.className = "card-icon-btn load";
    loadBtn.title = "Load into Optimizer";
    loadBtn.setAttribute("aria-label", "Load into Optimizer");
    loadBtn.appendChild(createSvg([
      { d: "M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" },
      { tag: "polyline", points: "15 3 21 3 21 9" },
      { tag: "line", x1: 10, y1: 14, x2: 21, y2: 3 }
    ], 13));
    loadBtn.addEventListener("click", () => {
      draftInput.value = row.raw_prompt || "";
      updateTokenCounter();
      lastOptimizedPrompt = row.enhanced_prompt || "";
      renderStructuredCodeWell(lastOptimizedPrompt);
      routedModelLabel.textContent = `LOADED: ${String(row.model_used || "HISTORY").toUpperCase()}`;
      resLatency.textContent = "saved";
      openTargetBtn.classList.add("hidden");
      switchMainTab("optimize");
    });

    const deleteBtn = document.createElement("button");
    deleteBtn.type = "button";
    deleteBtn.className = "card-icon-btn delete";
    deleteBtn.title = "Delete";
    deleteBtn.setAttribute("aria-label", "Delete");
    deleteBtn.appendChild(createSvg([
      { tag: "polyline", points: "3 6 5 6 21 6" },
      { d: "M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" },
      { d: "M10 11v6" },
      { d: "M14 11v6" }
    ], 13));
    deleteBtn.addEventListener("click", async () => {
      deleteBtn.disabled = true;
      try {
        await PromptOSSupabase.deletePromptHistory(row.id);
        allHistoryRows = allHistoryRows.filter((item) => item.id !== row.id);
        historyCountBadge.textContent = String(allHistoryRows.length);
        renderFilteredHistory();
      } catch (err) {
        deleteBtn.disabled = false;
        errorBox.textContent = `Delete failed: ${err?.message || "Unknown error"}`;
        errorBox.classList.remove("hidden");
      }
    });

    actions.append(copyCardBtn, loadBtn, deleteBtn);
    top.append(leftMeta, actions);

    const preview = document.createElement("p");
    preview.className = "history-preview line-clamp-2";
    preview.textContent = row.enhanced_prompt || "";

    const raw = document.createElement("p");
    raw.className = "history-raw truncate";
    raw.textContent = `Raw: ${row.raw_prompt || ""}`;

    card.append(top, preview, raw);
    return card;
  }

  async function checkBackendStatus(settings) {
    if (settings.gatewayMode === "demo") {
      enginePill.className = "status-badge warn";
      enginePillText.textContent = "DEMO MODE";
      return;
    }
    if (settings.gatewayMode === "direct") {
      enginePill.className = "status-badge";
      enginePillText.textContent = settings.apiKey ? "DIRECT: READY" : "NO KEY";
      return;
    }

    try {
      const healthUrl = (typeof PromptOSConfig !== "undefined" && PromptOSConfig.FASTAPI_HEALTH_URL)
        ? PromptOSConfig.FASTAPI_HEALTH_URL
        : `${new URL(settings.gatewayUrl).origin}/health`;
      const resp = await fetch(healthUrl);
      if (!resp.ok) throw new Error("unhealthy");
      enginePill.className = "status-badge";
      enginePillText.textContent = "API: ONLINE";
    } catch {
      enginePill.className = "status-badge warn";
      enginePillText.textContent = "API: FALLBACK";
    }
  }

  function loadSettings() {
    chrome.runtime.sendMessage({ type: "PROMPTOS_GET_SETTINGS" }, (resp) => {
      if (!resp || !resp.ok) return;
      const s = resp.settings;
      if (PromptOSCore.OPTIMIZE_MODES[s.defaultMode]) {
        strategySelect.value = s.defaultMode;
      }
      if (s.preferredTargetModel && routingSelect.querySelector(`option[value="${s.preferredTargetModel}"]`)) {
        routingSelect.value = s.preferredTargetModel;
      }
      checkBackendStatus(s);
    });
  }

  function runOptimize() {
    const prompt = draftInput.value.trim();
    if (!prompt) {
      errorBox.textContent = "Enter a raw prompt above before running optimization.";
      errorBox.classList.remove("hidden");
      return;
    }

    errorBox.classList.add("hidden");
    optimizeBtn.disabled = true;
    optimizeBtnLabel.textContent = "Optimizing…";

    const chosenRoute = routingSelect.value;
    let effectiveMode = strategySelect.value;
    if (effectiveMode === "auto" && chosenRoute === "claude") effectiveMode = "coding";
    if (effectiveMode === "auto" && chosenRoute === "perplexity") effectiveMode = "research";
    if (effectiveMode === "auto" && chosenRoute === "chatgpt") effectiveMode = "writing";

    chrome.runtime.sendMessage(
      {
        type: "PROMPTOS_OPTIMIZE",
        prompt,
        mode: effectiveMode,
        currentPlatform: "popup"
      },
      (resp) => {
        optimizeBtn.disabled = false;
        optimizeBtnLabel.textContent = "Run Optimization";

        if (chrome.runtime.lastError || !resp || !resp.ok) {
          errorBox.textContent = resp?.error || chrome.runtime.lastError?.message || "Optimization failed.";
          errorBox.classList.remove("hidden");
          return;
        }

        const rec = resp.result.routing_recommendation;
        const targetPlatform = chosenRoute !== "best" ? chosenRoute : rec.recommended_platform;
        const pInfo = PromptOSCore.PLATFORM_INFO[targetPlatform] || PromptOSCore.PLATFORM_INFO.gemini;
        const displayModel = chosenRoute !== "best" ? pInfo.name.toUpperCase() : rec.recommended_model.toUpperCase();

        routedModelLabel.textContent = `ROUTED TO: ${displayModel}`;
        const tag = resp.engine === "fastapi-cached"
          ? " · CACHED"
          : (resp.engine && resp.engine.includes("fallback") ? " · FALLBACK" : "");
        resLatency.textContent = `${resp.latencyMs}ms${tag}`;

        lastOptimizedPrompt = resp.result.optimized_prompt;
        renderStructuredCodeWell(lastOptimizedPrompt);
        renderChangelog(resp.result.improvements);

        openTargetBtn.textContent = `Open ${pInfo.name}`;
        openTargetBtn.classList.remove("hidden");
        openTargetBtn.onclick = async () => {
          await navigator.clipboard.writeText(lastOptimizedPrompt).catch(() => {});
          chrome.tabs.create({ url: pInfo.url });
        };

        if (resp.historySaved) {
          loadHistoryCountOnly();
        }
      }
    );
  }

  authModeSignin.addEventListener("click", () => setAuthMode("signin"));
  authModeSignup.addEventListener("click", () => setAuthMode("signup"));

  togglePwdBtn.addEventListener("click", () => {
    const isPwd = authPasswordInput.type === "password";
    authPasswordInput.type = isPwd ? "text" : "password";
    togglePwdBtn.title = isPwd ? "Hide password" : "Show password";
  });

  authForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = authEmailInput.value.trim();
    const password = authPasswordInput.value;
    if (!email || !password) return;

    authSubmitBtn.disabled = true;
    authSubmitBtn.textContent = authMode === "signin" ? "Signing In…" : "Creating Account…";
    setAuthMessage("", false);

    try {
      if (authMode === "signin") {
        const data = await PromptOSSupabase.signIn(email, password);
        currentUser = data?.user || data?.session?.user || null;
        guestBypass = false;
        renderAuthOrMainView();
        loadHistoryCountOnly();
      } else {
        const data = await PromptOSSupabase.signUp(email, password);
        if (data?.session?.user) {
          currentUser = data.session.user;
          guestBypass = false;
          renderAuthOrMainView();
          loadHistoryCountOnly();
        } else {
          setAuthMessage("Account created. Check your email to confirm, then sign in.", false);
          setAuthMode("signin");
        }
      }
    } catch (err) {
      setAuthMessage(err?.message || "Authentication failed.", true);
    } finally {
      authSubmitBtn.disabled = false;
      authSubmitBtn.textContent = authMode === "signin" ? "Sign In" : "Create Account";
    }
  });

  signoutBtn.addEventListener("click", async () => {
    if (!currentUser) {
      guestBypass = false;
      renderAuthOrMainView();
      return;
    }
    signoutBtn.disabled = true;
    try {
      await PromptOSSupabase.signOut();
      currentUser = null;
      guestBypass = false;
      allHistoryRows = [];
      historyCountBadge.textContent = "0";
      switchMainTab("optimize");
      renderAuthOrMainView();
    } catch (err) {
      errorBox.textContent = `Sign out failed: ${err?.message || "Unknown error"}`;
      errorBox.classList.remove("hidden");
    } finally {
      signoutBtn.disabled = false;
    }
  });

  userEmailChip.addEventListener("click", () => {
    if (!currentUser) {
      guestBypass = false;
      renderAuthOrMainView();
    } else {
      switchMainTab("history");
    }
  });

  document.getElementById("guest-continue-btn").addEventListener("click", () => {
    guestBypass = true;
    renderAuthOrMainView();
  });
  document.getElementById("auth-guest-link").addEventListener("click", () => {
    guestBypass = true;
    renderAuthOrMainView();
  });
  document.getElementById("auth-open-settings-btn").addEventListener("click", () => chrome.runtime.openOptionsPage());
  document.getElementById("auth-settings-btn").addEventListener("click", () => chrome.runtime.openOptionsPage());
  document.getElementById("auth-footer-config").addEventListener("click", () => chrome.runtime.openOptionsPage());
  document.getElementById("open-options-btn").addEventListener("click", () => chrome.runtime.openOptionsPage());

  navTabOptimize.addEventListener("click", () => switchMainTab("optimize"));
  navTabHistory.addEventListener("click", () => switchMainTab("history"));
  historySearch.addEventListener("input", renderFilteredHistory);
  historyModelFilter.addEventListener("change", renderFilteredHistory);

  draftInput.addEventListener("input", updateTokenCounter);
  optimizeBtn.addEventListener("click", runOptimize);

  copyBtn.addEventListener("click", async () => {
    const text = lastOptimizedPrompt || resOutput.innerText.trim();
    if (!text) return;
    await navigator.clipboard.writeText(text).catch(() => {});
    copyLabel.textContent = "Copied";
    setTimeout(() => {
      copyLabel.textContent = "Copy";
    }, 1300);
  });

  updateTokenCounter();
  loadSettings();
  initSession();
})();
