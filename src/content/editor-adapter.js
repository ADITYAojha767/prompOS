(function (root) {
  "use strict";

  const PLATFORM_SELECTORS = {
    chatgpt: [
      "#prompt-textarea",
      'div.ProseMirror[contenteditable="true"]',
      'div[contenteditable="true"][data-lexical-editor="true"]',
      'textarea[data-id="root"]',
      'textarea[placeholder*="Message" i]',
      "form textarea"
    ],
    claude: [
      'div.ProseMirror[contenteditable="true"]',
      'div[contenteditable="true"][aria-label*="Claude" i]',
      'div[contenteditable="true"][enterkeyhint="enter"]',
      'fieldset div[contenteditable="true"]',
      "fieldset textarea"
    ],
    gemini: [
      'rich-textarea div.ql-editor[contenteditable="true"]',
      'div.ql-editor[contenteditable="true"]',
      'div[contenteditable="true"][role="textbox"]',
      'div[contenteditable="true"][aria-label*="prompt" i]',
      "rich-textarea textarea",
      "textarea"
    ],
    generic: [
      "[data-promptos-editor]",
      "#prompt-textarea",
      'div.ProseMirror[contenteditable="true"]',
      'div[contenteditable="true"][data-lexical-editor="true"]',
      'div.ql-editor[contenteditable="true"]',
      'div[contenteditable="true"][role="textbox"]',
      'div[contenteditable="true"]',
      "textarea:not([readonly]):not([disabled])"
    ]
  };

  function detectPlatform(hostname) {
    const host = String(hostname || "").toLowerCase();
    if (host.includes("chatgpt.com") || host.includes("chat.openai.com")) return "chatgpt";
    if (host.includes("claude.ai")) return "claude";
    if (host.includes("gemini.google.com")) return "gemini";
    return "generic";
  }

  function querySelectorAllDeep(rootNode, selector, visited = new Set()) {
    const results = [];
    if (!rootNode || visited.has(rootNode)) return results;
    visited.add(rootNode);

    if (typeof rootNode.querySelectorAll === "function") {
      try {
        const direct = rootNode.querySelectorAll(selector);
        for (const node of direct) {
          results.push(node);
        }
      } catch {
        // Ignore invalid selector in non-standard roots
      }
    }

    const walkerRoot = rootNode.documentElement || rootNode;
    const elements = typeof walkerRoot.querySelectorAll === "function"
      ? walkerRoot.querySelectorAll("*")
      : [];

    for (const el of elements) {
      if (el && el.shadowRoot && !visited.has(el.shadowRoot)) {
        const nested = querySelectorAllDeep(el.shadowRoot, selector, visited);
        for (const item of nested) {
          results.push(item);
        }
      }
    }

    return results;
  }

  function isElementVisible(el) {
    if (!el) return false;
    if (el.disabled || el.readOnly) return false;
    if (el.getAttribute && el.getAttribute("aria-hidden") === "true") return false;
    if (typeof el.getBoundingClientRect === "function") {
      const rect = el.getBoundingClientRect();
      // In browser layout, hidden elements have 0x0 rect; in headless mocks rect may be undefined
      if (rect && rect.width === 0 && rect.height === 0 && el.offsetParent === null) {
        return false;
      }
    }
    return true;
  }

  function detectEditorEngine(editor) {
    if (!editor) return "unknown";
    const tag = (editor.tagName || "").toUpperCase();
    if (tag === "TEXTAREA" || tag === "INPUT") return "react-textarea";
    if (editor.classList && editor.classList.contains("ProseMirror")) return "prosemirror";
    if (editor.getAttribute && editor.getAttribute("data-lexical-editor") === "true") return "lexical";
    if (editor.classList && editor.classList.contains("ql-editor")) return "quill";
    return "contenteditable";
  }

  function findActiveEditor(doc, platform) {
    if (!doc) return null;
    const selectors = PLATFORM_SELECTORS[platform] || PLATFORM_SELECTORS.generic;
    const candidates = [];

    for (const selector of selectors) {
      const matches = querySelectorAllDeep(doc, selector);
      for (const match of matches) {
        if (match.closest && match.closest("#promptos-shadow-host")) continue;
        if (!isElementVisible(match)) continue;
        if (!candidates.includes(match)) {
          candidates.push(match);
        }
      }
    }

    if (candidates.length === 0) return null;

    // Prefer currently focused editor if it's among candidates
    const active = doc.activeElement;
    if (active && candidates.includes(active)) return active;

    // Otherwise prefer the largest visible editor (usually the main composer)
    candidates.sort((a, b) => {
      const ra = typeof a.getBoundingClientRect === "function" ? a.getBoundingClientRect() : { width: 0, height: 0 };
      const rb = typeof b.getBoundingClientRect === "function" ? b.getBoundingClientRect() : { width: 0, height: 0 };
      return (rb.width * rb.height) - (ra.width * ra.height);
    });

    return candidates[0];
  }

  function readEditorText(editor) {
    if (!editor) return "";
    const tag = (editor.tagName || "").toUpperCase();
    if (tag === "TEXTAREA" || tag === "INPUT") {
      return String(editor.value || "");
    }

    // For contenteditable (ProseMirror / Lexical / Quill), preserve line breaks across block children
    if (typeof editor.innerText === "string") {
      return editor.innerText.replace(/\u200B/g, "").trim();
    }

    if (editor.childNodes && editor.childNodes.length > 0) {
      const lines = [];
      for (const child of editor.childNodes) {
        lines.push((child.textContent || "").replace(/\u200B/g, ""));
      }
      return lines.join("\n").trim();
    }

    return String(editor.textContent || "").replace(/\u200B/g, "").trim();
  }

  function normalizeForCompare(str) {
    return String(str || "")
      .replace(/\r\n/g, "\n")
      .replace(/\u200B/g, "")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  function setNativeValue(el, value, win) {
    const view = win || (el.ownerDocument && el.ownerDocument.defaultView) || (typeof window !== "undefined" ? window : null);
    if (!view) {
      el.value = value;
      return;
    }
    const tag = (el.tagName || "").toUpperCase();
    const proto = tag === "TEXTAREA" ? view.HTMLTextAreaElement?.prototype : view.HTMLInputElement?.prototype;
    const descriptor = proto ? Object.getOwnPropertyDescriptor(proto, "value") : null;
    if (descriptor && typeof descriptor.set === "function") {
      descriptor.set.call(el, value);
    } else {
      el.value = value;
    }
  }

  function dispatchInputEvents(el, newText, win) {
    const view = win || (el.ownerDocument && el.ownerDocument.defaultView) || (typeof window !== "undefined" ? window : globalThis);
    const InputEventCtor = view.InputEvent || view.Event;
    const EventCtor = view.Event;

    try {
      el.dispatchEvent(
        new InputEventCtor("input", {
          bubbles: true,
          cancelable: true,
          inputType: "insertReplacementText",
          data: newText
        })
      );
    } catch {
      el.dispatchEvent(new EventCtor("input", { bubbles: true, cancelable: true }));
    }

    el.dispatchEvent(new EventCtor("change", { bubbles: true }));
  }

  function replaceTextareaAtomically(editor, newText, doc, win) {
    const prevValue = String(editor.value || "");
    if (typeof editor.focus === "function") editor.focus();

    if (typeof editor.setSelectionRange === "function") {
      try {
        editor.setSelectionRange(0, prevValue.length);
      } catch {
        // Ignore if input type does not support selection range
      }
    }

    let execApplied = false;
    if (doc && typeof doc.execCommand === "function") {
      try {
        execApplied = Boolean(doc.execCommand("insertText", false, newText));
      } catch {
        execApplied = false;
      }
    }

    if (!execApplied || editor.value !== newText) {
      setNativeValue(editor, newText, win);
    }

    // Force React's _valueTracker to detect a delta so controlled onChange handlers fire
    if (editor._valueTracker && typeof editor._valueTracker.setValue === "function") {
      editor._valueTracker.setValue(prevValue);
    }

    dispatchInputEvents(editor, newText, win);
    return {
      ok: true,
      method: execApplied && editor.value === newText ? "execCommand+nativeSetter" : "nativePrototypeSetter",
      undoPreserved: execApplied
    };
  }

  function selectAllContentEditable(editor, doc, win) {
    const view = win || (doc && doc.defaultView) || (typeof window !== "undefined" ? window : null);
    if (!doc || !view || typeof view.getSelection !== "function" || typeof doc.createRange !== "function") {
      return false;
    }
    const sel = view.getSelection();
    const range = doc.createRange();
    range.selectNodeContents(editor);
    sel.removeAllRanges();
    sel.addRange(range);
    return true;
  }

  function writeParagraphNodes(editor, newText, doc) {
    const lines = String(newText || "").split("\n");
    while (editor.firstChild) {
      editor.removeChild(editor.firstChild);
    }
    for (const line of lines) {
      const p = doc.createElement("p");
      if (line.length > 0) {
        p.textContent = line;
      } else {
        p.appendChild(doc.createElement("br"));
      }
      editor.appendChild(p);
    }
  }

  function replaceContentEditableAtomically(editor, newText, doc, win) {
    const view = win || (doc && doc.defaultView) || (typeof window !== "undefined" ? window : globalThis);
    if (typeof editor.focus === "function") editor.focus();

    selectAllContentEditable(editor, doc, view);

    // 1. Primary path: execCommand('insertText') preserves native Ctrl+Z undo & triggers ProseMirror/Quill/Lexical beforeinput
    let execApplied = false;
    if (doc && typeof doc.execCommand === "function") {
      try {
        execApplied = Boolean(doc.execCommand("insertText", false, newText));
      } catch {
        execApplied = false;
      }
    }

    if (execApplied && normalizeForCompare(readEditorText(editor)) === normalizeForCompare(newText)) {
      dispatchInputEvents(editor, newText, view);
      return { ok: true, method: "execCommand", undoPreserved: true };
    }

    // 2. Secondary path: synthetic paste event for Lexical / ProseMirror editors that intercept ClipboardEvent
    let pasteApplied = false;
    if (typeof view.ClipboardEvent === "function" && typeof view.DataTransfer === "function") {
      try {
        selectAllContentEditable(editor, doc, view);
        const dt = new view.DataTransfer();
        dt.setData("text/plain", newText);
        const pasteEvt = new view.ClipboardEvent("paste", {
          bubbles: true,
          cancelable: true,
          clipboardData: dt
        });
        editor.dispatchEvent(pasteEvt);
        pasteApplied = normalizeForCompare(readEditorText(editor)) === normalizeForCompare(newText);
      } catch {
        pasteApplied = false;
      }
    }

    if (pasteApplied) {
      dispatchInputEvents(editor, newText, view);
      return { ok: true, method: "clipboardPaste", undoPreserved: true };
    }

    // 3. Safe DOM paragraph replacement + input events fallback
    if (doc && typeof doc.createElement === "function") {
      writeParagraphNodes(editor, newText, doc);
    } else {
      editor.textContent = newText;
    }
    dispatchInputEvents(editor, newText, view);

    return { ok: true, method: "paragraphDomFallback", undoPreserved: false };
  }

  function replaceEditorText(editor, newText, doc, win) {
    if (!editor) {
      return { ok: false, error: "No active prompt editor found." };
    }
    const targetDoc = doc || editor.ownerDocument || (typeof document !== "undefined" ? document : null);
    const tag = (editor.tagName || "").toUpperCase();

    if (tag === "TEXTAREA" || tag === "INPUT") {
      return replaceTextareaAtomically(editor, newText, targetDoc, win);
    }
    return replaceContentEditableAtomically(editor, newText, targetDoc, win);
  }

  function findComposerContainer(editor) {
    if (!editor) return null;
    if (typeof editor.closest === "function") {
      return (
        editor.closest("form") ||
        editor.closest("fieldset") ||
        editor.closest("rich-textarea") ||
        editor.parentElement ||
        editor
      );
    }
    return editor.parentElement || editor;
  }

  const api = {
    PLATFORM_SELECTORS,
    detectPlatform,
    detectEditorEngine,
    querySelectorAllDeep,
    findActiveEditor,
    readEditorText,
    replaceEditorText,
    findComposerContainer
  };

  root.PromptOSEditorAdapter = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
