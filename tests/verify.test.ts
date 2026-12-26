import { test } from "node:test";
import { strict as assert } from "node:assert";
import { verify, type Fiscal } from "../src/verify.ts";
import type { Suggestion } from "../src/gemini.ts";
import { printed, receivedMonths } from "../poc/reconcile.ts";
import { section } from "../poc/review.ts";

const qr: Fiscal = {
  supplierTaxId: "123456789",
  type: "FT",
  number: "FT T/002",
  issued: "2026-03-21",
  total: "23.45",
};
const invoice: Suggestion = {
  ...qr,
  category: "invoice",
  type: "Rechnung",
  supplier: "Papel do Monte",
  currency: "EUR",
};
const none = { fiscal: [] };

test("a missing response, an empty archive and an unpaired QR remain distinct", () => {
  assert.equal(verify(undefined, none).source, "pending");
  assert.equal(verify([], none).review, false);
  const mismatch = verify([], { fiscal: [qr] });
  assert.equal(mismatch.review, true);
  assert.deepEqual(mismatch.records, []);
});

test("accept the category independently of language and keep ambiguous support for review", () => {
  for (const type of ["Rechnung", "Kaufbeleg", "請求書", null]) {
    const category = type === "Kaufbeleg" ? "receipt" : "invoice";
    const read = verify([{ ...invoice, type, category }], none);
    assert.equal(read.records[0].type, type);
    assert.equal(read.records[0].category, category);
    assert.equal(read.review, false);
  }
  for (const type of [
    "Online-Ticket",
    "Entrega",
    "Título de Transporte",
    "Boleto",
    "Fatura pro forma",
  ]) {
    const read = verify([{ ...invoice, type }], none);
    assert.equal(read.records.length, 0);
    assert.equal(read.checks[0].proposed, type);
  }
  assert.equal(
    verify([{ ...invoice, type: "Ticket de caisse" }], none).records.length,
    1,
  );
});

test("match by issuer and number rather than position and retain the printed form", () => {
  const first = {
    ...invoice,
    number: "FT T-002",
    supplierTaxId: "PT 123.456.789",
  };
  const second = { ...invoice, number: "FT T/003", total: "24.00" };
  const result = verify([second, first], {
    fiscal: [qr, { ...qr, number: second.number, total: second.total }],
    text: "PT 123.456.789",
  });
  assert.equal(result.review, false);
  assert.deepEqual(result.records, [second, first]);
  assert.equal(
    verify([first], { ...none, text: "NIF 123 456 789" }).records[0]
      .supplierTaxId,
    "123456789",
  );
  assert.equal(
    verify([first], { ...none, text: "NIF 1234567899" }).records[0]
      .supplierTaxId,
    first.supplierTaxId,
  );
  assert.equal(
    verify([first], none).records[0].supplierTaxId,
    first.supplierTaxId,
  );
});

test("unmatched identity, QR collisions or duplicate records require review", () => {
  for (const d of [
    { ...invoice, number: "FT T/2" },
    { ...invoice, supplierTaxId: "987654321" },
    { ...invoice, issued: "2026-03-22" },
    { ...invoice, category: "receipt" as const },
  ]) {
    const result = verify([d], { fiscal: [qr] });
    assert.equal(result.checks[0].reason, "qr");
    assert.equal(result.review, true);
    assert.deepEqual(result.records, [d]);
  }
  const both = verify([invoice, invoice], { fiscal: [qr] });
  assert.equal(both.review, true);
  assert.equal(both.records.length, 2);
  assert.equal(
    verify([invoice], { fiscal: [qr, { ...qr, number: "FT T-002" }] }).review,
    true,
  );
});

test("withhold conflicting amounts and keep both values for review", () => {
  const due = { ...invoice, total: "41.21" };
  const page = [
    { x: 10, y: 15, v: "Valor total da fatura" },
    { x: 20, y: 15, v: "4,00" },
    { x: 31, y: 15, v: "23,45" },
    { x: 10, y: 8, v: "Valor a pagar" },
    { x: 31, y: 8, v: "41,21" },
  ];
  for (const evidence of [{ fiscal: [qr] }, { ...none, ...printed([page]) }]) {
    const result = verify([due], evidence);
    assert.equal(result.records[0].total, null);
    assert.equal(result.checks[0].observed, "23.45");
    assert.equal(result.checks[0].proposed, "41.21");
    assert.equal(due.total, "41.21");
  }
  assert.equal(
    verify([{ ...invoice, total: "0.00" }], {
      ...none,
      text: "Credits applied",
    }).records[0].total,
    null,
  );
  assert.equal(
    verify([{ ...invoice, category: "credit_note", total: "-2.00" }], none)
      .records[0].total,
    "-2.00",
  );
});

test("unknown currency, impossible date and ambiguous dollar are not confirmed", () => {
  const read = verify(
    [{ ...invoice, issued: "2026-02-29", currency: "USD", total: "23,45" }],
    { ...none, text: "$ 23.45" },
  );
  assert.equal(read.records[0].issued, null);
  assert.equal(read.records[0].currency, null);
  assert.equal(read.records[0].total, null);
  assert.equal(
    verify([{ ...invoice, currency: "ZZZ" }], none).records[0].currency,
    null,
  );
  assert.equal(
    verify([{ ...invoice, currency: "USD" }], { ...none, text: "US$ 23.45" })
      .records[0].currency,
    "USD",
  );
});

test("the archive keeps all local reception months apart from the issue date", () => {
  const dates = receivedMonths(
    [
      "2026-04-30T23:30:00Z",
      "2026-05-01T04:30:00Z",
      "2026-06-02T10:00:00Z",
    ].map((received) => ({ sha256: "id", received })),
  );
  assert.deepEqual([...dates.get("id")!], ["2026-05", "2026-06"]);
});

test("review links the original and escapes labels and comparison values", () => {
  const d = { ...invoice, type: "<svg>", total: "<script>" };
  const html = section(
    {
      sha256: "a".repeat(64),
      pages: 1,
      qrCount: 1,
      fiscal: [qr],
      result: {
        documents: [d],
        model: "test",
        inputTokens: 1,
        outputTokens: 1,
      },
      received: ["2026-04"],
      split: "dev",
      ...verify([d], { fiscal: [qr] }),
    },
    0,
  );
  assert.ok(html.includes('href="../../pdf/' + "a".repeat(64) + '.pdf"'));
  assert.ok(html.includes("Receção 2026-04"));
  assert.ok(html.includes("A conferir"));
  assert.ok(html.includes("23,45"));
  assert.ok(!/<script>|<svg>/.test(html));
});

test("do not count an invoice referenced in a receipt's payment row twice", () => {
  const paid = { ...qr, number: "RG T/03", type: "RG", issued: "2026-03-30" };
  const receipt = { ...invoice, ...paid, category: "receipt" as const };
  const page = [
    { x: 0, y: 0, v: "Valor pendente (€) Pago (€) Fatura FT T/002" },
  ];
  const result = verify([invoice, receipt], {
    fiscal: [paid],
    ...printed([page]),
  });
  assert.deepEqual(result.records, [receipt]);
  assert.equal(result.checks[0].reason, "reference");
  assert.equal(result.checks[0].proposed, invoice.number);
  assert.equal(
    verify([{ ...invoice, number: "FT T/00" }, receipt], {
      fiscal: [paid],
      ...printed([page]),
    }).records.length,
    2,
  );
  assert.equal(
    verify([invoice, receipt], { fiscal: [paid], ...printed([page, page]) })
      .records.length,
    2,
  );
  assert.equal(
    verify([invoice, receipt], { fiscal: [paid] }).records.length,
    2,
  );
});
