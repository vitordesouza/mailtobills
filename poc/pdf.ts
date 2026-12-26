import { createHash } from "node:crypto";
import { readFileSync, realpathSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createCanvas } from "@napi-rs/canvas";
import {
  getDocument,
  type PDFPageProxy,
} from "pdfjs-dist/legacy/build/pdf.mjs";

const base = dirname(
  fileURLToPath(import.meta.resolve("pdfjs-dist/package.json")),
);

export function corpus(): string {
  process.umask(0o077);
  const root = realpathSync(
    process.env.MTB_CORPUS ??
      join(process.env.HOME!, ".local/share/mailtobills-rebuild"),
  );
  const repo = realpathSync(fileURLToPath(new URL("..", import.meta.url)));
  if (root === repo || root.startsWith(repo + "/"))
    throw Error("Keep the corpus outside the project");
  return root;
}
export function readPDF(root: string, file: string): Buffer {
  if (!/^[a-f0-9]{64}\.pdf$/.test(file)) throw Error("Invalid PDF reference");
  const input = readFileSync(join(root, "pdf", file));
  if (createHash("sha256").update(input).digest("hex") + ".pdf" !== file)
    throw Error("Content mismatch");
  return input;
}

export function openPDF(root: string, file: string) {
  const input = readPDF(root, file);
  return getDocument({
    data: new Uint8Array(input),
    verbosity: 0,
    standardFontDataUrl: base + "/standard_fonts/",
    cMapUrl: base + "/cmaps/",
    cMapPacked: true,
    wasmUrl: base + "/wasm/",
    useWorkerFetch: false,
    enableXfa: false,
  });
}

export async function pageText(page: PDFPageProxy): Promise<string> {
  const content = await page.getTextContent();
  return content.items
    .map((item) => ("str" in item ? item.str + (item.hasEOL ? "\n" : " ") : ""))
    .join("");
}

export async function renderPage(page: PDFPageProxy, dpi: number) {
  const text = await pageText(page);
  const viewport = page.getViewport({ scale: dpi / 72 });
  if (viewport.width * viewport.height > 12e6) throw Error("Canvas limit");
  const canvas = createCanvas(
    Math.ceil(viewport.width),
    Math.ceil(viewport.height),
  );
  const context = canvas.getContext("2d");
  await page.render({
    canvas: canvas as unknown as HTMLCanvasElement,
    canvasContext: context as unknown as CanvasRenderingContext2D,
    viewport,
  }).promise;
  page.cleanup();
  return { canvas, context, text };
}
