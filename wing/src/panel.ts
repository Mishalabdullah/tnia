import { renderMarkdown } from "./ChatMarkdown";

const body = document.body;
Object.assign(window, {
  renderReply(text: string) {
    body.innerHTML = renderMarkdown(text);
  },
});
new ResizeObserver(() => {
  const bridge = (window as Window & {
    webkit: { messageHandlers: { replyHeight: { postMessage(height: number): void } } };
  }).webkit.messageHandlers;
  bridge.replyHeight.postMessage(Math.ceil(body.getBoundingClientRect().height));
}).observe(body);
