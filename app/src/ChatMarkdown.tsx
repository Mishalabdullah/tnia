import MarkdownIt from "markdown-it";

const markdown = new MarkdownIt({ html: false }).disable("image");
markdown.validateLink = (url) => /^https?:\/\//i.test(url);
markdown.renderer.rules.link_open = (tokens, index, options, _env, renderer) => {
  tokens[index].attrSet("target", "_blank");
  tokens[index].attrSet("rel", "noopener noreferrer");
  return renderer.renderToken(tokens, index, options);
};

export default function ChatMarkdown(props: { text: string }) {
  return <div class="message-text chat-markdown" innerHTML={markdown.render(props.text)} />;
}
