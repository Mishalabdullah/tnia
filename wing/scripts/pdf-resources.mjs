import { cpSync, mkdirSync } from "node:fs";
for (const folder of ["cmaps", "standard_fonts", "wasm"]) {
  mkdirSync(`public/pdf-resources/${folder}`, { recursive: true });
  cpSync(`node_modules/pdfjs-dist/${folder}`, `public/pdf-resources/${folder}`, { recursive: true });
}
