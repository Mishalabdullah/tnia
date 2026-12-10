import { getDocument, PDFWorker } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.mjs?url";
import { decodePdfPages, maxPdfBytes } from "./pdfModel";

export async function openPdf(bytes: Uint8Array<ArrayBuffer>, signal: AbortSignal) {
  signal.throwIfAborted();
  if (bytes.byteLength > maxPdfBytes || new TextDecoder().decode(bytes.subarray(0, 5)) !== "%PDF-") {
    throw new Error("Choose a valid PDF of 50 MB or smaller.");
  }
  // An explicit port has no fake-worker fallback and never creates a blob/CDN worker.
  const port = new Worker(workerUrl, { type: "module", name: "tnia-pdf" });
  const worker = PDFWorker.create({ port });
  const base = new URL(`${import.meta.env.BASE_URL}pdf-resources/`, location.href).href;
  const options = {
    data: bytes.slice(), worker, isEvalSupported: false, enableXfa: false,
    disableFontFace: true, useSystemFonts: true, stopAtErrors: true,
    maxImageSize: 16_777_216, canvasMaxAreaInBytes: 67_108_864,
    cMapUrl: `${base}cmaps/`, cMapPacked: true, standardFontDataUrl: `${base}standard_fonts/`,
    wasmUrl: `${base}wasm/`, useWorkerFetch: true,
  };
  const task = getDocument(options);
  let closed = false;
  let rejectAbort = () => {};
  const close = async () => {
    if (closed) return;
    closed = true;
    signal.removeEventListener("abort", abort);
    signal.removeEventListener("abort", rejectAbort);
    let limit: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([task.destroy().catch(() => {}), new Promise<void>((resolve) => { limit = setTimeout(resolve, 250); })]);
    } finally { clearTimeout(limit); worker.destroy(); port.terminate(); }
  };
  const abort = () => { rejectAbort(); void close(); };
  signal.addEventListener("abort", abort, { once: true });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const interrupted = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error("PDF parsing took too long. The worker was stopped."));
      void close();
    }, 20_000);
    task.onPassword = () => {
      reject(new Error("Password-protected PDFs are not supported."));
      void close();
    };
    rejectAbort = () => reject(signal.reason);
    signal.addEventListener("abort", rejectAbort, { once: true });
  });
  try {
    const result = await Promise.race([interrupted, (async () => {
      const pdf = await task.promise;
      if (pdf.numPages < 1 || pdf.numPages > 500) throw new Error("PDF documents must have 1–500 pages.");
      const pages = [];
      for (let index = 1; index <= pdf.numPages; index++) {
        signal.throwIfAborted();
        const page = await pdf.getPage(index);
        pages.push({ viewBox: page.view, rotation: page.rotate, userUnit: page.userUnit });
      }
      return { pdf, pages: decodePdfPages(pages), close };
    })()]);
    return result;
  } catch (error) {
    await close();
    throw error;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", rejectAbort);
  }
}

export async function importPdf(file: File, id: string, title: string, signal: AbortSignal) {
  if (file.size > maxPdfBytes) throw new Error("PDF files must be 50 MB or smaller.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const handle = await openPdf(bytes, signal);
  try {
    const manifest = new TextEncoder().encode(JSON.stringify({ id, title, pages: handle.pages }));
    const envelope = new Uint8Array(4 + manifest.byteLength + bytes.byteLength);
    new DataView(envelope.buffer).setUint32(0, manifest.byteLength, true);
    envelope.set(manifest, 4);
    envelope.set(bytes, 4 + manifest.byteLength);
    signal.throwIfAborted();
    return envelope.buffer;
  } finally { await handle.close(); }
}
