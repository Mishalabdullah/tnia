export type MemoryExportEntry = {
  id: number;
  key: string;
  text: string;
  kind: "core" | "memory";
};

export const memoryExportVersion = 1;
export const memoryExportFileName = "wing-memories.json";

export function serializeMemoryExport(entries: readonly MemoryExportEntry[]) {
  return `${JSON.stringify({
    version: memoryExportVersion,
    memories: entries.map(({ id, key, text, kind }) => ({ id, key, text, kind })),
  }, null, 2)}\n`;
}

export function downloadMemoryExport(contents: string) {
  const url = URL.createObjectURL(new Blob([contents], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = memoryExportFileName;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
