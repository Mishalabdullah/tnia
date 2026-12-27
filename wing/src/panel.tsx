import { batch, createSignal } from "solid-js";
import { render } from "solid-js/web";
import "./panel.css";
import A2uiMessage from "./A2uiMessage";
import { applyAppearance, isScheme } from "./appearance";

type WingHandlers = {
  replyHeight?: { postMessage(height: number): void };
  wingAction?: { postMessage(action: unknown): void };
};

const handlers = (window as unknown as { webkit?: { messageHandlers?: WingHandlers } }).webkit?.messageHandlers;

const [text, setText] = createSignal("");
const [streaming, setStreaming] = createSignal(false);

function openArtifact() {
  try {
    handlers?.wingAction?.postMessage({ type: "open" });
  } catch {
    // Artifact offers still render if the host has no action bridge.
  }
}

function Panel() {
  return <A2uiMessage text={text()} streaming={streaming()} onOpenArtifact={openArtifact} />;
}

const body = document.body;
body.replaceChildren();
render(Panel, body);

Object.assign(window, {
  renderReply(nextText: string, nextStreaming?: boolean | { streaming?: boolean }, scheme?: string) {
    if (isScheme(scheme)) {
      applyAppearance(scheme);
    }
    batch(() => {
      setText(typeof nextText === "string" ? nextText : "");
      setStreaming(typeof nextStreaming === "boolean" ? nextStreaming : nextStreaming?.streaming === true);
    });
  },
});

function postHeight() {
  const bridge = (window as unknown as { webkit?: { messageHandlers?: WingHandlers } }).webkit?.messageHandlers
    ?? handlers;
  try {
    bridge?.replyHeight?.postMessage(Math.ceil(body.getBoundingClientRect().height));
  } catch {
    // Rendering still works outside the native panel.
  }
}

new ResizeObserver(postHeight).observe(body);
postHeight();
