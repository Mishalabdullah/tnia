import { generateJSON } from "@tiptap/core";
import { StarterKit } from "@tiptap/starter-kit";
import { TableKit } from "@tiptap/extension-table";
import { decodeWordBody } from "./wordModel";

export const wordExtensions = [
  StarterKit.configure({
    heading: { levels: [1, 2, 3] },
    blockquote: false,
    code: false,
    codeBlock: false,
    horizontalRule: false,
    link: false,
    strike: false,
    underline: false,
    trailingNode: false,
  }),
  TableKit.configure({ table: { resizable: false } }),
];

// The caller admits and serializes HTML before the editor can parse it.
export function wordBodyFromSafeHtml(html: string) {
  return decodeWordBody(generateJSON(html.trim() || "<p></p>", wordExtensions));
}
