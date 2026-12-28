import { invoke } from "@tauri-apps/api/core";
import { AnnotationMode, TextLayer } from "pdfjs-dist";
import type { PageViewport, RenderTask } from "pdfjs-dist";
import { createEffect, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import type { DocumentSession } from "./store";
import { openPdf } from "./pdfRuntime";
import "./pdfReader.css";

const errorText = (error: unknown) => error instanceof Error ? error.message : String(error);
export default function PdfReader(props: { session: DocumentSession }) {
  let scroll!: HTMLDivElement;
  let renderHost!: HTMLDivElement;
  let textHost: HTMLDivElement | undefined;
  const lifetime = new AbortController();
  const [handle, setHandle] = createSignal<Awaited<ReturnType<typeof openPdf>>>();
  const [pageIndex, setPageIndex] = createSignal(0);
  const [zoom, setZoom] = createSignal(1);
  const [fit, setFit] = createSignal(true);
  const [width, setWidth] = createSignal(360);
  const [viewport, setViewport] = createSignal<PageViewport>();
  const [message, setMessage] = createSignal("");
  const [loading, setLoading] = createSignal(true);
  const pdf = () => {
    const content = props.session.draft().content;
    if (content.kind !== "pdf") throw new Error("The PDF reader received another document kind.");
    return content;
  };
  let generation = 0;
  onMount(() => {
    const observer = new ResizeObserver(() => setWidth(Math.max(1, scroll.clientWidth - 24)));
    observer.observe(scroll);
    onCleanup(() => observer.disconnect());
    void (async () => {
      try {
        const original = pdf().original;
        const response = await invoke<unknown>("read_pdf_original", { documentId: props.session.id, assetId: original.assetId });
        if (!(response instanceof ArrayBuffer) || response.byteLength !== original.byteLength) throw new Error("The PDF original has invalid binary data.");
        const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", response))].map((part) => part.toString(16).padStart(2, "0")).join("");
        if (hash !== original.sha256) throw new Error("The stored PDF original failed its integrity check.");
        const loaded = await openPdf(new Uint8Array(response), lifetime.signal);
        if (JSON.stringify(loaded.pages) !== JSON.stringify(pdf().pages)) {
          await loaded.close();
          throw new Error("PDF page metadata does not match the original. The reader was stopped.");
        }
        if (lifetime.signal.aborted) { await loaded.close(); return; }
        setHandle(loaded);
      } catch (error) {
        if (!lifetime.signal.aborted) { setLoading(false); setMessage(errorText(error)); }
      }
    })();
  });
  onCleanup(() => {
    lifetime.abort();
    void handle()?.close();
  });

  createEffect(() => {
    const loaded = handle();
    const index = pageIndex();
    const requestedZoom = zoom();
    const fitting = fit();
    const available = width();
    if (!loaded) return;
    const current = ++generation;
    let render: RenderTask | undefined;
    let text: TextLayer | undefined;
    let canvas: HTMLCanvasElement | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let active = true;
    setViewport(undefined);
    setMessage("");
    setLoading(true);
    textHost = undefined;
    renderHost.replaceChildren();
    onCleanup(() => {
      active = false;
      clearTimeout(timer);
      render?.cancel();
      text?.cancel();
      if (canvas) { canvas.width = 0; canvas.height = 0; }
    });
    void (async () => {
      try {
        const page = await loaded.pdf.getPage(index + 1);
        if (!active) return;
        const base = page.getViewport({ scale: 1 });
        const dpr = Math.min(2, Math.max(1, devicePixelRatio || 1));
        const requested = fitting ? Math.min(4, available / base.width) : requestedZoom;
        const effective = Math.min(requested, 8192 / (base.width * dpr), 8192 / (base.height * dpr),
          Math.sqrt(16_777_216 / (base.width * base.height * dpr * dpr)));
        const view = page.getViewport({ scale: effective });
        canvas = document.createElement("canvas");
        canvas.setAttribute("aria-hidden", "true");
        canvas.width = Math.max(1, Math.floor(view.width * dpr));
        canvas.height = Math.max(1, Math.floor(view.height * dpr));
        canvas.style.width = `${view.width}px`;
        canvas.style.height = `${view.height}px`;
        const layer = document.createElement("div");
        layer.className = "textLayer";
        layer.setAttribute("aria-label", `Page ${index + 1} selectable text`);
        layer.setAttribute("role", "document");
        layer.tabIndex = 0;
        layer.style.setProperty("--total-scale-factor", String(view.scale * page.userUnit));
        renderHost.style.width = `${view.width}px`;
        renderHost.style.height = `${view.height}px`;
        renderHost.replaceChildren(canvas, layer);
        timer = setTimeout(() => {
          if (!active) return;
          render?.cancel(); text?.cancel();
          setMessage("Page rendering took too long. Close and reopen the PDF to retry.");
          setLoading(false);
          lifetime.abort();
          setViewport(undefined);
          setHandle(undefined);
        }, 20_000);
        render = page.render({ canvas, viewport: view, transform: [dpr, 0, 0, dpr, 0, 0], annotationMode: AnnotationMode.DISABLE });
        await render.promise;
        if (!active) return;
        const textContent = await page.getTextContent();
        if (!active) return;
        text = new TextLayer({ textContentSource: textContent, container: layer, viewport: view });
        await text.render();
        if (!active || current !== generation) return;
        clearTimeout(timer);
        textHost = layer;
        setViewport(view);
        setLoading(false);
      } catch (error) {
        if (active && !lifetime.signal.aborted) {
          clearTimeout(timer);
          setLoading(false);
          setMessage(errorText(error));
        }
      }
    })();
  });

  function selectPage() {
    if (!textHost) return;
    const range = document.createRange();
    range.selectNodeContents(textHost);
    const selection = window.getSelection();
    selection?.removeAllRanges(); selection?.addRange(range);
  }
  return <div class="pdf-reader">
    <div class="pdf-tools" role="group" aria-label="PDF page and zoom">
      <button type="button" disabled={pageIndex() === 0 || !handle()} onClick={() => setPageIndex((i) => i - 1)}>Previous</button>
      <label>Page <input aria-label="PDF page" type="number" disabled={!handle()} min="1" max={pdf().pages.length} value={pageIndex() + 1}
        onChange={(e) => { const n = e.currentTarget.valueAsNumber; if (Number.isInteger(n) && n >= 1 && n <= pdf().pages.length) setPageIndex(n - 1); else e.currentTarget.value = String(pageIndex() + 1); }} /></label>
      <span>of {pdf().pages.length}</span>
      <button type="button" disabled={pageIndex() + 1 === pdf().pages.length || !handle()} onClick={() => setPageIndex((i) => i + 1)}>Next</button>
      <label>Zoom <select aria-label="PDF zoom" disabled={!handle()} value={fit() ? "fit" : String(zoom())} onChange={(e) => {
        const value = e.currentTarget.value;
        if (value === "fit") setFit(true);
        else { setFit(false); setZoom(Number(value)); }
      }}>
        <option value="fit">Fit width</option>
        <For each={[0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4]}>{(scale) => <option value={String(scale)}>{scale * 100}%</option>}</For>
      </select></label>
      <span role="status">{loading() ? "Loading page…" : viewport() ? `${Math.round((viewport()?.scale ?? 1) * 100)}% rendered` : "Not rendered"}</span>
    </div>
    <div class="pdf-tools" role="group" aria-label="PDF text selection">
      <button type="button" disabled={!viewport()} onClick={selectPage}>Select page text</button>
    </div>
    <p class="pdf-help">Read-only copy · PDF forms, links, and scripts are disabled. Text selection depends on the original text layer.</p>
    <Show when={message()}><p class="pdf-message" role="alert">{message()}</p></Show>
    <div ref={scroll} class="pdf-scroll" aria-label="PDF page view">
      <div class="pdf-surface">
        <div ref={renderHost} class="pdf-render" />
      </div>
    </div>
  </div>;
}
