import { Uint8ArrayReader, Uint8ArrayWriter, ZipReader, ZipWriter } from "@zip.js/zip.js/index-native.js";
import mammoth from "mammoth";
import { sanitizeWordHtml } from "./wordHtml";
import { maxDocxBytes } from "./wordModel";

const maxExpanded = 24 * 1024 * 1024;
const maxPart = 4 * 1024 * 1024;
const maxEntries = 256;
const rawZip = { useWebWorkers: false, useCompressionStream: true };
const fidelityNote = "This is an editable copy. Page layout, custom styles, and unsupported content may change in Word.";

export async function importWordArchive(bytes: ArrayBuffer) {
  if (bytes.byteLength > maxDocxBytes) throw new Error("Word files must be 8 MiB or smaller.");
  const warnings = new Set([fidelityNote]);
  const names = new Set<string>();
  const reader = new ZipReader(new Uint8ArrayReader(new Uint8Array(bytes)), rawZip);
  const writer = new ZipWriter(new Uint8ArrayWriter(), { ...rawZip, level: 0 });
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let declaredTotal = 0;
  let actualTotal = 0;
  let entries = 0;
  try {
    for await (const entry of reader.getEntriesGenerator()) {
      const path = entry.filename;
      const name = entry.directory ? path.replace(/\/$/, "") : path;
      const key = name.toLowerCase();
      if (++entries > maxEntries) throw new Error("The Word package contains too many ZIP entries.");
      if (name.length > 256 || !/^[\w.\[\]/-]+$/.test(name)
        || name.split("/").some((part) => !part || part === "." || part === "..")
        || names.has(key)) throw new Error("The Word package contains an unsafe or duplicate ZIP path.");
      names.add(key);
      if (entry.encrypted) throw new Error("Encrypted Word packages are unsupported.");
      if (/(^|\/)vba[^/]*\.(bin|xml)$/i.test(name)) throw new Error("Macro-enabled Word packages are unsupported.");
      if (entry.directory) continue;
      if (entry.compressionMethod !== 0 && entry.compressionMethod !== 8) {
        throw new Error("The Word package uses an unsupported ZIP compression method.");
      }
      declaredTotal += entry.uncompressedSize;
      if (!Number.isSafeInteger(declaredTotal) || declaredTotal > maxExpanded) {
        throw new Error("The expanded Word package exceeds 24 MiB.");
      }
      // Mammoth only receives the XML that passed this check, in a new stored ZIP.
      // Media and embedded OLE packages are never inflated or passed through.
      if (!/\.(xml|rels)$/i.test(name)) {
        warnings.add("Images, embedded files, and other binary objects were omitted.");
        continue;
      }
      if (entry.uncompressedSize > maxPart) throw new Error("A Word XML part exceeds 4 MiB.");
      const chunks: Uint8Array[] = [];
      let partSize = 0;
      await entry.getData(new WritableStream<Uint8Array>({
        write(chunk) {
          partSize += chunk.byteLength;
          actualTotal += chunk.byteLength;
          if (partSize > maxPart || actualTotal > maxExpanded) {
            throw new Error("The actual expanded Word package exceeds its ZIP limits.");
          }
          chunks.push(chunk);
        },
      }), { checkCrc32: true, checkOverlappingEntry: true });
      const verified = new Uint8Array(partSize);
      let position = 0;
      for (const chunk of chunks) {
        verified.set(chunk, position);
        position += chunk.byteLength;
      }
      let xml: string;
      try {
        xml = decoder.decode(verified);
      } catch {
        throw new Error("The Word package contains XML that is not UTF-8.");
      }
      if (!xml.trimStart().startsWith("<") || xml.includes("\0") || /<!\s*(DOCTYPE|ENTITY)\b/i.test(xml)) {
        throw new Error("The Word package contains unsupported XML or XML entity declarations.");
      }
      if (name === "[Content_Types].xml" && (!xml.includes("wordprocessingml.document.main+xml") || /macroEnabled/i.test(xml))) {
        throw new Error("Choose a standard .docx Word document without macros.");
      }
      if (/\.rels$/i.test(name) && /\bTargetMode\s*=\s*(['"])External\1/i.test(xml)) {
        warnings.add("External links and referenced files were not opened.");
      }
      if (/(^|\/)(header|footer|comments)\d*\.xml$/i.test(name)
        || (name === "word/document.xml" && /<(?:[\w-]+:)?(?:ins|del|drawing|object|pict|sectPr)\b/i.test(xml))) {
        warnings.add("Headers, footers, comments, tracked changes, and page layout may be omitted.");
      }
      await writer.add(name, new Uint8ArrayReader(verified));
    }
  } finally {
    await reader.close();
  }
  if (!["[content_types].xml", "_rels/.rels", "word/document.xml"].every((name) => names.has(name))) {
    throw new Error("The ZIP is missing required parts of a .docx document.");
  }
  const packed = await writer.close();
  const result = await mammoth.convertToHtml({ arrayBuffer: new Uint8Array(packed).buffer }, {
    externalFileAccess: false,
    includeEmbeddedStyleMap: false,
    ignoreEmptyParagraphs: false,
    convertImage: mammoth.images.imgElement(async () => {
      warnings.add("Images, embedded files, and other binary objects were omitted.");
      return { src: "" };
    }),
  });
  const sanitized = sanitizeWordHtml(result.value);
  if (sanitized.omitted || result.messages.length) {
    warnings.add("Some imported formatting or objects could not be carried into the editor.");
  }
  return { html: sanitized.html, warnings: [...warnings] };
}
