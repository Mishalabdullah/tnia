import { importWordArchive } from "./wordArchive";
import { exportWordPackage } from "./wordPackage";
import type { WordWork, WordWorkResult } from "./wordWorkerClient";

function report(result: WordWorkResult) {
  postMessage(result, { transfer: result.kind === "exported" ? [result.bytes] : [] });
}

addEventListener("message", async (event: MessageEvent<WordWork>) => {
  const job = event.data;
  try {
    if (job.kind === "import") {
      const converted = await importWordArchive(job.bytes);
      report({ kind: "imported", ...converted });
    } else {
      report({ kind: "exported", bytes: await exportWordPackage(job.body, job.title) });
    }
  } catch (error) {
    report({
      kind: "failed",
      message: error instanceof Error ? error.message : "The Word document could not be converted.",
    });
  }
});
