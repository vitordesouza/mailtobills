import { readFileSync, existsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseEnv } from "node:util";
import { fileURLToPath } from "node:url";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { prepareZXingModule, readBarcodes } from "zxing-wasm/reader";
import { renderPage, openPDF } from "../poc/pdf.ts";
import { uniqueFiscal } from "../poc/fields.ts";
import { printed, type Page } from "./printed.ts";
import { verify } from "./verify.ts";
import type { ResponseData } from "./gemini.ts";
import {
  Problem,
  hashOf,
  lisbonDate,
  validDay,
  type Archive,
} from "./store.ts";

export function cleanName(name: string) {
  return name.replace(/[/\\\x00-\x1F]/g, "_").slice(0, 240) || "documento.pdf";
}

export async function inspectPDF(pdf: Buffer) {
  if (pdf.length > 15 * 1024 * 1024)
    throw new Problem("O PDF excede 15 MB.", 413);
  if (!pdf.subarray(0, 5).equals(Buffer.from("%PDF-")))
    throw new Problem("Escolhe um PDF válido.");
  const task = getDocument({
    data: new Uint8Array(pdf),
    verbosity: 0,
    enableXfa: false,
  });
  let pages: number;
  try {
    const doc = await task.promise;
    pages = doc.numPages;
    if (!pages || pages > 50)
      throw new Problem("Escolhe um PDF com 1 a 50 páginas.");
    await doc.getPage(1);
  } catch (e) {
    throw e instanceof Problem
      ? e
      : new Problem(
          "Não foi possível abrir o PDF. Verifica se está protegido.",
        );
  } finally {
    await task.destroy();
  }
  return pages;
}

export async function upload(
  store: Archive,
  pdf: Buffer,
  name: string,
  received: string,
) {
  if (!validDay(received) || received > lisbonDate(new Date()))
    throw new Problem("Indica uma data de receção válida.");
  const pages = await inspectPDF(pdf);
  const hash = hashOf(pdf);
  const duplicate = store.db
    .prepare(
      "SELECT messages.id,received FROM messages, json_each(attachments) AS f WHERE json_extract(f.value,'$.hash')=? ORDER BY received DESC LIMIT 1",
    )
    .get(hash);
  if (duplicate) return { ...duplicate, hash, duplicate: true };
  const clean = cleanName(name);
  store.addFile(pdf, pages, null);
  return {
    ...store.addMessage(
      "upload:" + hash,
      received,
      "Importação manual",
      [{ name: clean, hash }],
      hash,
    ),
    hash,
    duplicate: false,
  };
}
export async function preview(store: Archive, hash: string, page: number) {
  const file = store.file(hash);
  if (!Number.isInteger(page) || page < 1 || page > file.pages)
    throw new Problem("Página inexistente.", 404);
  const task = openPDF(store.root, hash + ".pdf");
  try {
    const pdf = await task.promise;
    const sheet = await pdf.getPage(page);
    const { canvas } = await renderPage(
      sheet,
      Math.min(170, (1650 * 72) / sheet.getViewport({ scale: 1 }).width),
    );
    try {
      return canvas.toBuffer("image/jpeg", 90);
    } finally {
      canvas.width = 1;
    }
  } finally {
    await task.destroy();
  }
}

export function serverKey() {
  const path = join(homedir(), ".config/mailtobills-rebuild/gemini.env");
  if (
    !process.env.GEMINI_API_KEY?.trim() &&
    existsSync(path) &&
    statSync(path).mode & 0o077
  )
    return "";
  return (
    process.env.GEMINI_API_KEY?.trim() ||
    (existsSync(path) &&
      parseEnv(readFileSync(path, "utf8")).GEMINI_API_KEY?.trim()) ||
    ""
  );
}
async function evidence(root: string, hash: string) {
  const task = openPDF(root, hash + ".pdf");
  try {
    const doc = await task.promise;
    const codes: string[] = [],
      pages: Page[] = [];
    const wasm = readFileSync(
      fileURLToPath(import.meta.resolve("zxing-wasm/reader/zxing_reader.wasm")),
    );
    await prepareZXingModule({
      overrides: { wasmBinary: new Uint8Array(wasm).buffer },
      fireImmediately: true,
    });
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const { items } = await page.getTextContent();
      pages.push(
        items.flatMap((item) =>
          "str" in item && item.str.trim()
            ? [
                {
                  v: item.str.trim(),
                  x: item.transform[4],
                  y: item.transform[5],
                },
              ]
            : [],
        ),
      );
      const { canvas, context } = await renderPage(page, 180);
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
      canvas.width = 1;
      const symbols = await readBarcodes(pixels as unknown as ImageData, {
        formats: ["QRCode"],
      });
      for (const s of symbols) codes.push(s.text);
    }
    return { fiscal: uniqueFiscal(codes), ...printed(pages) };
  } catch {
    return { fiscal: [], unreadable: true };
  } finally {
    await task.destroy();
  }
}
const running = new Set<string>();
export async function analyze(
  store: Archive,
  hash: string,
  version: number,
  send: (pdf: Buffer) => Promise<ResponseData>,
) {
  const doc = store.file(hash);
  const job = store.root + ":" + hash;
  if (
    doc.version !== version ||
    doc.confirmed ||
    doc.reading ||
    running.has(job)
  )
    throw new Problem(
      "O PDF está em leitura ou já tem registos. Atualiza a coleção.",
      409,
    );
  running.add(job);
  try {
    const pdf = store.original(hash);
    const local = await evidence(store.root, hash);
    if (store.file(hash).version !== version)
      throw new Problem("O PDF mudou. Atualiza antes de continuar.", 409);
    let response: ResponseData;
    try {
      response = await send(pdf);
    } catch (e) {
      if (e instanceof Problem) throw e;
      throw new Problem(
        "A leitura pelo Gemini falhou. O PDF continua guardado. Podes tentar novamente.",
        502,
      );
    }
    store.saveReading(hash, version, {
      ...verify(response.documents, local),
      fiscal: local.fiscal,
    });
  } finally {
    running.delete(job);
  }
}
