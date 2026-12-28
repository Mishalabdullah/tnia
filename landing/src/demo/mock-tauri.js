/*
 * Browser-only mock of Wing's Tauri desktop bridge.
 *
 * It is loaded inside the landing page's sandboxed demo iframe before the
 * real Wing frontend bundle. Every command is answered from memory or from
 * the static sample data in sample-workspace.js. There are no OS calls, no
 * credentials, no CLI launches, and no network requests in this file.
 */
(function () {
  "use strict";

  const sample = window.__WING_SAMPLE__;
  if (!sample) throw new Error("Wing sample data did not load.");

  const callbacks = new Map();
  let nextCallbackId = 0;
  let nextEventId = 0;
  let revision = 0;
  let nextAttachmentId = 0;
  let nextMemoryId = sample.sampleMemories.reduce(function (max, item) {
    return Math.max(max, item.id);
  }, 0) + 1;

  const query = new URLSearchParams(window.location.search);
  const requestedTheme = query.get("theme");
  let workspace = sample.createWorkspace({
    theme: requestedTheme === "light" || requestedTheme === "dark" ? requestedTheme : "system",
    narrow: window.innerWidth < 620,
  });
  let memories = sample.sampleMemories.map(function (item) {
    return { id: item.id, key: item.key, text: item.text, kind: item.kind };
  });
  const attachments = new Map();
  const activeTurns = new Map();

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  // Wing keeps small appearance/desktop preferences in web storage. Keep those
  // in memory so the sample never reads or writes the landing site's storage.
  function createMemoryStorage() {
    const data = new Map();
    return {
      get length() { return data.size; },
      clear: function () { data.clear(); },
      getItem: function (key) { return data.has(String(key)) ? data.get(String(key)) : null; },
      key: function (index) { return Array.from(data.keys())[index] ?? null; },
      removeItem: function (key) { data.delete(String(key)); },
      setItem: function (key, value) { data.set(String(key), String(value)); },
    };
  }
  const localShim = createMemoryStorage();
  const sessionShim = createMemoryStorage();
  try {
    Object.defineProperty(window, "localStorage", { configurable: true, get: function () { return localShim; } });
    Object.defineProperty(window, "sessionStorage", { configurable: true, get: function () { return sessionShim; } });
  } catch (error) {
    // The sandboxed frame has its own origin; storage still never leaves it.
  }

  function sleep(ms) {
    return new Promise(function (resolve) {
      window.setTimeout(resolve, ms);
    });
  }

  function transformCallback(callback, once) {
    const id = ++nextCallbackId;
    callbacks.set(id, { callback: callback, once: Boolean(once) });
    return id;
  }

  function unregisterCallback(id) {
    callbacks.delete(Number(id));
  }

  function callbackFor(id) {
    const entry = callbacks.get(Number(id));
    return entry ? entry.callback : undefined;
  }

  function currentMessage(prompt) {
    const text = String(prompt || "");
    const marker = "\n\nCurrent user message:\n";
    const index = text.lastIndexOf(marker);
    return (index >= 0 ? text.slice(index + marker.length) : text).trim();
  }

  function chunksOf(text) {
    const tokens = String(text).match(/\S+\s*/gu) || [];
    const chunks = [];
    for (let index = 0; index < tokens.length; index += 5) {
      chunks.push(tokens.slice(index, index + 5).join(""));
    }
    return chunks;
  }

  function channelIdOf(value) {
    if (typeof value === "string") {
      const match = value.match(/(\d+)\s*$/);
      return match ? Number(match[1]) : undefined;
    }
    if (value && typeof value === "object" && value.id !== undefined) return Number(value.id);
    return undefined;
  }

  async function runTurn(request, channel) {
    const callback = callbackFor(channelIdOf(channel));
    const chatId = String(request && request.id ? request.id : "");
    const turn = { cancelled: false };
    if (chatId) activeTurns.set(chatId, turn);

    const prompt = currentMessage(request && request.prompt);
    const reply = sample.replyFor(prompt, {
      provider: request && request.provider,
      model: request && request.model,
    });
    const sessionId = "sample-" + String((request && request.provider) || "codex") + "-" + (chatId.slice(0, 8) || "chat");
    const chunks = chunksOf(reply);
    let index = 0;
    let streamed = "";

    try {
      if (callback) callback({ index: index++, message: { kind: "session", id: sessionId } });
      for (const chunk of chunks) {
        if (turn.cancelled) break;
        await sleep(16);
        if (turn.cancelled) break;
        streamed += chunk;
        if (callback) callback({ index: index++, message: { kind: "text", text: chunk } });
      }
      if (callback) callback({ index: index, end: true });
      return {
        sessionId: sessionId,
        text: streamed,
        notice: turn.cancelled ? "Response stopped." : null,
        memoryChanged: false,
      };
    } finally {
      if (chatId && activeTurns.get(chatId) === turn) activeTurns.delete(chatId);
    }
  }

  function storeAttachment(buffer) {
    if (!(buffer instanceof ArrayBuffer)) {
      throw new Error("This sample only stores local browser attachments.");
    }
    const view = new DataView(buffer);
    const manifestLength = view.getUint32(0, true);
    const manifest = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, manifestLength)));
    const payload = buffer.slice(4 + manifestLength);
    const format = String(manifest.format || "");
    const isImage = format === "png" || format === "jpeg";
    const id = (++nextAttachmentId).toString(16).padStart(32, "0");
    const ref = {
      id: id,
      name: String(manifest.name || "attachment"),
      kind: isImage ? "image" : "document",
      mediaType: format === "md" ? "text/markdown" : format === "txt" ? "text/plain" : (isImage ? "image/" + format : "application/octet-stream"),
      byteLength: payload.byteLength,
      textChars: Array.from(String(manifest.text || "")).length,
      warnings: Array.isArray(manifest.warnings) ? manifest.warnings.map(String) : [],
    };
    attachments.set(id, payload);
    return ref;
  }

  async function invoke(command, args) {
    if (command === "load_workspace") {
      return { revision: revision, workspace: clone(workspace) };
    }
    if (command === "save_workspace") {
      const nextRevision = typeof args.revision === "number" ? args.revision + 1 : revision + 1;
      revision = nextRevision;
      workspace = clone(args.workspace);
      return revision;
    }
    if (command === "desktop_snapshot") return null;
    if (command === "plugin:event|listen") return ++nextEventId;
    if (command === "plugin:event|unlisten") return null;
    if (command === "connect_provider") {
      const models = sample.modelsFor(args.provider);
      if (!models.length) throw new Error("Unknown sample provider.");
      return models;
    }
    if (command === "run_turn") {
      return runTurn(args.request, args.events);
    }
    if (command === "stop_turn") {
      const turn = activeTurns.get(args.id);
      if (turn) turn.cancelled = true;
      return null;
    }
    if (command === "list_memories") return clone(memories);
    if (command === "add_memory") {
      memories.push({
        id: nextMemoryId++,
        key: String(args.key),
        text: String(args.text),
        kind: args.kind === "core" ? "core" : "memory",
      });
      return clone(memories);
    }
    if (command === "update_memory") {
      const index = memories.findIndex(function (item) { return item.id === args.id; });
      if (index >= 0) {
        memories[index] = {
          id: args.id,
          key: String(args.key),
          text: String(args.text),
          kind: args.kind === "core" ? "core" : "memory",
        };
      }
      return clone(memories);
    }
    if (command === "delete_memory") {
      memories = memories.filter(function (item) { return item.id !== args.id; });
      return clone(memories);
    }
    if (command === "export_memories") {
      throw new Error("Memory export is unavailable in this browser sample.");
    }
    if (command === "store_attachment") {
      return storeAttachment(args);
    }
    if (command === "read_image_attachment") {
      const payload = attachments.get(args.id);
      if (!payload) throw new Error("This sample attachment is no longer available.");
      return payload.slice(0);
    }
    if (command === "discard_html_preview" || command === "discard_document_draft") return null;
    if (
      command === "create_document" || command === "open_document" || command === "stage_document_draft" ||
      command === "save_document" || command === "copy_pdf_document" || command === "read_pdf_original" ||
      command === "create_html_preview" || command === "export_word_document" || command === "list_documents"
    ) {
      throw new Error("Document editing is not part of this browser sample.");
    }
    throw new Error('This browser sample does not implement the "' + command + '" command.');
  }

  window.addEventListener("keydown", function (event) {
    if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
    if (document.querySelector("dialog[open]") || document.querySelector(".model-menu")) return;
    try {
      window.parent.postMessage({ type: "wing-demo-escape" }, "*");
    } catch (error) {
      // Standalone demo page: nothing to notify.
    }
  });

  window.isTauri = true;
  window.__TAURI_INTERNALS__ = {
    invoke: invoke,
    transformCallback: transformCallback,
    unregisterCallback: unregisterCallback,
    convertFileSrc: function (path) { return path; },
  };
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = {
    unregisterListener: function () {},
    emit: function () {},
  };
})();
