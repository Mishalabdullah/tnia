import { isLocalId } from "../localId";

export const maxPdfBytes = 50_000_000;
export const maxPdfJsonBytes = 1024 * 1024;
export type PdfPage = { viewBox: [number, number, number, number]; rotation: 0 | 90 | 180 | 270; userUnit: number };
export type PdfContent = {
  kind: "pdf"; schemaVersion: 1;
  original: { assetId: string; sha256: string; byteLength: number };
  pages: PdfPage[];
};
const invalid = () => new Error("The PDF metadata is invalid or exceeds supported limits.");
function object(value: unknown, keys: string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || Object.keys(value).some((key) => !keys.includes(key))) throw invalid();
  return Object.fromEntries(Object.entries(value));
}
function numbers(value: unknown, length: number): number[] {
  if (!Array.isArray(value) || value.length !== length
    || !value.every((part: unknown): part is number => typeof part === "number" && Number.isFinite(part))) throw invalid();
  return value;
}
export function decodePdfPages(value: unknown): PdfPage[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 500) throw new Error("PDF documents must have 1–500 pages.");
  return value.map((item: unknown) => {
    const page = object(item, ["viewBox", "rotation", "userUnit"]);
    const [x1, y1, x2, y2] = numbers(page.viewBox, 4);
    const { rotation, userUnit } = page;
    if ((rotation !== 0 && rotation !== 90 && rotation !== 180 && rotation !== 270)
      || typeof userUnit !== "number" || !Number.isFinite(userUnit) || userUnit <= 0
      || x2 <= x1 || y2 <= y1 || (x2 - x1) * userUnit <= 0 || (y2 - y1) * userUnit <= 0
      || (x2 - x1) * userUnit > 100_000 || (y2 - y1) * userUnit > 100_000) throw invalid();
    return { viewBox: [x1, y1, x2, y2], rotation, userUnit };
  });
}
export function decodePdfContent(value: unknown): PdfContent {
  const data = object(value, ["kind", "schemaVersion", "original", "pages"]);
  const original = object(data.original, ["assetId", "sha256", "byteLength"]);
  if (data.kind !== "pdf" || data.schemaVersion !== 1 || !isLocalId(original.assetId)
    || typeof original.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(original.sha256)
    || typeof original.byteLength !== "number" || !Number.isInteger(original.byteLength)
    || original.byteLength < 5 || original.byteLength > maxPdfBytes) throw invalid();
  const pages = decodePdfPages(data.pages);
  const result: PdfContent = { kind: "pdf", schemaVersion: 1,
    original: { assetId: original.assetId, sha256: original.sha256, byteLength: original.byteLength }, pages };
  if (new TextEncoder().encode(JSON.stringify(result)).byteLength > maxPdfJsonBytes) throw invalid();
  return result;
}
