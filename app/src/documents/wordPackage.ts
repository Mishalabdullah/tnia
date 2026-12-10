import {
  AlignmentType, Document, HeadingLevel, LevelFormat, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType,
} from "docx";
import type { ILevelsOptions } from "docx";
import type { WordBody, WordNode } from "./wordModel";

const headings = { 1: HeadingLevel.HEADING_1, 2: HeadingLevel.HEADING_2, 3: HeadingLevel.HEADING_3 };

export function exportWordPackage(body: WordBody, title: string) {
  const numbering: { reference: string; levels: ILevelsOptions[] }[] = [];

  function runs(children: WordNode[]) {
    return children.flatMap((node) => {
      if (node.type === "hardBreak") return [new TextRun({ break: 1 })];
      if (node.type !== "text") return [];
      return [new TextRun({
        text: node.text,
        bold: node.marks?.some((mark) => mark.type === "bold"),
        italics: node.marks?.some((mark) => mark.type === "italic"),
      })];
    });
  }

  function blocks(nodes: WordNode[], depth = 0): (Paragraph | Table)[] {
    return nodes.flatMap((node): (Paragraph | Table)[] => {
      switch (node.type) {
        case "paragraph":
          return [new Paragraph({ children: runs(node.content) })];
        case "heading":
          return [new Paragraph({ heading: headings[node.attrs.level], children: runs(node.content) })];
        case "bulletList":
        case "orderedList": {
          const ordered = node.type === "orderedList";
          const reference = `tnia-list-${numbering.length}`;
          const left = 720 + depth * 360;
          numbering.push({
            reference,
            levels: [{
              level: 0, format: ordered ? LevelFormat.DECIMAL : LevelFormat.BULLET,
              text: ordered ? "%1." : "•", alignment: AlignmentType.LEFT, start: ordered ? node.attrs.start : 1,
              style: { paragraph: { indent: { left, hanging: 360 } } },
            }],
          });
          return node.content.flatMap((item) => {
            if (item.type !== "listItem") return [];
            const [first, ...rest] = item.content;
            if (first.type !== "paragraph") return [];
            return [
              new Paragraph({ children: runs(first.content), numbering: { reference, level: 0 } }),
              ...blocks(rest, depth + 1),
            ];
          });
        }
        case "table": {
          const rows = node.content.flatMap((row) => {
            if (row.type !== "tableRow") return [];
            const children = row.content.flatMap((cell) => {
              if (cell.type !== "tableCell" && cell.type !== "tableHeader") return [];
              const content = blocks(cell.content, depth);
              if (!(content[content.length - 1] instanceof Paragraph)) content.push(new Paragraph(""));
              return [new TableCell({ children: content, columnSpan: cell.attrs.colspan, rowSpan: cell.attrs.rowspan })];
            });
            const header = row.content.every((cell) => cell.type === "tableHeader");
            return [new TableRow({ ...(header && { tableHeader: true }), children })];
          });
          return [new Table({ rows, width: { size: 100, type: WidthType.PERCENTAGE } })];
        }
        default:
          return [];
      }
    });
  }

  const children = blocks(body.content);
  return Packer.toArrayBuffer(new Document({ title, numbering: { config: numbering }, sections: [{ children }] }));
}
