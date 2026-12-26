import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { archive, type Entry } from "./archive.ts";
import { rows, model } from "./gemini.ts";
import { checkedBatch, digest, version } from "./holdout.ts";
import { usage } from "./measure.ts";
import { writeReview } from "./review.ts";
import { inspectPrediction, score, type Reference } from "./score.ts";

function snapshot(path: string, data: string) {
  if (!existsSync(path)) writeFileSync(path, data, { flag: "wx", mode: 0o400 });
  else if (readFileSync(path, "utf8") !== data)
    throw Error(
      "As previsões do teste já estavam fechadas e diferem das atuais.",
    );
}
function validate(entries: Entry[], reference: Reference[]) {
  const refs = new Map(reference.map((row) => [row.sha256, row.documents]));
  if (
    entries.length !== reference.length ||
    refs.size !== reference.length ||
    entries.some((e) => !Array.isArray(refs.get(e.sha256)))
  )
    throw Error("Referência incompleta ou duplicada.");
  return refs;
}

const { root, plan, seal } = checkedBatch();
const paths = plan.map((r) => join(root, model, r.sha256 + ".json"));
if (!paths.every((path) => existsSync(path)))
  throw Error("Lote ainda incompleto. Não pontuar um subconjunto.");
const entries = await archive(root);
if (entries.some((e) => e.source === "pending" || e.error))
  throw Error("Leitura por concluir.");
const predictions = join(root, "predictions.jsonl");
snapshot(
  predictions,
  entries
    .map(({ sha256, source, records, notes }) =>
      JSON.stringify({ sha256, source, records, notes }),
    )
    .join("\n") + "\n",
);
snapshot(
  join(root, "run.json"),
  JSON.stringify(
    {
      version,
      model,
      reference: seal.reference,
      split: seal.split,
      inputs: digest(join(root, "baseline.jsonl")),
      responses: paths.map(digest),
      predictions: digest(predictions),
    },
    null,
    2,
  ) + "\n",
);

// Only join the reference once predictions have been saved and sealed.
const refs = validate(entries, rows<Reference>(join(root, "reference.jsonl")));
const pairs = (subset: Entry[], raw = false) =>
  subset.map((d) => ({
    expected: refs.get(d.sha256)!,
    found: raw ? d.result!.documents : d.records,
  }));
const qr = entries.filter((d) => d.source === "qr");
const fallback = entries.filter((d) => d.source === "gemini");
const checked = pairs(entries);
const audits = new Map(
  entries.map(({ sha256 }, i) => [sha256, inspectPrediction(checked[i])]),
);
const report = {
  version,
  model,
  pages: entries.reduce((n, d) => n + d.pages, 0),
  usage: usage(entries),
  all: score(checked),
  qr: score(pairs(qr)),
  fallback: score(pairs(fallback)),
  beforeFilters: score(pairs(fallback, true)),
  // Diagnostic comparison only when every file also has a raw prediction.
  rawAll: entries.every((d) => d.result) ? score(pairs(entries, true)) : null,
};
writeFileSync(
  join(root, "metrics.json"),
  JSON.stringify(report, null, 2) + "\n",
  { mode: 0o600 },
);
writeReview(root, entries, audits);
console.log(JSON.stringify(report, null, 2));
