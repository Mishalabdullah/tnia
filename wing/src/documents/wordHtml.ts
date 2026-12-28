import { defaultTreeAdapter as tree, parseFragment } from "parse5";
import type { DefaultTreeAdapterTypes } from "parse5";

const inline = new Set(["strong", "b", "em", "i", "br"]);
const blocks = new Set(["p", "h1", "h2", "h3", "ul", "ol", "li", "table", "thead", "tbody", "tfoot", "tr", "td", "th"]);
const omitContents = new Set(["script", "style", "template", "iframe", "object", "embed", "noscript", "head"]);
const maxMarkup = 1024 * 1024;

export function sanitizeWordHtml(source: string) {
  if (source.length > maxMarkup || new TextEncoder().encode(source).byteLength > maxMarkup) {
    throw new Error("Formatted content is too large for the Word editor.");
  }
  let omitted = false;
  let nodes = 0;

  function render(node: DefaultTreeAdapterTypes.ChildNode, depth: number): string {
    if (++nodes > 16_000 || depth > 32) throw new Error("Formatted content is too complex for the Word editor.");
    if (tree.isTextNode(node)) return node.value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    if (!tree.isElementNode(node)) return "";
    if (node.namespaceURI !== "http://www.w3.org/1999/xhtml" || omitContents.has(node.tagName)) {
      omitted = true;
      return "";
    }
    const attributes: string[] = [];
    for (const { name, value, namespace } of node.attrs) {
      if (!namespace && node.tagName === "ol" && name === "start" && /^[1-9]\d{0,3}$/.test(value)) {
        attributes.push(` start="${value}"`);
      } else if (!namespace && (node.tagName === "td" || node.tagName === "th")
        && (name === "colspan" || name === "rowspan") && /^[1-9]\d?$/.test(value)
        && Number(value) <= (name === "colspan" ? 32 : 64)) {
        attributes.push(` ${name}="${value}"`);
      } else {
        omitted = true;
      }
    }
    const children = node.childNodes.map((child) => render(child, depth + 1)).join("");
    if (node.tagName === "br") return "<br>";
    if (blocks.has(node.tagName) || inline.has(node.tagName)) {
      return `<${node.tagName}${attributes.join("")}>${children}</${node.tagName}>`;
    }
    omitted = true;
    if (/^h[4-6]$/.test(node.tagName)) return `<h3>${children}</h3>`;
    if (node.tagName === "blockquote" || node.tagName === "div") return `<div>${children}</div>`;
    return children;
  }

  const html = parseFragment(source).childNodes.map((node) => render(node, 0)).join("");
  return { html, omitted };
}
