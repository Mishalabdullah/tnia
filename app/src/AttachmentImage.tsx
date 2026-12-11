import { createEffect, createSignal, onCleanup, Show } from "solid-js";
import { invoke } from "@tauri-apps/api/core";
import type { AttachmentRef } from "./attachments";

export default function AttachmentImage(props: { attachment: AttachmentRef }) {
  const [url, setUrl] = createSignal<string>();
  const [failed, setFailed] = createSignal(false);
  createEffect(() => {
    const attachment = props.attachment;
    let active = true;
    let objectUrl: string | undefined;
    setUrl(undefined);
    setFailed(false);
    void invoke<ArrayBuffer>("read_image_attachment", { id: attachment.id }).then((bytes) => {
      if (!active) return;
      objectUrl = URL.createObjectURL(new Blob([bytes], {
        type: attachment.mediaType === "image/jpeg" ? "image/jpeg" : "image/png",
      }));
      setUrl(objectUrl);
    }).catch(() => { if (active) setFailed(true); });
    onCleanup(() => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    });
  });
  return (
    <div class="attachment-image" aria-busy={!url() && !failed()}>
      <Show when={!failed()} fallback={<span role="status">Image preview unavailable: {props.attachment.name}</span>}>
        <Show when={url()} fallback={<span role="status">Loading image…</span>}>
          {(source) => <img src={source()} alt={props.attachment.name} loading="lazy" onError={() => setFailed(true)} />}
        </Show>
      </Show>
    </div>
  );
}
