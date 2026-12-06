/* global chrome, PromptOSCore, PromptOSSupabase */
(function () {
  "use strict";

  const defaultModeEl = document.getElementById("default-mode");
  const preferredModelEl = document.getElementById("preferred-model");
  const autoShowEl = document.getElementById("auto-show-toolbar");
  const allowDemoEl = document.getElementById("allow-demo-fallback");
  const accountEmailEl = document.getElementById("account-email");
  const accountSubEl = document.getElementById("account-sub");
  const signoutBtn = document.getElementById("signout-btn");
  const saveBtn = document.getElementById("save-btn");
  const saveStatusEl = document.getElementById("save-status");

  function populateModes() {
    for (const key of Object.keys(PromptOSCore.OPTIMIZE_MODES)) {
      const mode = PromptOSCore.OPTIMIZE_MODES[key];
      const opt = document.createElement("option");
      opt.value = mode.id;
      opt.textContent = `${mode.label} — ${mode.hint}`;
      defaultModeEl.appendChild(opt);
    }
  }

  async function loadAccountStatus() {
    try {
      const state = await PromptOSSupabase.getCurrentSession();
      if (state.user) {
        accountEmailEl.textContent = state.user.email || "Signed in";
        accountSubEl.textContent = "Signed in · Prompt history syncing enabled";
        signoutBtn.classList.remove("hidden");
      } else {
        accountEmailEl.textContent = "Not signed in";
        accountSubEl.textContent = "Open the PromptOS popup to sign in or create an account";
        signoutBtn.classList.add("hidden");
      }
    } catch {
      accountEmailEl.textContent = "Not signed in";
      signoutBtn.classList.add("hidden");
    }
  }

  function loadSettings() {
    chrome.runtime.sendMessage({ type: "PROMPTOS_GET_SETTINGS" }, (resp) => {
      if (!resp || !resp.ok) return;
      const s = resp.settings;
      defaultModeEl.value = s.defaultMode || "auto";
      preferredModelEl.value = s.preferredTargetModel || "best";
      autoShowEl.checked = s.autoShowToolbar !== false;
      allowDemoEl.checked = s.allowDemoFallback !== false;
    });
  }

  signoutBtn.addEventListener("click", async () => {
    signoutBtn.disabled = true;
    signoutBtn.textContent = "Signing Out…";
    try {
      await PromptOSSupabase.signOut();
      await loadAccountStatus();
    } finally {
      signoutBtn.disabled = false;
      signoutBtn.textContent = "Sign Out";
    }
  });

  saveBtn.addEventListener("click", () => {
    const nextSettings = {
      defaultMode: defaultModeEl.value,
      preferredTargetModel: preferredModelEl.value,
      autoShowToolbar: autoShowEl.checked,
      allowDemoFallback: allowDemoEl.checked,
      userCustomized: true
    };

    chrome.runtime.sendMessage(
      { type: "PROMPTOS_SAVE_SETTINGS", settings: nextSettings },
      (resp) => {
        if (resp && resp.ok) {
          saveStatusEl.classList.remove("hidden");
          setTimeout(() => saveStatusEl.classList.add("hidden"), 2000);
        }
      }
    );
  });

  populateModes();
  loadSettings();
  loadAccountStatus();
})();
