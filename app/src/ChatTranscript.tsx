import { createEffect, createMemo, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import A2uiMessage from "./A2uiMessage";
import Icon from "./Icon";
import AttachmentImage from "./AttachmentImage";
import { providers, type Chat } from "./workspace";
import type { ArtifactOffer } from "./documents/artifactOffer";
import type { ArtifactOrigin, ArtifactOwner, DocumentSummary } from "./documents/types";

const followDistance = 72;

export default function ChatTranscript(props: {
  chat: Chat;
  response?: { text: string; phase: "streaming" | "stopping" };
  onOpenArtifact: (offer: ArtifactOffer, origin: ArtifactOrigin, trigger: HTMLButtonElement) => void;
  onOpenRecoveryCopy: (summary: DocumentSummary, origin: ArtifactOwner, trigger: HTMLButtonElement) => void;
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

  function openArtifact(messageId: string) {
    const id = chatId();
    return (offer: ArtifactOffer, fenceOrdinal: number, trigger: HTMLButtonElement) =>
      props.onOpenArtifact(offer, { chatId: id, messageId, fenceOrdinal }, trigger);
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
          <For each={props.chat.messages}>{(message) => {
            const open = message.role === "assistant" && message.artifactId ? openArtifact(message.artifactId) : undefined;
            return (
              <article class={`message message-${message.role}`}>
                <div class="message-label">{message.role === "assistant" ? providers[props.chat.provider].name : message.role === "user" ? "You" : "Run status"}</div>
                <Show when={message.role === "assistant"} fallback={<div class="message-text">{message.text}</div>}>
                  <A2uiMessage text={message.text} onOpenArtifact={open} />
                  <For each={message.role === "assistant" ? message.recoveryCopies : []}>{(copy) =>
                    <button type="button" class="artifact-offer" onClick={(event) => {
                      if (message.role === "assistant" && message.artifactId) props.onOpenRecoveryCopy(copy, {
                        chatId: chatId(), messageId: message.artifactId,
                      }, event.currentTarget);
                    }}>{copy.title} Open recovery copy</button>
                  }</For>
                </Show>
                <Show when={message.role === "user" && message.attachments?.length}>
                  <ul class="sent-attachments"><For each={message.role === "user" ? message.attachments : []}>
                    {(item) => <li><Show when={item.kind === "image"} fallback={<>{item.name} · {item.textChars.toLocaleString()} text characters</>}>
                      <AttachmentImage attachment={item} />
                    </Show></li>}
                  </For></ul>
                </Show>
              </article>
            );
          }}</For>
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
