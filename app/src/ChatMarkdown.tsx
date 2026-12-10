import MarkdownIt from "markdown-it";

const markdown = new MarkdownIt({ html: false }).disable("image");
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

export default function ChatMarkdown(props: { text: string }) {
  return <div class="message-text chat-markdown" innerHTML={markdown.render(props.text)} onKeyDown={scrollTable} />;
}
