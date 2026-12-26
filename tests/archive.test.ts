import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readArchive, nameCandidate, confirmedName } from "../poc/archive.ts";
import { issuerSample } from "../poc/gemini.ts";
import { compare } from "../poc/measure.ts";
import { section } from "../poc/review.ts";
import { evidence } from "../poc/fields.ts";

const fact = {
  supplierTaxId: "123456789",
  type: "FT",
  number: "FT X/3",
  total: "23.45",
  issued: "2026-03-10",
};
const guess = {
  ...fact,
  type: "Fatura",
  supplier: "Loja do Mar",
  currency: "EUR",
};

test("keep both fiscal originals even if Gemini changes the total, omits one or adds a document", () => {
  const second = { ...fact, number: "FT X/4" };
  for (const suggestions of [
    [{ ...guess, total: "200.00" }],
    [guess, guess, { ...guess, number: "extra" }],
  ]) {
    const read = readArchive([fact, second], suggestions);
    assert.equal(read.source, "qr");
    assert.deepEqual(
      read.records.map((r) => [r.number, r.total]),
      [
        [fact.number, fact.total],
        [second.number, second.total],
      ],
    );
    assert.ok(read.notes.length);
  }
  assert.equal(evidence("-23,45", { ...fact, total: "-23.45" }).total, true);
  assert.equal(evidence("-23,45", fact).total, false);
});

test("issuer sampling prefers cached entries, does not select non-fiscal PDFs and covers each tax ID", () => {
  const items = [
    { sha256: "first", fiscal: [fact] },
    { sha256: "saved", fiscal: [fact] },
    { sha256: "empty", fiscal: [] },
    {
      sha256: "other",
      fiscal: [fact, { ...fact, supplierTaxId: "987654321" }],
    },
  ];
  assert.deepEqual(
    issuerSample(items, (r) => r.sha256 === "saved").map((r) => r.sha256),
    ["saved", "other"],
  );
});

test("require the same tax ID, unambiguous source and the actual name in the PDF", () => {
  const abbreviated = { ...guess, number: "X/3" };
  assert.equal(nameCandidate(fact, 1, [abbreviated]), guess.supplier);
  assert.equal(
    nameCandidate(fact, 1, [{ ...abbreviated, total: "5.00" }]),
    null,
  );
  assert.equal(nameCandidate(fact, 2, [abbreviated]), null);
  assert.equal(
    nameCandidate(fact, 1, [{ ...guess, supplierTaxId: "999999999" }]),
    null,
  );
  assert.equal(nameCandidate(fact, 1, [guess, guess]), null);
  const names = new Set([guess.supplier]);
  assert.equal(confirmedName(names, "A LOJA do Mar, Lda."), guess.supplier);
  assert.equal(confirmedName(names, "Loja do Martelo"), null);
  names.add("Loja do Rio");
  assert.equal(confirmedName(names, "Loja do Mar"), null);
});

test("empty, unsupported, pending and unconfirmed are distinct states", () => {
  assert.equal(readArchive([], undefined).source, "pending");
  assert.deepEqual(readArchive([], []), {
    source: "gemini",
    records: [],
    notes: [],
  });
  for (const type of [
    "Bilhete",
    "Guia de entrega",
    "Boleto",
    "Fatura pro forma",
  ]) {
    const read = readArchive([], [{ ...guess, type }]);
    assert.equal(read.records.length, 0);
    assert.ok(read.notes.length);
  }
  assert.equal(
    readArchive([], [guess], [[{ v: "Resumo das condições", x: 0, y: 0 }]])
      .records.length,
    0,
  );
  assert.equal(
    readArchive([], [{ ...guess, issued: "2026-02-31" }]).records[0].issued,
    null,
  );
});

test("when a balance conflicts with the printed invoice total, withhold it without changing the response", () => {
  const page = [
    { x: 10, y: 15, v: "Valor total da fatura" },
    { x: 20, y: 15, v: "4,00" },
    { x: 31, y: 15, v: "23,45" },
    { x: 10, y: 8, v: "Valor a pagar" },
    { x: 31, y: 8, v: "31,45" },
  ];
  const balance = { ...guess, total: "31.45" };
  const read = readArchive([], [balance], [page]);
  assert.equal(balance.total, "31.45");
  assert.equal(read.records[0].total, null);
  assert.equal(read.records[0].currency, null);
  assert.equal(
    readArchive([], [guess], [[...page, { x: 40, y: 20, v: "€" }]]).records[0]
      .total,
    "23.45",
  );
});

test("a missing or multiple result never earns a field match", () => {
  const reference = { sha256: "a", count: 1 as const, total: "23.45" };
  const report = compare([
    { expected: reference, records: [] },
    { expected: reference, records: [guess, guess] },
    { expected: reference, records: [{ ...guess, total: "1.00" }] },
    { expected: { sha256: "b", count: 0 }, records: [guess] },
  ]);
  assert.deepEqual(report.total, { correct: 0, wrong: 1, missing: 2 });
  assert.equal(report.falsePositive, 1);
});

test("untrusted supplier, tax ID, currency and notes cannot inject HTML", () => {
  const payload = '<img src=x onerror="alert(1)">';
  const markup = section(
    {
      sha256: "a".repeat(64),
      pages: 1,
      qrCount: 0,
      fiscal: [],
      source: "gemini",
      notes: [payload],
      result: undefined,
      records: [
        {
          ...guess,
          supplier: payload,
          supplierTaxId: payload,
          currency: payload,
        },
      ],
    },
    0,
  );
  assert.equal(markup.includes("<img"), false);
  assert.ok(markup.includes("&lt;img"));
});
