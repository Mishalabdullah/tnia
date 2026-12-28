import type { WordBody } from "./wordModel";

export type WordWork = { kind: "import"; bytes: ArrayBuffer } | { kind: "export"; body: WordBody; title: string };
export type WordWorkResult =
  | { kind: "imported"; html: string; warnings: string[] }
  | { kind: "exported"; bytes: ArrayBuffer }
  | { kind: "failed"; message: string };

export function runWordWorker(job: WordWork, signal: AbortSignal): Promise<WordWorkResult> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./wordWorker.ts", import.meta.url), { type: "module" });
    const timeout = setTimeout(() => fail(new Error("The Word conversion took too long.")), 15_000);
    const cancel = () => fail(signal.reason);
    function cleanUp() {
      clearTimeout(timeout);
      signal.removeEventListener("abort", cancel);
      worker.terminate();
    }
    function fail(error: unknown) {
      cleanUp();
      reject(error);
    }
    signal.addEventListener("abort", cancel, { once: true });
    worker.onerror = () => fail(new Error("The Word conversion worker could not run."));
    worker.onmessageerror = () => fail(new Error("The Word conversion worker returned an unreadable result."));
    worker.onmessage = (event: MessageEvent<WordWorkResult>) => {
      cleanUp();
      if (event.data.kind === "failed") reject(new Error(event.data.message));
      else resolve(event.data);
    };
    try {
      worker.postMessage(job, job.kind === "import" ? [job.bytes] : []);
    } catch (error) {
      fail(error);
    }
  });
}
