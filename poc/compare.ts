import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { model, revision } from "../src/gemini.ts";
import { reconcile, type VerifiedEntry } from "./reconcile.ts";
import { output } from "./extract.ts";
import { rows } from "./gemini.ts";
import { digest } from "./holdout.ts";
import { usage, compare } from "./measure.ts";
import { corpus } from "./pdf.ts";
import { score, type Reference } from "./score.ts";

function align<T extends { sha256: string }>(docs: VerifiedEntry[], refs: T[]) {
  const map = new Map(refs.map((d) => [d.sha256, d]));
  if (
    map.size !== refs.length ||
    refs.length !== docs.length ||
    docs.some((d) => !map.has(d.sha256))
  )
    throw Error("Faltam referências ou há repetições.");
  return docs.map((doc) => ({ doc, ref: map.get(doc.sha256)! }));
}

function summary(docs: VerifiedEntry[]) {
  return {
    pdfs: docs.length,
    withRecords: docs.filter((d) => d.records.length).length,
    records: docs.flatMap((d) => d.records).length,
    review: docs.filter((d) => d.review).length,
    missingTotal: docs.filter((d) => d.records.some((r) => r.total === null))
      .length,
  };
}

const root = corpus();
const docs = await reconcile(root);
if (docs.some((d) => !d.result))
  throw Error("Faltam respostas do Gemini. Não pontuar um subconjunto.");
const known = docs.filter((d) => d.split === "test");
const dev = docs.filter((d) => d.split === "dev" && !d.fiscal.length);
const fiscal = docs.filter((d) => d.split === "dev" && d.fiscal.length);
const multiple = fiscal.filter((d) => d.fiscal.length > 1);

// Join annotations after extraction. These 50 originals have already been seen.
const directory = join(root, "holdout-v1");
const reference = join(directory, "reference.jsonl");
const seal = JSON.parse(readFileSync(join(directory, "seal.json"), "utf8"));
if (digest(reference) !== seal.reference)
  throw Error("A referência selada mudou.");
const pairs = align(known, rows<Reference>(reference));
type DevReference = Parameters<typeof compare>[0][number]["expected"];
const partial = align(
  dev,
  rows<DevReference>(join(root, "reference-dev.jsonl")),
);
const qrSummary = (docs: VerifiedEntry[]) => ({
  ...summary(docs),
  fiscalRecords: docs.flatMap((d) => d.fiscal).length,
  countMismatch: docs.filter((d) => d.records.length !== d.fiscal.length)
    .length,
});
const metrics = {
  model,
  revision,
  all: summary(docs),
  usage: usage(docs),
  known: {
    ...summary(known),
    raw: score(
      pairs.map(({ doc, ref }) => ({
        expected: ref.documents,
        found: doc.result!.documents,
      })),
    ),
    verified: score(
      pairs.map(({ doc, ref }) => ({
        expected: ref.documents,
        found: doc.records,
      })),
    ),
  },
  development: {
    ...summary(dev),
    raw: compare(
      partial.map(({ doc, ref }) => ({
        expected: ref,
        records: doc.result!.documents,
      })),
    ),
    verified: compare(
      partial.map(({ doc, ref }) => ({ expected: ref, records: doc.records })),
    ),
  },
  developmentQR: qrSummary(fiscal),
  multipleQR: qrSummary(multiple),
};
const report = JSON.stringify(metrics, null, 2);
writeFileSync(join(output(root), "metrics.json"), report + "\n", {
  mode: 0o600,
});
console.log(report);
