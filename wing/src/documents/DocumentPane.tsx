import { createEffect, createSignal, lazy, Match, onCleanup, onMount, Show, Suspense, Switch } from "solid-js";
import Icon from "../Icon";
import { titleChange, type createDocumentStore, type DocumentSession } from "./store";
import "./documents.css";

type Store = ReturnType<typeof createDocumentStore>;
const HtmlEditor = lazy(() => import("./HtmlEditor"));
const WordEditor = lazy(() => import("./WordEditor"));
const PdfReader = lazy(() => import("./PdfReader"));
const documentLabels = { html: { name: "HTML artifact", icon: "code" }, word: { name: "Word document", icon: "book" }, pdf: { name: "PDF reading copy", icon: "book" } } satisfies Record<DocumentSession["kind"], { name: string; icon: "code" | "book" }>;

function OpenDocument(props: { session: DocumentSession; store: Store; autoPreview: boolean; expanded: boolean; toggleExpanded: () => void }) {
  let title!: HTMLInputElement;
  const [confirmDiscard, setConfirmDiscard] = createSignal(false);
  const draft = props.session.draft;
  const status = props.session.status;
  const label = documentLabels[props.session.kind];
  const saveError = () => {
    const current = status();
    return current.kind === "saved" || current.kind === "saving" ? undefined : current;
  };
  onMount(() => { if (!props.autoPreview) title.focus({ preventScroll: true }); });
  return (
    <>
      <header class="document-header">
        <div class="document-heading">
          <span class="document-kicker"><Icon name={label.icon} /> {label.name}</span>
          <input ref={title} type="text" aria-label="Document title" value={draft().title} maxLength={120}
            onChange={(event) => {
              const value = titleChange(event.currentTarget.value, draft().title, props.session.kind);
              event.currentTarget.value = value;
              props.session.update({ title: value });
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.isComposing) event.currentTarget.blur();
            }} />
        </div>
        <span class="document-save-status" role="status">
          {status().kind === "saving" ? "Saving…"
            : status().kind === "saved" ? "Saved on this Mac"
            : status().kind === "recovered" ? "Recovered draft" : "Unsaved"}
        </span>
        <button type="button" class="icon-button document-expand" aria-label={props.expanded ? "Show chat beside document" : "Expand document"}
          title={props.expanded ? "Show chat beside document" : "Expand document"} onClick={props.toggleExpanded}><Icon name="sidebar" /></button>
        <CloseDocument onClick={props.store.close} />
      </header>
      <Show when={saveError()}>
        {(error) => <div class="document-error document-recovery" role="alert">
          <span>{error().message}{" "}{(() => {
            const issue = error();
            return issue.kind === "failed"
              ? issue.backedUp ? "Your draft is backed up on this Mac." : "Your latest edits aren’t backed up. Keep Wing open and retry."
              : "";
          })()}</span>
          <div class="document-recovery-actions">
            <Show when={!confirmDiscard()} fallback={<>
              <button type="button" onClick={() => props.store.discard(props.session)}>Discard edits</button>
              <button type="button" onClick={() => setConfirmDiscard(false)}>Cancel</button>
            </>}>
              <Show when={error().kind !== "conflict"}>
                <button type="button" onClick={props.session.retry}>Retry save</button>
              </Show>
              <button type="button" onClick={() => props.store.saveDraftCopy(props.session)}>Save edits as copy</button>
              <button type="button" onClick={() => setConfirmDiscard(true)}>Discard draft…</button>
            </Show>
          </div>
        </div>}
      </Show>
      <Suspense fallback={<p class="word-message" role="status">Opening document…</p>}>
        {(() => {
          switch (props.session.kind) {
            case "html": return <HtmlEditor session={props.session} autoPreview={props.autoPreview} />;
            case "word": return <WordEditor session={props.session} />;
            case "pdf": return <PdfReader session={props.session} />;
            default: { const exhaustive: never = props.session.kind; return exhaustive; }
          }
        })()}
      </Suspense>
    </>
  );
}

function CloseDocument(props: { onClick: () => void }) {
  return <button type="button" class="icon-button document-close" title="Back to chat" aria-label="Back to chat"
    onClick={props.onClick}><Icon name="close" /></button>;
}

export function DocumentPane(props: {
  store: Store; preferredWidth: number; onWidthChange: (width: number) => void;
  sidebar: boolean; expanded: boolean; toggleExpanded: () => void;
}) {
  let paneElement!: HTMLElement;
  const [available, setAvailable] = createSignal(960);
  const [dragWidth, setDragWidth] = createSignal<number>();
  let dragOffset = 0;
  const maximum = () => Math.max(320, Math.min(1600, available() - 326));
  const clamp = (width: number) => Math.round(Math.max(320, Math.min(maximum(), width)));
  const width = () => clamp(dragWidth() ?? props.preferredWidth);
  function measure() {
    const root = paneElement?.parentElement;
    if (!root) return;
    const sidebar = root.querySelector(":scope > .sidebar");
    const rootLeft = root.getBoundingClientRect().left;
    const sidebarRight = sidebar?.getBoundingClientRect().right ?? rootLeft;
    const sidebarGap = sidebar ? parseFloat(getComputedStyle(sidebar).marginRight) || 0 : 0;
    setAvailable(root.clientWidth - Math.max(0, sidebarRight + sidebarGap - rootLeft));
  }
  createEffect(() => { props.sidebar; props.expanded; queueMicrotask(measure); });
  function finishDrag() {
    const pending = dragWidth();
    if (pending !== undefined) props.onWidthChange(clamp(pending));
    setDragWidth(undefined);
  }
  const view = props.store.pane;
  const session = () => {
    const current = view();
    return current.kind === "open" ? current.session : undefined;
  };
  const loading = () => {
    const current = view();
    return current.kind === "opening" ? current : undefined;
  };
  const failure = () => {
    const current = view();
    return current.kind === "error" ? current : undefined;
  };

  return (
    <Show when={view().kind !== "closed"}>
      <div class="document-divider" role="separator" aria-orientation="vertical" aria-label="Resize document pane"
        aria-controls="document-pane" aria-valuemin={320} aria-valuemax={maximum()} aria-valuenow={width()}
        aria-valuetext={`Document width ${width()} pixels`} tabIndex="0"
        title="Drag to resize. Left/Right resize; Home/End use limits; Enter resets."
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.preventDefault();
          const right = paneElement.parentElement?.getBoundingClientRect().right;
          dragOffset = right === undefined ? 0 : right - event.clientX - width();
          event.currentTarget.setPointerCapture(event.pointerId);
          setDragWidth(width());
        }}
        onPointerMove={(event) => {
          if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
          const right = paneElement.parentElement?.getBoundingClientRect().right;
          if (right !== undefined) setDragWidth(clamp(right - event.clientX - dragOffset));
        }}
        onPointerUp={(event) => { finishDrag(); if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); }}
        onPointerCancel={() => setDragWidth(undefined)} onLostPointerCapture={finishDrag}
        onDblClick={() => props.onWidthChange(480)}
        onKeyDown={(event) => {
          const step = event.shiftKey ? 64 : 24;
          const value = event.key === "ArrowLeft" ? width() + step : event.key === "ArrowRight" ? width() - step
            : event.key === "Home" ? 320 : event.key === "End" ? maximum() : event.key === "Enter" ? 480 : undefined;
          if (value !== undefined) { event.preventDefault(); props.onWidthChange(clamp(value)); }
        }} />
      <aside ref={(element) => {
        paneElement = element;
        const observer = new ResizeObserver(measure);
        queueMicrotask(() => {
          if (element.parentElement) observer.observe(element.parentElement);
          measure();
        });
        onCleanup(() => observer.disconnect());
      }} id="document-pane" style={{ "--document-width": `${width()}px` }} class="document-pane" aria-label="Document pane">
        <Switch>
          <Match when={session()} keyed>
            {(current) => <OpenDocument session={current} store={props.store}
              expanded={props.expanded} toggleExpanded={props.toggleExpanded}
              autoPreview={(() => { const current = view(); return current.kind === "open" && current.autoPreview; })()} />}
          </Match>
          <Match when={loading()}>
            {(current) => <header class="document-header"><p role="status">Opening {current().title}…</p>
              <CloseDocument onClick={props.store.close} /></header>}
          </Match>
          <Match when={failure()}>
            {(current) => <>
              <header class="document-header"><h2>Couldn’t open {current().title}</h2>
                <CloseDocument onClick={props.store.close} /></header>
              <div class="document-error" role="alert"><span>{current().message}</span>
                <button type="button" onClick={() => current().retry()}>Retry</button>
              </div>
            </>}
          </Match>
        </Switch>
      </aside>
    </Show>
  );
}
