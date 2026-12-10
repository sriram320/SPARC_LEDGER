/**
 * WEB text extraction — Tesseract.js running inside the browser (WebAssembly).
 * Loaded on first use from the jsDelivr CDN, so it adds nothing to the app
 * bundle; the bill image never leaves the device for OCR.
 */
import type { CapturedImage } from './capture';

const TESSERACT_SRC = 'https://cdn.jsdelivr.net/npm/tesseract.js@7/dist/tesseract.min.js';

type Worker = { recognize(image: string): Promise<{ data: { text?: string } }> };
type TesseractGlobal = { createWorker(lang: string): Promise<Worker> };
type BrowserGlobals = {
  Tesseract?: TesseractGlobal;
  document?: {
    createElement(tag: string): { src: string; async: boolean; onload: () => void; onerror: () => void };
    head: { appendChild(el: unknown): void };
  };
};
const g = globalThis as unknown as BrowserGlobals;

export const OCR_ENGINE = 'Tesseract.js (runs in your browser)';

let scriptPromise: Promise<TesseractGlobal> | null = null;
let workerPromise: Promise<Worker> | null = null;

function loadTesseract(): Promise<TesseractGlobal> {
  if (g.Tesseract) return Promise.resolve(g.Tesseract);
  if (!g.document) return Promise.reject(new Error('Text extraction needs a browser.'));
  scriptPromise ??= new Promise<TesseractGlobal>((resolve, reject) => {
    const s = g.document!.createElement('script');
    s.src = TESSERACT_SRC;
    s.async = true;
    s.onload = () => (g.Tesseract ? resolve(g.Tesseract) : reject(new Error('Text engine failed to load.')));
    s.onerror = () => {
      scriptPromise = null;
      reject(new Error('Could not download the text engine — check your internet connection.'));
    };
    g.document!.head.appendChild(s);
  });
  return scriptPromise;
}

export async function extractText(img: CapturedImage): Promise<string> {
  const T = await loadTesseract();
  workerPromise ??= T.createWorker('eng').catch((e: unknown) => {
    workerPromise = null;
    throw e;
  });
  const worker = await workerPromise;
  const src = img.base64 ? `data:image/jpeg;base64,${img.base64}` : img.uri;
  const result = await worker.recognize(src);
  return (result.data.text ?? '').trim();
}
