import { test } from "node:test";
import { strict as assert } from "node:assert";
import { score, inspectPrediction } from "../poc/score.ts";
import { checkSet } from "../poc/holdout.ts";
import { assessment } from "../poc/review.ts";

const fact = {
  type: "FT",
  number: "FT X/00012",
  issued: "2026-01-02",
  total: "23.45",
  currency: "EUR",
  supplier: "Café do Cais, Lda.",
  supplierTaxId: "PT 123 456 789",
};
test("holdout membership fails closed for duplicates, missing rows, training data and malformed digests", () => {
  const a = "a".repeat(64),
    b = "b".repeat(64),
    split = [
      { sha256: a, split: "test" },
      { sha256: b, split: "dev" },
    ];
  const row = { sha256: a, fiscal: [] };
  checkSet(split, [row], 1);
  assert.throws(() => checkSet(split, [], 1));
  assert.throws(() =>
    checkSet([...split, { sha256: a, split: "dev" }], [row], 1),
  );
  assert.throws(() => checkSet(split, [row, row], 1));
  assert.throws(() => checkSet(split, [{ ...row, sha256: b }], 1));
  assert.throws(() =>
    checkSet(
      [{ sha256: "../", split: "test" }],
      [{ ...row, sha256: "../" }],
      1,
    ),
  );
});
test("date, number and amount must all match the same invoice and preserve identifiers", () => {
  const cleaned = {
    ...fact,
    supplier: "Cafe do Cais LDA",
    supplierTaxId: "PT123.456.789",
    number: "FTX/00012",
  };
  const r = score([
    { expected: [fact], found: [cleaned] },
    { expected: [fact], found: [{ ...fact, number: "FT X/12", total: null }] },
    { expected: [{ ...fact, currency: null }], found: [] },
  ]);
  assert.deepEqual(r.core, { correct: 1, eligible: 3 });
  assert.deepEqual(r.withCurrency, { correct: 1, eligible: 2 });
  assert.equal(r.incomplete, 2);
  assert.equal(r.corrections, 1);
  assert.equal(r.affected, 2);
  assert.equal(r.fields.supplier.correct, 2);
  assert.equal(r.fields.supplierTaxId.correct, 2);
  assert.equal(r.fields.total.missing, 2);
  assert.equal(r.fields.number.wrong, 1);
  assert.equal(r.fields.currency.unknown, 1);
});
test("one bad or repeated prediction cannot count as a complete invoice", () => {
  const other = { ...fact, number: "FT X/00013" };
  const result = score([
    { expected: [fact, other], found: [other, fact] },
    { expected: [fact], found: [fact, fact] },
    { expected: [], found: [fact] },
    { expected: [], found: [] },
  ]);
  assert.equal(result.falsePositive, 1);
  assert.equal(result.wrongMultiplicity, 1);
  assert.equal(result.fields.number.correct, 2);
  assert.equal(result.core.correct, 1);
  assert.deepEqual(result.suppliers, { detected: 1, known: 1 });
});
test("show discrepancies and missing fields without injecting HTML", () => {
  const a = inspectPrediction({
    expected: [{ ...fact, number: "<img>" }],
    found: [{ ...fact, supplier: "<script>", issued: null }],
  });
  const html = assessment(a);
  assert.ok(a.missing && a.wrong);
  assert(!html.includes("<script>") && !html.includes("<img>"));
  assert(
    html.includes("&lt;script&gt;") &&
      html.includes("&lt;img&gt;") &&
      html.includes("Emissão"),
  );
});
