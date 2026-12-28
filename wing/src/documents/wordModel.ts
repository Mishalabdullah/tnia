export type WordMark = { type: "bold" | "italic" };
export type WordNode =
  | { type: "text"; text: string; marks?: WordMark[] }
  | { type: "hardBreak" }
  | { type: "heading"; attrs: { level: 1 | 2 | 3 }; content: WordNode[] }
  | { type: "orderedList"; attrs: { start: number }; content: WordNode[] }
  | { type: "tableHeader" | "tableCell"; attrs: { colspan: number; rowspan: number }; content: WordNode[] }
  | { type: "paragraph" | "bulletList" | "listItem" | "table" | "tableRow"; content: WordNode[] };

export type WordBody = { type: "doc"; content: WordNode[] };
export type WordContent = { kind: "word"; schemaVersion: 1; body: WordBody; warnings: string[] };
export const maxWordBytes = 512 * 1024;
export const maxDocxBytes = 8 * 1024 * 1024;

export function emptyWord(): WordContent {
  return { kind: "word", schemaVersion: 1, body: { type: "doc", content: [{ type: "paragraph", content: [] }] }, warnings: [] };
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const inline = ["text", "hardBreak"];
const blocks = ["paragraph", "heading", "orderedList", "bulletList", "table"];

export function decodeWordBody(value: unknown): WordBody {
  let remaining = 16_000;
  const invalid = () => new Error("The Word document contains invalid or unsupported editor content.");

  function children(data: unknown, allowed: string[], depth: number, optional = false): WordNode[] {
    if (optional && data === undefined) return [];
    if (!Array.isArray(data) || (!optional && data.length === 0) || data.length > remaining) throw invalid();
    return data.map((item: unknown) => {
      if (--remaining < 0 || depth > 32) throw new Error("The Word document is too complex to edit.");
      if (!record(item) || typeof item.type !== "string" || !allowed.includes(item.type)) throw invalid();
      const { type, content, attrs } = item;
      switch (type) {
        case "text": {
          if (typeof item.text !== "string" || !item.text || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\ud800-\udfff\ufffe\uffff]/u.test(item.text)) throw invalid();
          const marks: WordMark[] = [];
          if (item.marks !== undefined) {
            if (!Array.isArray(item.marks) || item.marks.length > 2) throw invalid();
            for (const mark of item.marks) {
              if (!record(mark) || (mark.type !== "bold" && mark.type !== "italic")) throw invalid();
              if (marks.some((existing) => existing.type === mark.type)) throw invalid();
              marks.push({ type: mark.type });
            }
          }
          return marks.length ? { type, text: item.text, marks } : { type, text: item.text };
        }
        case "hardBreak":
          return { type };
        case "heading": {
          const level = record(attrs) ? attrs.level : undefined;
          if (level !== 1 && level !== 2 && level !== 3) throw invalid();
          return { type, attrs: { level }, content: children(content, inline, depth + 1, true) };
        }
        case "paragraph":
          return { type, content: children(content, inline, depth + 1, true) };
        case "orderedList": {
          const start = record(attrs) ? attrs.start : undefined;
          if (!integerIn(start, 1, 9999)) throw invalid();
          return { type, attrs: { start }, content: children(content, ["listItem"], depth + 1) };
        }
        case "bulletList":
          return { type, content: children(content, ["listItem"], depth + 1) };
        case "listItem": {
          const items = children(content, blocks, depth + 1);
          if (items[0].type !== "paragraph") throw invalid();
          return { type, content: items };
        }
        case "table":
          return { type, content: children(content, ["tableRow"], depth + 1) };
        case "tableRow":
          return { type, content: children(content, ["tableCell", "tableHeader"], depth + 1) };
        case "tableCell":
        case "tableHeader": {
          if (!record(attrs) || !integerIn(attrs.colspan, 1, 32) || !integerIn(attrs.rowspan, 1, 64)) throw invalid();
          return { type, attrs: { colspan: attrs.colspan, rowspan: attrs.rowspan }, content: children(content, blocks, depth + 1) };
        }
        default:
          throw invalid();
      }
    });
  }

  if (!record(value) || value.type !== "doc") throw invalid();
  return { type: "doc", content: children(value.content, blocks, 0) };
}

function integerIn(value: unknown, low: number, high: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= low && value <= high;
}

export function decodeWordContent(value: Record<string, unknown>): WordContent {
  const warnings = value.warnings;
  if (value.schemaVersion !== 1 || !Array.isArray(warnings) || warnings.length > 12
    || !warnings.every((warning: unknown): warning is string =>
      typeof warning === "string" && Boolean(warning) && Array.from(warning).length <= 240 && !/\p{Cc}/u.test(warning))) {
    throw new Error("The saved Word version or import warnings are invalid.");
  }
  return { kind: "word", schemaVersion: 1, body: decodeWordBody(value.body), warnings };
}
