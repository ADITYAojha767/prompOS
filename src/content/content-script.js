/* global chrome, PromptOSCore, PromptOSEditorAdapter */
(function () {
  "use strict";

  if (window.__promptosInjected) return;
  window.__promptosInjected = true;

  const HOST_ID = "promptos-shadow-host";
  const SVG_NS = "http://www.w3.org/2000/svg";
  const TOOLBAR_OFFSET_Y = 8;

  const state = {
    platform: PromptOSEditorAdapter.detectPlatform(window.location.hostname),
    activeEditor: null,
    mode: "auto",
    menuOpen: false,
    isOptimizing: false,
    isDarkHost: false,
    lastOriginalPrompt: null,
    lastEditorRef: null,
    lastResult: null,
    lastLatencyMs: null,
    lastEngine: null,
    errorMsg: null,
    errorCode: null,
    showCard: false,
    autoShowToolbar: true
  };

  let hostEl = null;
  let shadowRoot = null;
  let refs = {};
  let mutationTimer = null;
  let positionRaf = null;
  let resizeObserver = null;

  function detectHostDarkTheme() {
    try {
      const root = document.documentElement;
      const body = document.body;
      const rootClass = `${root?.className || ""} ${body?.className || ""}`.toLowerCase();
      const dataTheme = (root?.getAttribute("data-theme") || body?.getAttribute("data-theme") || "").toLowerCase();
      if (dataTheme === "dark" || rootClass.includes("dark-theme")) return true;
      if (dataTheme === "light" || rootClass.includes("light-theme")) return false;

      const bg = window.getComputedStyle(body || root).backgroundColor;
      const match = bg && bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
      if (match) {
        const r = Number(match[1]);
        const g = Number(match[2]);
        const b = Number(match[3]);
        const a = match[4] !== undefined ? Number(match[4]) : 1;
        if (a > 0.1) {
          const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
          return luminance < 0.45;
        }
      }
      return Boolean(window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches && rootClass.includes("dark"));
    } catch {
      return false;
    }
  }

  function loadInitialSettings() {
    if (typeof chrome === "undefined" || !chrome.runtime || !chrome.runtime.sendMessage) return;
    chrome.runtime.sendMessage({ type: "PROMPTOS_GET_SETTINGS" }, (resp) => {
      if (chrome.runtime.lastError || !resp || !resp.ok) return;
      state.mode = resp.settings.defaultMode || "auto";
      state.autoShowToolbar = resp.settings.autoShowToolbar !== false;
      render();
    });
  }

  function createSvgIcon(paths, size = 13) {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", String(size));
    svg.setAttribute("height", String(size));
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.style.flexShrink = "0";
    for (const d of paths) {
      const p = document.createElementNS(SVG_NS, "path");
      p.setAttribute("d", d);
      svg.appendChild(p);
    }
    return svg;
  }

  function buildStyles() {
    return `
      :host {
        all: initial;
        position: fixed;
        z-index: 2147483640;
        pointer-events: none;
        font-family: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      }
      * {
        box-sizing: border-box;
      }
      .wrap {
        --p-bg: #ffffff;
        --p-bg-subtle: #f4f4f5;
        --p-bg-hover: #e4e4e7;
        --p-border: #e4e4e7;
        --p-border-strong: #d4d4d8;
        --p-text: #09090b;
        --p-text-muted: #71717a;
        --p-accent: #10b981;
        --p-accent-hover: #059669;
        --p-accent-ink: #052e16;
        --p-badge-bg: rgba(16, 185, 129, 0.12);
        --p-badge-text: #047857;
        --p-badge-border: rgba(16, 185, 129, 0.35);
        --p-warn-bg: #fffbeb;
        --p-warn-text: #92400e;
        --p-warn-border: #fde68a;
        --p-err-bg: #fef2f2;
        --p-err-text: #991b1b;
        --p-err-border: #fecaca;
        --p-shadow: 0 6px 20px rgba(9, 9, 11, 0.12);

        position: relative;
        display: flex;
        flex-direction: column;
        align-items: flex-end;
        gap: 6px;
        pointer-events: none;
      }
      .wrap.dark {
        --p-bg: #121215;
        --p-bg-subtle: #18181b;
        --p-bg-hover: #27272a;
        --p-border: #27272a;
        --p-border-strong: #3f3f46;
        --p-text: #fafafa;
        --p-text-muted: #71717a;
        --p-accent: #10b981;
        --p-accent-hover: #059669;
        --p-accent-ink: #052e16;
        --p-badge-bg: rgba(6, 78, 59, 0.3);
        --p-badge-text: #10b981;
        --p-badge-border: #065f46;
        --p-warn-bg: rgba(120, 53, 15, 0.25);
        --p-warn-text: #fbbf24;
        --p-warn-border: rgba(251, 191, 36, 0.35);
        --p-err-bg: #1f1215;
        --p-err-text: #fecaca;
        --p-err-border: rgba(248, 113, 113, 0.35);
        --p-shadow: 0 10px 28px rgba(0, 0, 0, 0.5);
      }
      .wrap.hidden {
        display: none;
      }
      .card {
        pointer-events: auto;
        width: 344px;
        max-width: calc(100vw - 24px);
        background: var(--p-bg);
        color: var(--p-text);
        border: 1px solid var(--p-border);
        border-radius: 10px;
        padding: 11px 12px;
        box-shadow: var(--p-shadow);
        font-size: 12px;
        line-height: 1.45;
      }
      .card.error {
        background: var(--p-err-bg);
        border-color: var(--p-err-border);
      }
      .card-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        margin-bottom: 8px;
      }
      .card-badges {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
      }
      .badge {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        padding: 2px 7px;
        border-radius: 999px;
        font-size: 11px;
        font-weight: 600;
        background: var(--p-badge-bg);
        color: var(--p-badge-text);
        border: 1px solid var(--p-badge-border);
      }
      .badge.demo {
        background: var(--p-warn-bg);
        color: var(--p-warn-text);
        border-color: var(--p-warn-border);
      }
      .close-btn {
        background: transparent;
        border: none;
        color: var(--p-text-muted);
        cursor: pointer;
        font-size: 15px;
        line-height: 1;
        padding: 2px 5px;
        border-radius: 5px;
      }
      .close-btn:hover {
        color: var(--p-text);
        background: var(--p-bg-subtle);
      }
      .route-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 8px 10px;
        border-radius: 8px;
        background: var(--p-bg-subtle);
        border: 1px solid var(--p-border);
        margin-bottom: 8px;
      }
      .route-title {
        font-weight: 600;
        color: var(--p-text);
      }
      .route-reason {
        color: var(--p-text-muted);
        font-size: 11px;
        margin-top: 2px;
      }
      .switch-btn {
        flex-shrink: 0;
        background: var(--p-accent);
        color: var(--p-accent-ink);
        border: none;
        border-radius: 6px;
        padding: 5px 10px;
        font-family: inherit;
        font-size: 11px;
        font-weight: 600;
        cursor: pointer;
        white-space: nowrap;
      }
      .switch-btn:hover {
        background: var(--p-accent-hover);
      }
      .chips {
        display: flex;
        flex-wrap: wrap;
        gap: 5px;
      }
      .chip {
        font-size: 10.5px;
        color: var(--p-text-muted);
        background: var(--p-bg-subtle);
        border: 1px solid var(--p-border);
        padding: 2px 7px;
        border-radius: 5px;
      }
      .error-text {
        color: var(--p-err-text);
        font-weight: 500;
        margin-bottom: 6px;
      }
      .toolbar-row {
        position: relative;
        pointer-events: auto;
        display: inline-flex;
        align-items: center;
        gap: 4px;
        padding: 3px;
        border-radius: 999px;
        background: var(--p-bg);
        border: 1px solid var(--p-border);
        box-shadow: var(--p-shadow);
      }
      .opt-btn {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        border: none;
        border-radius: 999px;
        padding: 5px 11px;
        font-family: inherit;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
        color: var(--p-accent-ink);
        background: var(--p-accent);
        transition: background-color 0.15s ease;
      }
      .opt-btn:hover:not(:disabled) {
        background: var(--p-accent-hover);
      }
      .opt-btn:disabled {
        opacity: 0.7;
        cursor: wait;
      }
      .spinner {
        width: 11px;
        height: 11px;
        border: 2px solid rgba(255, 255, 255, 0.35);
        border-top-color: #ffffff;
        border-radius: 50%;
        animation: spin 0.7s linear infinite;
      }
      @keyframes spin {
        to { transform: rotate(360deg); }
      }
      .mode-trigger {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        background: var(--p-bg-subtle);
        color: var(--p-text);
        border: 1px solid var(--p-border);
        border-radius: 999px;
        padding: 4px 9px;
        font-family: inherit;
        font-size: 11.5px;
        font-weight: 500;
        cursor: pointer;
      }
      .mode-trigger:hover {
        background: var(--p-bg-hover);
      }
      .mode-menu {
        position: absolute;
        bottom: calc(100% + 6px);
        right: 26px;
        min-width: 148px;
        background: var(--p-bg);
        border: 1px solid var(--p-border);
        border-radius: 9px;
        padding: 4px;
        box-shadow: var(--p-shadow);
        display: none;
        flex-direction: column;
        gap: 2px;
        z-index: 10;
      }
      .mode-menu.open {
        display: flex;
      }
      .mode-item {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        width: 100%;
        border: none;
        background: transparent;
        color: var(--p-text);
        font-family: inherit;
        font-size: 12px;
        font-weight: 500;
        text-align: left;
        padding: 6px 9px;
        border-radius: 6px;
        cursor: pointer;
      }
      .mode-item:hover {
        background: var(--p-bg-subtle);
      }
      .mode-item.active {
        background: var(--p-badge-bg);
        color: var(--p-badge-text);
        font-weight: 600;
      }
      .icon-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 4px;
        border: none;
        background: transparent;
        color: var(--p-text-muted);
        cursor: pointer;
        border-radius: 999px;
        padding: 5px 7px;
        font-family: inherit;
        font-size: 11.5px;
        font-weight: 500;
      }
      .icon-btn:hover {
        color: var(--p-text);
        background: var(--p-bg-subtle);
      }
      .undo-btn {
        color: var(--p-badge-text);
      }
    `;
  }

  function ensureShadowHost() {
    if (hostEl && document.documentElement.contains(hostEl)) return;

    hostEl = document.createElement("div");
    hostEl.id = HOST_ID;
    shadowRoot = hostEl.attachShadow({ mode: "open" });

    const style = document.createElement("style");
    style.textContent = buildStyles();

    const wrap = document.createElement("div");
    wrap.className = "wrap hidden";

    const card = document.createElement("div");
    card.className = "card";
    card.style.display = "none";

    const toolbar = document.createElement("div");
    toolbar.className = "toolbar-row";

    const optBtn = document.createElement("button");
    optBtn.type = "button";
    optBtn.className = "opt-btn";
    optBtn.title = "Optimize prompt with PromptOS (Alt+O)";
    optBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      state.menuOpen = false;
      triggerOptimize();
    });

    const modeTrigger = document.createElement("button");
    modeTrigger.type = "button";
    modeTrigger.className = "mode-trigger";
    modeTrigger.title = "Select Optimization Mode";
    modeTrigger.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      state.menuOpen = !state.menuOpen;
      renderModeMenu();
    });

    const modeMenu = document.createElement("div");
    modeMenu.className = "mode-menu";

    const undoBtn = document.createElement("button");
    undoBtn.type = "button";
    undoBtn.className = "icon-btn undo-btn";
    undoBtn.title = "Revert to original draft (or press Ctrl+Z)";
    undoBtn.style.display = "none";
    undoBtn.append(
      createSvgIcon(["M3 7v6h6", "M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"], 12),
      document.createTextNode("Undo")
    );
    undoBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      revertLastOptimization();
    });

    const settingsBtn = document.createElement("button");
    settingsBtn.type = "button";
    settingsBtn.className = "icon-btn";
    settingsBtn.title = "PromptOS Settings";
    settingsBtn.setAttribute("aria-label", "PromptOS Settings");
    settingsBtn.appendChild(
      createSvgIcon([
        "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
        "M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"
      ], 13)
    );
    settingsBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      state.menuOpen = false;
      if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.sendMessage) {
        chrome.runtime.sendMessage({ type: "PROMPTOS_OPEN_OPTIONS" });
      }
    });

    toolbar.append(optBtn, modeTrigger, undoBtn, settingsBtn, modeMenu);
    wrap.append(card, toolbar);
    shadowRoot.append(style, wrap);
    document.documentElement.appendChild(hostEl);

    refs = { wrap, card, toolbar, optBtn, modeTrigger, modeMenu, undoBtn, settingsBtn };
  }

  function renderModeMenu() {
    const { modeTrigger, modeMenu } = refs;
    if (!modeTrigger || !modeMenu) return;

    while (modeTrigger.firstChild) modeTrigger.removeChild(modeTrigger.firstChild);
    const activeMeta = PromptOSCore.OPTIMIZE_MODES[state.mode] || PromptOSCore.OPTIMIZE_MODES.auto;
    modeTrigger.append(
      document.createTextNode(activeMeta.label),
      createSvgIcon(["M6 9l6 6 6-6"], 11)
    );

    while (modeMenu.firstChild) modeMenu.removeChild(modeMenu.firstChild);
    for (const key of Object.keys(PromptOSCore.OPTIMIZE_MODES)) {
      const m = PromptOSCore.OPTIMIZE_MODES[key];
      const item = document.createElement("button");
      item.type = "button";
      item.className = `mode-item${state.mode === m.id ? " active" : ""}`;
      item.appendChild(document.createTextNode(m.label));
      if (state.mode === m.id) {
        item.appendChild(createSvgIcon(["M20 6L9 17l-5-5"], 12));
      }
      item.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        state.mode = m.id;
        state.menuOpen = false;
        renderModeMenu();
      });
      modeMenu.appendChild(item);
    }

    modeMenu.classList.toggle("open", state.menuOpen);
  }

  function renderCard() {
    const { card } = refs;
    if (!card) return;

    while (card.firstChild) card.removeChild(card.firstChild);

    if (!state.showCard) {
      card.style.display = "none";
      return;
    }

    if (state.errorMsg) {
      card.className = "card error";
      card.style.display = "block";

      const head = document.createElement("div");
      head.className = "card-head";

      const badge = document.createElement("span");
      badge.className = "badge demo";
      badge.textContent = "PromptOS Notice";

      const close = document.createElement("button");
      close.type = "button";
      close.className = "close-btn";
      close.textContent = "×";
      close.addEventListener("click", () => {
        state.errorMsg = null;
        state.showCard = false;
        render();
      });

      head.append(badge, close);

      const msg = document.createElement("div");
      msg.className = "error-text";
      msg.textContent = state.errorMsg;

      card.append(head, msg);

      if (state.errorCode === "MISSING_API_KEY") {
        const openBtn = document.createElement("button");
        openBtn.type = "button";
        openBtn.className = "switch-btn";
        openBtn.textContent = "Open PromptOS Settings";
        openBtn.addEventListener("click", () => {
          chrome.runtime.sendMessage({ type: "PROMPTOS_OPEN_OPTIONS" });
        });
        card.appendChild(openBtn);
      }
      return;
    }

    if (!state.lastResult) {
      card.style.display = "none";
      return;
    }

    card.className = "card";
    card.style.display = "block";

    const head = document.createElement("div");
    head.className = "card-head";

    const badges = document.createElement("div");
    badges.className = "card-badges";

    const latBadge = document.createElement("span");
    latBadge.className = "badge";
    latBadge.textContent = `${state.lastLatencyMs} ms`;
    badges.appendChild(latBadge);

    const engineLabels = {
      "fastapi-gemini": "FastAPI · Gemini",
      "fastapi-cached": "FastAPI · Cached",
      "fastapi-ollama": "FastAPI · Ollama",
      "fastapi-fallback": "FastAPI · Fallback",
      "fastapi-offline-fallback": "Gateway Offline · Fallback",
      "timeout-fallback": "Timeout · Fallback",
      "local-demo": "Local Demo"
    };
    const isFallback = ["local-demo", "fastapi-fallback", "fastapi-offline-fallback", "timeout-fallback"].includes(state.lastEngine);
    const engBadge = document.createElement("span");
    engBadge.className = isFallback ? "badge demo" : "badge";
    engBadge.textContent = engineLabels[state.lastEngine] || "Gemini Flash";
    badges.appendChild(engBadge);

    const close = document.createElement("button");
    close.type = "button";
    close.className = "close-btn";
    close.textContent = "×";
    close.addEventListener("click", () => {
      state.showCard = false;
      render();
    });

    head.append(badges, close);

    const rec = state.lastResult.routing_recommendation;
    const platformMeta = PromptOSCore.PLATFORM_INFO[rec.recommended_platform] || PromptOSCore.PLATFORM_INFO.gemini;

    const routeRow = document.createElement("div");
    routeRow.className = "route-row";

    const routeText = document.createElement("div");
    const routeTitle = document.createElement("div");
    routeTitle.className = "route-title";
    routeTitle.textContent = `Best fit: ${rec.recommended_model}`;
    const routeReason = document.createElement("div");
    routeReason.className = "route-reason";
    routeReason.textContent = rec.reason;
    routeText.append(routeTitle, routeReason);
    routeRow.appendChild(routeText);

    if (rec.recommended_platform !== state.platform) {
      const switchBtn = document.createElement("button");
      switchBtn.type = "button";
      switchBtn.className = "switch-btn";
      switchBtn.textContent = `Open ${platformMeta.name}`;
      switchBtn.title = "Copy optimized prompt and open recommended platform";
      switchBtn.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(state.lastResult.optimized_prompt);
        } catch {
          // Clipboard permission may be restricted; still open target URL
        }
        window.open(platformMeta.url, "_blank", "noopener,noreferrer");
      });
      routeRow.appendChild(switchBtn);
    }

    const chips = document.createElement("div");
    chips.className = "chips";
    for (const item of state.lastResult.improvements || []) {
      const chip = document.createElement("span");
      chip.className = "chip";
      chip.textContent = item;
      chips.appendChild(chip);
    }

    card.append(head, routeRow, chips);
  }

  function render() {
    ensureShadowHost();
    state.isDarkHost = detectHostDarkTheme();

    const { wrap, optBtn, undoBtn } = refs;
    wrap.classList.toggle("dark", state.isDarkHost);

    if (!state.activeEditor || !state.autoShowToolbar) {
      wrap.classList.add("hidden");
      return;
    }

    wrap.classList.remove("hidden");
    renderModeMenu();

    while (optBtn.firstChild) optBtn.removeChild(optBtn.firstChild);
    if (state.isOptimizing) {
      optBtn.disabled = true;
      const spinner = document.createElement("span");
      spinner.className = "spinner";
      const label = document.createElement("span");
      label.textContent = "Optimizing…";
      optBtn.append(spinner, label);
    } else {
      optBtn.disabled = false;
      optBtn.append(
        createSvgIcon([
          "M12 2L19 12L12 22L5 12L12 2Z"
        ], 12),
        document.createTextNode("Optimize")
      );
    }

    undoBtn.style.display = state.lastOriginalPrompt !== null ? "inline-flex" : "none";
    renderCard();
    schedulePositionUpdate();
  }

  function updatePosition() {
    positionRaf = null;
    if (!hostEl || !state.activeEditor || !document.contains(state.activeEditor)) {
      return;
    }

    const anchor = PromptOSEditorAdapter.findComposerContainer(state.activeEditor) || state.activeEditor;
    const rect = anchor.getBoundingClientRect();
    if (!rect || (rect.width === 0 && rect.height === 0)) {
      refs.wrap.classList.add("hidden");
      return;
    }

    const hostRect = hostEl.getBoundingClientRect();
    const width = hostRect.width || 220;
    const height = hostRect.height || 36;

    const rightEdge = Math.min(window.innerWidth - 12, Math.max(width + 12, rect.right));
    let left = rightEdge - width;
    left = Math.max(12, Math.min(left, window.innerWidth - width - 12));

    let top = rect.top - height - TOOLBAR_OFFSET_Y;
    if (top < 8) {
      top = Math.min(window.innerHeight - height - 8, rect.bottom + TOOLBAR_OFFSET_Y);
    }

    hostEl.style.left = `${Math.round(left)}px`;
    hostEl.style.top = `${Math.round(top)}px`;
  }

  function schedulePositionUpdate() {
    if (positionRaf !== null) return;
    positionRaf = window.requestAnimationFrame(updatePosition);
  }

  function scanForEditor() {
    const editor = PromptOSEditorAdapter.findActiveEditor(document, state.platform);
    if (editor !== state.activeEditor) {
      state.activeEditor = editor;
      if (resizeObserver) {
        resizeObserver.disconnect();
      }
      if (editor && typeof ResizeObserver === "function") {
        const container = PromptOSEditorAdapter.findComposerContainer(editor) || editor;
        resizeObserver = new ResizeObserver(() => schedulePositionUpdate());
        resizeObserver.observe(container);
      }
      render();
    } else if (editor) {
      schedulePositionUpdate();
    }
  }

  function revertLastOptimization() {
    const target = state.lastEditorRef && document.contains(state.lastEditorRef)
      ? state.lastEditorRef
      : state.activeEditor;
    if (!target || state.lastOriginalPrompt === null) return;

    PromptOSEditorAdapter.replaceEditorText(target, state.lastOriginalPrompt, document, window);
    state.lastOriginalPrompt = null;
    state.lastResult = null;
    state.showCard = false;
    render();
  }

  function triggerOptimize() {
    if (state.isOptimizing) return;

    const editor = PromptOSEditorAdapter.findActiveEditor(document, state.platform);
    if (!editor) return;
    state.activeEditor = editor;

    const draft = PromptOSEditorAdapter.readEditorText(editor);
    if (!draft.trim()) {
      state.errorMsg = "Enter a draft prompt first so PromptOS can expand it.";
      state.errorCode = "EMPTY_PROMPT";
      state.showCard = true;
      render();
      return;
    }

    state.isOptimizing = true;
    state.errorMsg = null;
    state.errorCode = null;
    render();

    chrome.runtime.sendMessage(
      {
        type: "PROMPTOS_OPTIMIZE",
        prompt: draft,
        mode: state.mode,
        currentPlatform: state.platform
      },
      (response) => {
        state.isOptimizing = false;

        if (chrome.runtime.lastError) {
          state.errorMsg = chrome.runtime.lastError.message || "Extension background service worker unavailable.";
          state.errorCode = "RUNTIME_ERROR";
          state.showCard = true;
          render();
          return;
        }

        if (!response || !response.ok) {
          state.errorMsg = response?.error || "Optimization failed.";
          state.errorCode = response?.code || "OPTIMIZE_FAILED";
          state.showCard = true;
          render();
          return;
        }

        state.lastOriginalPrompt = draft;
        state.lastEditorRef = editor;
        state.lastResult = response.result;
        state.lastLatencyMs = response.latencyMs;
        state.lastEngine = response.engine;
        state.showCard = true;

        PromptOSEditorAdapter.replaceEditorText(
          editor,
          response.result.optimized_prompt,
          document,
          window
        );

        render();
      }
    );
  }

  function setupObservers() {
    const observer = new MutationObserver(() => {
      if (mutationTimer) clearTimeout(mutationTimer);
      mutationTimer = setTimeout(scanForEditor, 160);
    });

    if (document.body) {
      observer.observe(document.body, { childList: true, subtree: true });
    }

    window.addEventListener("scroll", schedulePositionUpdate, true);
    window.addEventListener("resize", schedulePositionUpdate);
    document.addEventListener("focusin", () => {
      setTimeout(scanForEditor, 50);
    });

    document.addEventListener("click", (e) => {
      if (state.menuOpen && e.target !== hostEl) {
        state.menuOpen = false;
        renderModeMenu();
      }
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && state.menuOpen) {
        state.menuOpen = false;
        renderModeMenu();
        return;
      }
      const isAltO = e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === "o";
      const isCtrlShiftO = (e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "o";
      if (isAltO || isCtrlShiftO) {
        e.preventDefault();
        triggerOptimize();
      }
    });

    if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.onChanged) {
      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName !== "local" || !changes.promptos_settings) return;
        const next = changes.promptos_settings.newValue || {};
        state.autoShowToolbar = next.autoShowToolbar !== false;
        state.mode = next.defaultMode || state.mode;
        render();
      });
    }

    if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.onMessage) {
      chrome.runtime.onMessage.addListener((msg) => {
        if (msg && msg.type === "PROMPTOS_TRIGGER_OPTIMIZE") {
          triggerOptimize();
        } else if (msg && msg.type === "PROMPTOS_SETTINGS_UPDATED") {
          state.autoShowToolbar = msg.settings?.autoShowToolbar !== false;
          state.mode = msg.settings?.defaultMode || state.mode;
          render();
        }
      });
    }
  }

  loadInitialSettings();
  setupObservers();
  scanForEditor();
})();
