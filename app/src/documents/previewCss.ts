import { generate, parse, walk } from "css-tree";
import type { CssNode } from "css-tree";

const properties = new Set(("display position inset inset-block inset-inline top right bottom left z-index overflow overflow-x overflow-y visibility box-sizing " +
  "width min-width max-width height min-height max-height aspect-ratio margin margin-top margin-right margin-bottom margin-left margin-inline margin-block " +
  "padding padding-top padding-right padding-bottom padding-left padding-inline padding-block gap row-gap column-gap " +
  "flex flex-direction flex-wrap flex-grow flex-shrink flex-basis align-items align-self align-content justify-content justify-items justify-self order " +
  "grid grid-template-columns grid-template-rows grid-template-areas grid-column grid-row grid-area grid-auto-flow grid-auto-columns grid-auto-rows " +
  "color background background-color background-image background-size background-position background-repeat background-clip opacity " +
  "border border-width border-style border-color border-radius border-top border-right border-bottom border-left outline outline-offset box-shadow " +
  "font font-family font-size font-style font-weight line-height letter-spacing word-spacing text-align text-transform text-decoration text-shadow text-indent " +
  "white-space overflow-wrap word-break text-overflow vertical-align list-style list-style-type list-style-position border-collapse border-spacing table-layout " +
  "transform transform-origin transition transition-property transition-duration transition-timing-function cursor user-select content isolation").split(/\s+/));
const functions = new Set("var calc min max clamp rgb rgba hsl hsla hwb lab lch oklab oklch color color-mix light-dark linear-gradient radial-gradient conic-gradient repeating-linear-gradient repeating-radial-gradient repeat minmax fit-content translate translatex translatey translate3d scale scalex scaley rotate skew skewx skewy matrix cubic-bezier steps".split(" "));

function safeValue(value: CssNode) {
  let safe = true;
  walk(value, (node) => {
    if (node.type === "Url" || node.type === "Raw"
      || (node.type === "Function" && !functions.has(node.name.toLowerCase()))) safe = false;
  });
  return safe;
}
export function previewCss(source: string, inline = false) {
  if (source.length > 256 * 1024) throw new Error("Preview CSS is too large.");
  const ast = parse(source, { context: inline ? "declarationList" : "stylesheet", parseCustomProperty: true });
  let nodes = 0;
  walk(ast, (node, item, list) => {
    if (++nodes > 12_000) throw new Error("Preview CSS is too complex.");
    const remove = node.type === "Raw" || (node.type === "Atrule" && node.name.toLowerCase() !== "media")
      || (node.type === "Atrule" && (!node.block || (node.prelude && !safeValue(node.prelude))))
      || (node.type === "Rule" && node.prelude.type === "Raw")
      || (node.type === "Declaration" && (!(properties.has(node.property.toLowerCase())
        || /^--[a-zA-Z][\w-]{0,63}$/.test(node.property)) || !safeValue(node.value)));
    if (remove && item && list) { list.remove(item); return walk.skip; }
  });
  return generate(ast).replace(/</g, "\\3c ");
}
