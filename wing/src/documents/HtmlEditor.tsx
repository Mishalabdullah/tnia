import { createEffect, createMemo, createSignal, onCleanup, Show } from "solid-js";
import { invoke } from "@tauri-apps/api/core";
import { newId } from "../localId";
import type { DocumentSession } from "./store";
import { buildHtmlPreview } from "./htmlPreview";

export default function HtmlEditor(props: { session: DocumentSession; autoPreview: boolean }) {
  const [tab, setTab] = createSignal<"code" | "preview">(props.autoPreview ? "preview" : "code");
  let codeTab!: HTMLButtonElement;
  let previewTab!: HTMLButtonElement;
  const source = () => {
    const content = props.session.draft().content;
    return content.kind === "html" ? content.source : "";
  };
  const preview = createMemo(() => {
    if (tab() !== "preview") return;
    try {
      return { html: buildHtmlPreview(source()) };
    } catch (reason) {
      return { error: reason instanceof Error ? reason.message : String(reason) };
    }
  });
  const [frame, setFrame] = createSignal<{ url: string } | { error: string }>();
  createEffect(() => {
    const html = preview()?.html;
    setFrame(undefined);
    if (!html) return;
    const id = newId();
    let active = true;
    let settled = false;
    const discard = () => { void invoke("discard_html_preview", { id }).catch(() => {}); };
    void invoke<unknown>("create_html_preview", { id, html }).then((url) => {
      settled = true;
      if (!active) { discard(); return; }
      if (typeof url !== "string") throw new Error("The isolated preview returned an invalid URL.");
      setFrame({ url });
    }).catch((reason) => {
      if (active) setFrame({ error: reason instanceof Error ? reason.message : String(reason) });
    });
    onCleanup(() => { active = false; if (settled) discard(); });
  });

  function switchTabs(event: KeyboardEvent) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === "Home" ? "code" : event.key === "End" ? "preview" : tab() === "code" ? "preview" : "code";
    setTab(next);
    (next === "code" ? codeTab : previewTab).focus();
  }

  return (
    <>
      <div class="document-toolbar">
        <div role="tablist" aria-label="HTML view" class="document-tabs" onKeyDown={switchTabs}>
          <button ref={codeTab} id="html-code-tab" role="tab" type="button" aria-controls="html-code-panel"
            aria-selected={tab() === "code"} tabIndex={tab() === "code" ? 0 : -1} onClick={() => setTab("code")}>Code</button>
          <button ref={previewTab} id="html-preview-tab" role="tab" type="button" aria-controls="html-preview-panel"
            aria-selected={tab() === "preview"} tabIndex={tab() === "preview" ? 0 : -1} onClick={() => setTab("preview")}>Preview</button>
        </div>
      </div>
      <div id="html-code-panel" class="document-tab-panel" role="tabpanel" aria-labelledby="html-code-tab" hidden={tab() !== "code"}>
        <textarea aria-label="HTML source" class="document-code" spellcheck={false}
          autocapitalize="off" autocomplete="off" value={source()}
          onInput={(event) => props.session.update({ content: { kind: "html", source: event.currentTarget.value } })} />
      </div>
      <div id="html-preview-panel" class="document-tab-panel" role="tabpanel" aria-labelledby="html-preview-tab" hidden={tab() !== "preview"}>
        <p class="document-preview-note">Styled preview · Local CSS and HTML controls work. JavaScript, navigation, forms, and external resources are disabled.</p>
        <Show when={preview()?.error}>{(error) => <p class="document-error" role="alert">{error()}</p>}</Show>
        <Show when={frame() && "error" in (frame() ?? {})}>
          <p class="document-error" role="alert">{(() => { const current = frame(); return current && "error" in current ? current.error : ""; })()}</p>
        </Show>
        <Show when={(() => { const current = frame(); return current && "url" in current ? current.url : undefined; })()}>
          {(url) => <iframe title="HTML preview" sandbox="" referrerpolicy="no-referrer" src={url()} />}
        </Show>
      </div>
    </>
  );
}
