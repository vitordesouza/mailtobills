import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import Tesseract from "tesseract.js";
import { corpus, openPDF, renderPage } from "./pdf.ts";
import { wordRecall } from "./fields.ts";

const root = corpus();
const lines = readFileSync(join(root, "sources.jsonl"), "utf8")
  .trim()
  .split("\n");
const sources: { senderDomain: string; sha256: string }[] = lines.map((line) =>
  JSON.parse(line),
);
const selected = new Set<string>(
  readFileSync(join(root, "split.jsonl"), "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line).sha256),
);
const sample = new Map<string, string>();
for (const { senderDomain, sha256 } of sources.sort((a, b) =>
  a.sha256.localeCompare(b.sha256),
)) {
  if (selected.has(sha256) && !sample.has(senderDomain))
    sample.set(senderDomain, sha256);
}
if (!sample.size) throw Error("No matching sources");
const langPath = join(
  dirname(fileURLToPath(import.meta.resolve("@tesseract.js-data/por"))),
  "4.0.0",
);
const worker = await Tesseract.createWorker("por", 1, {
  langPath,
  cacheMethod: "none",
  gzip: true,
});
const scores: { sha256: string; recall: number }[] = [];
try {
  for (const sha256 of new Set(sample.values())) {
    const task = openPDF(root, sha256 + ".pdf");
    try {
      const doc = await task.promise;
      const { canvas, text } = await renderPage(await doc.getPage(1), 150);
      const result = await worker.recognize(canvas.toBuffer("image/png"));
      const recall = wordRecall(text, result.data.text);
      if (recall !== null) scores.push({ sha256, recall });
    } finally {
      await task.destroy();
    }
  }
} finally {
  await worker.terminate();
}
scores.sort((a, b) => a.recall - b.recall);
const n = scores.length;
if (!n) throw Error("No embedded reference text");
writeFileSync(
  join(root, "word-recall.jsonl"),
  scores.map((row) => JSON.stringify(row)).join("\n") + "\n",
  { mode: 0o600 },
);
console.log({
  pages: n,
  median:
    (scores[Math.floor(n / 2)].recall +
      scores[Math.floor((n - 1) / 2)].recall) /
    2,
  atLeast80: scores.filter((x) => x.recall >= 0.8).length,
});
