import { isLocalId } from "../localId";
import { decodeWordContent, maxWordBytes } from "./wordModel";
import type { WordContent } from "./wordModel";
import { decodePdfContent, maxPdfJsonBytes } from "./pdfModel";
import type { PdfContent } from "./pdfModel";

export const maxHtmlBytes = 256 * 1024;
export const byteLength = (text: string) => new TextEncoder().encode(text).byteLength;

export type DocumentContent = { kind: "html"; source: string } | WordContent | PdfContent;
export type DocumentSummary = { id: string; title: string; kind: DocumentContent["kind"]; revision: number };
export type RecoveryDraft = { id: string; baseRevision: number; title: string; content: DocumentContent };
export type LocalDocument = { summary: DocumentSummary; content: DocumentContent; recovery?: RecoveryDraft };
export type ArtifactOrigin = { chatId: string; messageId: string; fenceOrdinal: number };
export type ArtifactOwner = Pick<ArtifactOrigin, "chatId" | "messageId">;

export function validTitle(title: string) {
  return Boolean(title.trim()) && Array.from(title).length <= 120 && !/[\p{Cc}]/u.test(title);
}

export function htmlProblem(source: string) {
  if (source.length > maxHtmlBytes || byteLength(source) > maxHtmlBytes) return "HTML source exceeds the 256 KiB limit.";
  if (source.includes("\0")) return "HTML source contains a null character.";
}

export function contentProblem(content: DocumentContent) {
  switch (content.kind) {
    case "html": return htmlProblem(content.source);
    case "word":
      if (byteLength(JSON.stringify(content)) > maxWordBytes) return "Word document content exceeds the 512 KiB limit.";
      return;
    case "pdf":
      if (byteLength(JSON.stringify(content)) > maxPdfJsonBytes) return "PDF metadata exceeds the 1 MiB limit.";
      return;
    default: { const exhaustive: never = content; return exhaustive; }
  }
}

export function isDocumentRevision(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0 && value <= 0xffff_ffff;
}

export function decodeSummary(value: unknown): DocumentSummary {
  if (!value || typeof value !== "object" || !("id" in value) || !isLocalId(value.id)
    || !("title" in value) || typeof value.title !== "string" || !validTitle(value.title)
    || !("kind" in value) || (value.kind !== "html" && value.kind !== "word" && value.kind !== "pdf")
    || !("revision" in value) || !isDocumentRevision(value.revision)) {
    throw new Error("The local document has invalid metadata.");
  }
  return { id: value.id, title: value.title, kind: value.kind, revision: value.revision };
}

export function decodeDocument(value: unknown): LocalDocument {
  if (!value || typeof value !== "object" || !("summary" in value) || !("content" in value)) {
    throw new Error("The local document has an unrecognized format.");
  }
  const summary = decodeSummary(value.summary);
  const content = decodeContent(value.content, summary.kind);
  if (!("recovery" in value) || value.recovery === undefined) return { summary, content };
  const recovery = value.recovery;
  if (!recovery || typeof recovery !== "object" || !("id" in recovery) || !isLocalId(recovery.id)
    || !("baseRevision" in recovery) || !isDocumentRevision(recovery.baseRevision)
    || !("title" in recovery) || typeof recovery.title !== "string" || !validTitle(recovery.title)
    || !("content" in recovery)) {
    throw new Error("The local recovery draft has invalid metadata.");
  }
  return { summary, content, recovery: {
    id: recovery.id, baseRevision: recovery.baseRevision, title: recovery.title,
    content: decodeContent(recovery.content, summary.kind),
  } };
}

function decodeContent(content: unknown, kind: DocumentSummary["kind"]): DocumentContent {
  if (!content || typeof content !== "object" || !("kind" in content) || content.kind !== kind) {
    throw new Error("The local document has invalid content.");
  }
  let decoded: DocumentContent;
  if (content.kind === "word") {
    if (!("schemaVersion" in content) || !("body" in content) || !("warnings" in content)) {
      throw new Error("The local Word document has invalid content.");
    }
    decoded = decodeWordContent({ schemaVersion: content.schemaVersion, body: content.body, warnings: content.warnings });
  } else if (content.kind === "pdf") {
    decoded = decodePdfContent(content);
  } else if (content.kind === "html") {
    if (!("source" in content) || typeof content.source !== "string") {
      throw new Error("The local HTML document has invalid source.");
    }
    decoded = { kind: "html", source: content.source };
  } else {
    throw new Error("Unsupported document kind.");
  }
  const problem = contentProblem(decoded);
  if (problem) throw new Error(problem);
  return decoded;
}
