import { join } from "node:path";
import { archive, type Entry } from "./archive.ts";
import { rows, type Extracted } from "./gemini.ts";
import { corpus } from "./pdf.ts";

type Reference = {
  sha256: string;
  count: 0 | 1;
  total?: string;
  issued?: string;
  number?: string;
};
type Score = { correct: number; wrong: number; missing: number };
const empty = (): Score => ({ correct: 0, wrong: 0, missing: 0 });

export function compare(
  pairs: { expected: Reference; records: Extracted[] }[],
) {
  const totals = {
    positive: 0,
    negative: 0,
    missed: 0,
    falsePositive: 0,
    extra: 0,
  };
  const fields = { total: empty(), issued: empty(), number: empty() };
  for (const { expected, records } of pairs) {
    if (expected.count === 0) {
      totals.negative++;
      if (records.length) totals.falsePositive++;
      continue;
    }
    totals.positive++;
    if (!records.length) totals.missed++;
    if (records.length > 1) totals.extra++;
    // Never pick the best of multiple predictions against the reference.
    for (const field of ["total", "issued", "number"] as const) {
      const value = expected[field];
      if (!value) continue;
      const actual = records.length === 1 ? records[0][field] : null;
      const normalized = (s: string) =>
        field === "number" ? s.replace(/\s/g, "") : s;
      if (!actual) fields[field].missing++;
      else if (normalized(actual) === normalized(value))
        fields[field].correct++;
      else fields[field].wrong++;
    }
  }
  return { ...totals, ...fields };
}

export function usage(entries: Entry[]) {
  let input = 0,
    output = 0,
    files = 0;
  for (const { result } of entries) {
    if (!result) continue;
    if (
      !Number.isSafeInteger(result.inputTokens) ||
      !Number.isSafeInteger(result.outputTokens)
    )
      throw Error("Missing token counts");
    files++;
    input += result.inputTokens;
    output += result.outputTokens;
  }
  // Standard prices for Gemini 3.1 Flash-Lite, USD per million tokens, Dec 2026.
  return { files, input, output, usd: (input * 0.25 + output * 1.5) / 1e6 };
}

if (import.meta.main) {
  const root = corpus();
  const entries = await archive(root);
  const refs = rows<Reference>(join(root, "reference-dev.jsonl"));
  const map = new Map(refs.map((r) => [r.sha256, r]));
  const qr = entries.filter((d) => d.source === "qr");
  const other = entries.filter((d) => d.source !== "qr");
  if (
    refs.length !== map.size ||
    other.length !== map.size ||
    other.some((d) => !map.has(d.sha256))
  )
    throw Error("Expected one reference per development PDF without QR");
  const scored = other.filter((d) => d.result);
  const summary = {
    processed: entries.length,
    qr: {
      files: qr.length,
      records: qr.reduce((n, r) => n + r.records.length, 0),
      namedFiles: qr.filter((d) => d.records.every((r) => r.supplier)).length,
    },
    pending: other.length - scored.length,
    raw: compare(
      scored.map((d) => ({
        expected: map.get(d.sha256)!,
        records: d.result!.documents,
      })),
    ),
    filtered: compare(
      scored.map((d) => ({ expected: map.get(d.sha256)!, records: d.records })),
    ),
    proposed: entries.filter((d) => d.records.length > 0).length,
    records: entries.reduce((n, d) => n + d.records.length, 0),
    notices: entries.filter((d) => d.notes.length > 0).length,
    usage: { fallback: usage(other), issuers: usage(qr), pdf: usage(entries) },
  };
  console.log(JSON.stringify(summary, null, 2));
}
