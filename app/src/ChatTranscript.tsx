import { createEffect, createMemo, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import A2uiMessage from "./A2uiMessage";
import Icon from "./Icon";
import { providers, type Chat } from "./workspace";

const followDistance = 72;

export default function ChatTranscript(props: {
  chat: Chat;
  response?: { text: string; phase: "streaming" | "stopping" };
}) {
  const chatId = createMemo(() => props.chat.id);
  const [following, setFollowing] = createSignal(true);
  let viewport!: HTMLDivElement;
  let transcript!: HTMLDivElement;
  let latestButton: HTMLButtonElement | undefined;

  function updateFollowing() {
    const nearLatest = viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop <= followDistance;
    if (nearLatest && document.activeElement === latestButton) viewport.focus({ preventScroll: true });
    setFollowing(nearLatest);
  }

  function scrollToLatest() {
    viewport.scrollTop = viewport.scrollHeight;
  }

  function jumpToLatest() {
    viewport.focus({ preventScroll: true });
    setFollowing(true);
    scrollToLatest();
  }

  createEffect(() => {
    chatId();
    setFollowing(true);
    queueMicrotask(scrollToLatest);
  });

  onMount(() => {
    const observer = new ResizeObserver(() => {
      if (following()) scrollToLatest();
      else updateFollowing();
    });
    observer.observe(viewport);
    observer.observe(transcript);
    onCleanup(() => observer.disconnect());
  });

  return (
    <div class="chat-pane">
      <div class="chat-scroll" ref={viewport} role="region" aria-label="Conversation history" tabIndex={0}
        onScroll={updateFollowing}>
        <div class="transcript" ref={transcript} aria-label="Chat transcript" role="log">
          <For each={props.chat.messages}>{(message) =>
            <article class={`message message-${message.role}`}>
              <div class="message-label">{message.role === "assistant" ? providers[props.chat.provider].name : message.role === "user" ? "You" : "Run status"}</div>
              <Show when={message.role === "assistant"} fallback={<div class="message-text">{message.text}</div>}>
                <A2uiMessage text={message.text} />
              </Show>
            </article>
          }</For>
          <Show when={props.response}>
            {(run) => <article class="message message-assistant">
              <div class="message-label">{providers[props.chat.provider].name}</div>
              <A2uiMessage text={run().text || (run().phase === "stopping" ? "Stopping response…" : "Waiting for a reply…")} streaming />
            </article>}
          </Show>
        </div>
      </div>
      <div class="chat-navigation">
        <Show when={!following()}>
          <button ref={latestButton} class="jump-to-latest" type="button" onClick={jumpToLatest}>
            <Icon name="chevron" /> Jump to latest
          </button>
        </Show>
      </div>
    </div>
  );
}
