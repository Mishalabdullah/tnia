import MarkdownIt from "markdown-it";
import katex from "katex";
import "katex/dist/katex.min.css";

const markdown = new MarkdownIt({ html: false }).disable("image");
// Read TeX delimiters before Markdown consumes backslash escapes.
markdown.inline.ruler.before("escape", "math", (state, silent) => {
  const { src, pos, posMax } = state;
  const start = src.slice(pos, pos + 2);
  const close = start === "\\[" ? "\\]" : start === "\\(" ? "\\)"
    : start === "$$" ? "$$" : src[pos] === "$" ? "$" : "";
  if (!close) return false;
  const body = pos + close.length;
  if (close === "$" && /\s/.test(src[body])) return false;
  let end = src.indexOf(close, body);
  while (end >= 0 && src[end - 1] === "\\") end = src.indexOf(close, end + close.length);
  if (end <= body || end + close.length > posMax) return false;
  if (close === "$" && (/\s/.test(src[end - 1]) || /\d/.test(src[end + 1]))) return false;
  if (!silent) {
    const token = state.push("math", "", 0);
    token.content = src.slice(body, end);
    token.markup = close;
  }
  state.pos = end + close.length;
  return true;
});
markdown.renderer.rules.math = (tokens, index) => {
  const { content, markup } = tokens[index];
  return katex.renderToString(content, {
    displayMode: markup === "\\]" || markup === "$$",
    throwOnError: false, trust: false, maxSize: 10, maxExpand: 500,
  });
};
markdown.validateLink = (url) => /^https?:\/\//i.test(url);
markdown.renderer.rules.link_open = (tokens, index, options, _env, renderer) => {
  tokens[index].attrSet("target", "_blank");
  tokens[index].attrSet("rel", "noopener noreferrer");
  return renderer.renderToken(tokens, index, options);
};
markdown.renderer.rules.table_open = (tokens, index, options, _env, renderer) =>
  `<div class="markdown-table-scroll" role="region" aria-label="Scrollable table" tabindex="0">${renderer.renderToken(tokens, index, options)}`;
markdown.renderer.rules.table_close = (tokens, index, options, _env, renderer) =>
  `${renderer.renderToken(tokens, index, options)}</div>`;

function scrollTable(event: KeyboardEvent) {
  if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
  const tableRegion = event.target;
  if (!(tableRegion instanceof HTMLElement) || !tableRegion.classList.contains("markdown-table-scroll")
    || tableRegion.scrollWidth <= tableRegion.clientWidth) return;
  event.preventDefault();
  tableRegion.scrollLeft += event.key === "ArrowRight" ? 48 : -48;
}

export function renderMarkdown(text: string) {
  return markdown.render(text);
}

export default function ChatMarkdown(props: { text: string }) {
  return <div class="message-text chat-markdown" innerHTML={renderMarkdown(props.text)} onKeyDown={scrollTable} />;
}
