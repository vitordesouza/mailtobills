import { corpus, openPDF, renderPage } from "./pdf.ts";
import { readFileSync, readdirSync, writeFileSync, renameSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { prepareZXingModule, readBarcodes } from "zxing-wasm/reader";
import { evidence, uniqueFiscal } from "./fields.ts";

const root = corpus();
const wasm = readFileSync(
  fileURLToPath(import.meta.resolve("zxing-wasm/reader/zxing_reader.wasm")),
);
await prepareZXingModule({
  overrides: { wasmBinary: new Uint8Array(wasm).buffer },
  fireImmediately: true,
});
const files = readdirSync(join(root, "pdf"))
  .filter((f) => /^[a-f0-9]{64}\.pdf$/.test(f))
  .sort();
if (!files.length) throw Error("Expected pdf/<sha256>.pdf inside MTB_CORPUS");
async function analyze(file: string) {
  const task = openPDF(root, file);
  try {
    const doc = await task.promise;
    if (doc.numPages > 50) throw Error("Page limit");
    const codes: string[] = [],
      texts: string[] = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const { canvas, context, text } = await renderPage(page, 180);
      texts.push(text);
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
      const symbols = await readBarcodes(pixels as unknown as ImageData, {
        formats: ["QRCode"],
      });
      for (const qr of symbols) codes.push(qr.text);
      canvas.width = 1;
    }
    const text = texts.join("\n");
    const facts = uniqueFiscal(codes);
    return {
      pages: doc.numPages,
      chars: text.replace(/\s/g, "").length,
      qrCount: codes.length,
      fiscal: facts,
      inText: facts.length === 1 ? evidence(text, facts[0]) : null,
    };
  } finally {
    await task.destroy();
  }
}
const results = [];
for (const name of files) {
  const sha256 = name.slice(0, -4);
  try {
    results.push({ sha256, ...(await analyze(name)) });
  } catch (error) {
    results.push({
      sha256,
      error: error instanceof Error ? error.name : "unknown",
    });
  }
}
const complete = results.filter((item) => "pages" in item);
const summary = {
  documents: files.length,
  errors: files.length - complete.length,
  pages: complete.reduce((n, r) => n + r.pages, 0),
  text: complete.filter((r) => r.chars >= 120).length,
  withQR: complete.filter((r) => r.qrCount).length,
  singleFiscal: complete.filter((r) => r.fiscal.length === 1).length,
  multipleFiscal: complete.filter((r) => r.fiscal.length > 1).length,
  amountAlsoPresent: complete.filter((r) => r.inText?.total).length,
  allFourPresent: complete.filter(
    (r) => r.inText && Object.values(r.inText).every(Boolean),
  ).length,
};
const out = join(root, "baseline.jsonl");
writeFileSync(
  out + ".tmp",
  results.map((r) => JSON.stringify(r)).join("\n") + "\n",
  { mode: 0o600 },
);
renameSync(out + ".tmp", out);
console.log(summary);
if (summary.errors) process.exitCode = 1;
