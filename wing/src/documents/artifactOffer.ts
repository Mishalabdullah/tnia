import { messageFences } from "../messageFences";
import { byteLength, validTitle } from "./types";

export type ArtifactOffer = { kind: "html" | "word"; title: string; source: string };
export const artifactFence = "tnia-artifact";

const maxOfferBytes = 64 * 1024;

export function parseArtifactOffer(text: string, ordinal: number): ArtifactOffer | undefined {
  if (ordinal > 1023 || text.length > maxOfferBytes || byteLength(text) > maxOfferBytes) return;
  try {
    const value: unknown = JSON.parse(text);
    if (!value || typeof value !== "object" || Object.keys(value).length !== 4
      || !("version" in value) || value.version !== 1 || !("kind" in value) || (value.kind !== "html" && value.kind !== "word")
      || !("title" in value) || typeof value.title !== "string"
      || !("source" in value) || typeof value.source !== "string"
      || !value.source.trim() || value.source.includes("\0")) return;
    const title = value.title.trim();
    if (validTitle(title)) return { kind: value.kind, title, source: value.source };
  } catch {
    // A malformed offer stays ordinary Markdown.
  }
}

export function hasArtifactOffer(text: string) {
  for (const fence of messageFences(text)) {
    if (fence.info === artifactFence && fence.close
      && parseArtifactOffer(text.slice(fence.content, fence.close.start), fence.ordinal)) return true;
  }
  return false;
}

export function firstHtmlOffer(text: string) {
  for (const fence of messageFences(text)) {
    if (fence.info !== artifactFence || !fence.close) continue;
    const offer = parseArtifactOffer(text.slice(fence.content, fence.close.start), fence.ordinal);
    if (offer?.kind === "html") return { offer, fenceOrdinal: fence.ordinal };
  }
}

export function omitArtifactBodies(text: string) {
  const result: string[] = [];
  let offset = 0;
  for (const fence of messageFences(text)) {
    if (fence.info !== artifactFence || !fence.close) continue;
    const offer = parseArtifactOffer(text.slice(fence.content, fence.close.start), fence.ordinal);
    if (!offer) continue;
    result.push(text.slice(offset, fence.start), `[${offer.kind === "html" ? "HTML" : "Word"} artifact: ${offer.title}]\n`);
    offset = fence.close.end;
  }
  result.push(text.slice(offset));
  return result.join("");
}
