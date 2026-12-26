import type { Extracted } from "./gemini.ts";

const keys = [
  "issued",
  "number",
  "total",
  "currency",
  "supplier",
  "supplierTaxId",
] as const;
type Key = (typeof keys)[number];
type Expected = Pick<Extracted, Key>;
export type Reference = { sha256: string; documents: Expected[] };
export type Comparison = {
  expected: Expected[];
  found: Extracted[];
};

function normalize(key: Key, value: string) {
  const text = value.trim();
  if (key === "number") return text.replace(/\s+/g, "");
  if (key === "supplier" || key === "supplierTaxId")
    return text
      .normalize("NFD")
      .toUpperCase()
      .replace(/[\p{M}\p{P}\s]/gu, "");
  return text;
}

export function inspectPrediction({ expected, found }: Comparison) {
  const unmatched = new Set(found);
  const matches = expected.map((ref) => {
    const sameNumber = (r: Expected) =>
      !!ref.number &&
      !!r.number &&
      normalize("number", ref.number) === normalize("number", r.number);
    let candidate: Extracted | undefined;
    if (expected.length === 1 && found.length === 1) candidate = found[0];
    else if (
      expected.filter(sameNumber).length === 1 &&
      found.filter(sameNumber).length === 1
    )
      candidate = found.find(sameNumber);
    if (candidate) unmatched.delete(candidate);
    const fields = keys.map((key) => {
      const value = ref[key];
      const actual = candidate?.[key] ?? null;
      const status = !value
        ? "unknown"
        : !actual?.trim()
          ? "missing"
          : normalize(key, value) === normalize(key, actual)
            ? "correct"
            : "wrong";
      return { key, value, actual, status } as const;
    });
    return { fields, missing: !candidate };
  });
  const wrong =
    unmatched.size > 0 ||
    matches.some((m) => m.fields.some((f) => f.status === "wrong"));
  const missing = matches.some(
    (m) => m.missing || m.fields.some((f) => f.status === "missing"),
  );
  return { matches, extra: unmatched.size, wrong, missing };
}
export type Audit = ReturnType<typeof inspectPrediction>;

export function score(pairs: Comparison[]) {
  const audits = pairs.map(inspectPrediction);
  const statuses = audits.flatMap((a) => a.matches);
  const fields = Object.fromEntries(
    keys.map((key) => {
      const result = { correct: 0, wrong: 0, missing: 0, unknown: 0 };
      for (const { fields } of statuses)
        for (const f of fields) if (f.key === key) result[f.status]++;
      return [key, result];
    }),
  );
  const combined = (need: readonly Key[]) => {
    let eligible = 0,
      correct = 0;
    for (const a of audits) {
      if (!a.matches.length) continue;
      const selected = a.matches.flatMap((m) =>
        m.fields.filter((f) => need.includes(f.key)),
      );
      if (selected.some((f) => f.status === "unknown")) continue;
      eligible++;
      if (!a.extra && selected.every((f) => f.status === "correct")) correct++;
    }
    return { correct, eligible };
  };
  const suppliers = new Map<string, boolean>();
  for (const [i, pair] of pairs.entries())
    for (const [n, ref] of pair.expected.entries()) {
      if (!ref.supplierTaxId) continue;
      const id = normalize("supplierTaxId", ref.supplierTaxId);
      suppliers.set(id, !!suppliers.get(id) || !audits[i].matches[n].missing);
    }
  const positive = pairs.filter((p) => p.expected.length);
  const negative = pairs.filter((p) => !p.expected.length);
  return {
    pdfs: pairs.length,
    positive: positive.length,
    negative: negative.length,
    detected: positive.filter((p) => p.found.length).length,
    falsePositive: negative.filter((p) => p.found.length).length,
    wrongMultiplicity: positive.filter(
      (p) => p.found.length && p.found.length !== p.expected.length,
    ).length,
    suppliers: {
      detected: [...suppliers.values()].filter(Boolean).length,
      known: suppliers.size,
    },
    fields,
    core: combined(["number", "issued", "total"]),
    withCurrency: combined(["number", "issued", "total", "currency"]),
    corrections: audits.filter((a) => a.wrong).length,
    incomplete: audits.filter((a) => a.missing).length,
    affected: audits.filter((a) => a.wrong || a.missing).length,
  };
}
