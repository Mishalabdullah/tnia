import { defaultTreeAdapter as tree, parse } from "parse5";
import type { DefaultTreeAdapterTypes } from "parse5";
import { htmlProblem } from "./types";
import { previewCss } from "./previewCss";

const elements = new Set([
  "main", "article", "section", "header", "footer", "aside", "nav", "div", "span",
  "h1", "h2", "h3", "h4", "h5", "h6", "p", "hr", "br", "pre", "code", "kbd", "samp",
  "b", "em", "strong", "i", "u", "s", "del", "ins", "small", "mark", "sub", "sup",
  "blockquote", "ul", "ol", "li", "dl", "dt", "dd", "details", "summary",
  "figure", "figcaption", "table", "caption", "thead", "tbody", "tfoot", "tr", "th", "td",
  "a", "button",
]);
const voidElements = new Set(["hr", "br"]);
const hiddenSubtrees = new Set(["script", "template", "iframe", "object", "embed"]);
const alignedElements = new Set(["div", "p", "h1", "h2", "h3", "h4", "h5", "h6", "td", "th"]);
const htmlNamespace = "http://www.w3.org/1999/xhtml";

function escapeText(text: string) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function safeAttributes(node: DefaultTreeAdapterTypes.Element) {
  const values = new Map(node.attrs.filter(({ namespace }) => !namespace).map(({ name, value }) => [name, value]));
  const attributes: string[] = [];
  const escapeAttribute = (text: string) => escapeText(text).replace(/"/g, "&quot;");
  for (const name of ["class", "id"]) {
    const value = values.get(name);
    if (value && value.length <= 2048 && !/[\p{Cc}]/u.test(value)) attributes.push(` ${name}="${escapeAttribute(value)}"`);
  }
  const css = values.get("style");
  if (css) {
    try { attributes.push(` style="${escapeAttribute(previewCss(css, true))}"`); } catch { /* Invalid CSS is omitted, not executed. */ }
  }
  if (node.tagName === "button") attributes.push(' type="button"');
  const direction = values.get("dir");
  if (direction === "ltr" || direction === "rtl" || direction === "auto") attributes.push(` dir="${direction}"`);
  if (node.tagName === "td" || node.tagName === "th") {
    for (const name of ["colspan", "rowspan"]) {
      const value = values.get(name);
      if (value && /^[1-9][0-9]?$/.test(value)) attributes.push(` ${name}="${value}"`);
    }
  }
  if (node.tagName === "ol") {
    const start = values.get("start");
    if (start && /^-?[0-9]{1,5}$/.test(start)) attributes.push(` start="${start}"`);
  }
  if (alignedElements.has(node.tagName)) {
    const style = values.get("style");
    // Translate one harmless property into a built-in presentation hint; never emit authored CSS.
    const alignment = style?.match(/(?:^|;)\s*text-align\s*:\s*(left|right|center|justify)\s*(?:;|$)/i)?.[1]?.toLowerCase()
      ?? values.get("align");
    if (alignment && /^(left|right|center|justify)$/.test(alignment)) attributes.push(` align="${alignment}"`);
  }
  return attributes.join("");
}

export function buildHtmlPreview(source: string) {
  const problem = htmlProblem(source);
  if (problem) throw new Error(problem);
  const document = parse(source);
  const html = document.childNodes.find((node) => tree.isElementNode(node) && node.tagName === "html");
  const body = html && tree.isElementNode(html)
    ? html.childNodes.find((node) => tree.isElementNode(node) && node.tagName === "body")
    : undefined;
  const head = html && tree.isElementNode(html)
    ? html.childNodes.find((node) => tree.isElementNode(node) && node.tagName === "head") : undefined;
  let nodes = 0;

  function render(node: DefaultTreeAdapterTypes.ChildNode, depth: number): string {
    if (++nodes > 5000 || depth > 48) throw new Error("This HTML is too complex for the static preview.");
    if (tree.isTextNode(node)) return escapeText(node.value);
    if (!tree.isElementNode(node) || node.namespaceURI !== htmlNamespace || hiddenSubtrees.has(node.tagName)) return "";
    if (node.tagName === "style") {
      const source = node.childNodes.filter(tree.isTextNode).map((node) => node.value).join("");
      try { return `<style>${previewCss(source)}</style>`; } catch { return ""; }
    }
    const children = node.childNodes.map((child) => render(child, depth + 1)).join("");
    if (!elements.has(node.tagName)) return children;
    const opening = `<${node.tagName}${safeAttributes(node)}>`;
    return voidElements.has(node.tagName) ? opening : `${opening}${children}</${node.tagName}>`;
  }

  const content = body && tree.isElementNode(body) ? body.childNodes.map((child) => render(child, 0)).join("") : "";
  const styles = head && tree.isElementNode(head) ? head.childNodes
    .filter((node) => tree.isElementNode(node) && node.tagName === "style").map((node) => render(node, 0)).join("") : "";
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>Styled HTML preview</title>${styles}</head><body${body && tree.isElementNode(body) ? safeAttributes(body) : ""}>${content}</body></html>`;
}
