import { invoke } from "@tauri-apps/api/core";
import { runWordWorker } from "./documents/wordWorkerClient";

export type AttachmentRef = {
  id: string; name: string; kind: "document" | "image"; mediaType: string;
  byteLength: number; textChars: number; warnings: string[];
};
export type AttachmentJob =
  | { id: string; name: string; kind: "pending" }
  | { id: string; name: string; kind: "error"; message: string };

export function isAttachmentRef(value: unknown): value is AttachmentRef {
  if (typeof value !== "object" || value === null) return false;
  return "id" in value && typeof value.id === "string" && /^[a-f0-9]{32}$/.test(value.id)
    && "name" in value && typeof value.name === "string" && value.name.length <= 180
    && "kind" in value && (value.kind === "document" || value.kind === "image")
    && "mediaType" in value && typeof value.mediaType === "string"
    && "byteLength" in value && typeof value.byteLength === "number" && Number.isSafeInteger(value.byteLength) && value.byteLength > 0
    && "textChars" in value && typeof value.textChars === "number" && Number.isSafeInteger(value.textChars) && value.textChars >= 0
    && "warnings" in value && Array.isArray(value.warnings) && value.warnings.every((warning: unknown) => typeof warning === "string");
}

export async function prepareAttachment(file: File, signal: AbortSignal): Promise<AttachmentRef> {
  signal.throwIfAborted();
  const extension = file.name.split(".").pop()?.toLowerCase();
  const format = extension === "jpg" ? "jpeg" : extension;
  const limit = format === "txt" || format === "md" ? 1024 * 1024
    : format === "docx" ? 8 * 1024 * 1024 : format === "pdf" ? 20 * 1024 * 1024
    : format === "png" || format === "jpeg" ? 5 * 1024 * 1024 : 0;
  if (!limit) throw new Error("Choose TXT, MD, DOCX, PDF, PNG, or JPEG.");
  if (!file.size || file.size > limit) throw new Error(`File must be nonempty and at most ${limit / 1024 / 1024} MiB.`);
  const bytes = await file.arrayBuffer();
  signal.throwIfAborted();
  let text = "";
  const warnings: string[] = [];
  if (format === "txt" || format === "md") {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^\uFEFF/, "");
  } else if (format === "docx") {
    const result = await runWordWorker({ kind: "import", bytes: bytes.slice(0) }, signal);
    if (result.kind !== "imported") throw new Error("Word text extraction failed.");
    const parsed = new DOMParser().parseFromString(result.html, "text/html");
    for (const node of parsed.querySelectorAll("p,h1,h2,h3,h4,h5,h6,li,tr")) node.append("\n");
    text = parsed.body.textContent ?? "";
    warnings.push(...result.warnings.slice(0, 10).map((warning) => Array.from(warning).slice(0, 240).join("")));
  } else if (format === "pdf") {
    const { openPdf } = await import("./documents/pdfRuntime");
    const handle = await openPdf(new Uint8Array(bytes), signal);
    try {
      for (let index = 1; index <= handle.pdf.numPages; index++) {
        signal.throwIfAborted();
        const page = await handle.pdf.getPage(index);
        const content = await page.getTextContent();
        text += content.items.map((item) => "str" in item ? item.str + (item.hasEOL ? "\n" : " ") : "").join("") + "\n";
        if (Array.from(text).length > 40_000) break;
      }
    } finally { await handle.close(); }
  }
  const characters = Array.from(text);
  if (characters.length > 40_000) {
    text = characters.slice(0, 40_000).join("");
    warnings.push("Only the first 40,000 text characters will be sent.");
  }
  if (format !== "png" && format !== "jpeg" && !text.trim()) throw new Error("No readable text found. Scanned PDFs need OCR before attaching.");
  if (text.includes("\0")) throw new Error("The file contains invalid text.");
  signal.throwIfAborted();
  const manifest = new TextEncoder().encode(JSON.stringify({ name: file.name, format, text, warnings }));
  const envelope = new Uint8Array(4 + manifest.byteLength + bytes.byteLength);
  new DataView(envelope.buffer).setUint32(0, manifest.byteLength, true);
  envelope.set(manifest, 4);
  envelope.set(new Uint8Array(bytes), 4 + manifest.byteLength);
  const result: unknown = await invoke("store_attachment", envelope.buffer);
  signal.throwIfAborted();
  if (!isAttachmentRef(result)) throw new Error("Attachment storage returned invalid metadata.");
  return result;
}
