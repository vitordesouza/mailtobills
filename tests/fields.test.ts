import { test } from "node:test";
import { strict as assert } from "node:assert";
import {
  uniqueFiscal,
  fiscalCode,
  evidence,
  wordRecall,
} from "../poc/fields.ts";
import { record } from "../poc/review.ts";

const input =
  "A:123456789*B:987654321*C:PT*D:FT*E:N*F:20261211*G:FT 2026/348*H:TEST-348*O:42.00";
const fact = {
  supplierTaxId: "123456789",
  type: "FT",
  number: "FT 2026/348",
  total: "42.00",
  issued: "2026-12-11",
};

test("retain the issuer and exact decimals, omit buyer data", () => {
  assert.deepEqual(fiscalCode(input), fact);
});
test("reject non-fiscal, ambiguous and malformed codes", () => {
  for (const bad of [
    "https://example.com",
    input + "*O:1.00",
    input.replace("42.00", "!"),
    input.replace("1211", "0230"),
    input.replace("123456789", "1"),
  ]) {
    assert.equal(fiscalCode(bad), null);
  }
});
test("deduplicate copies and retain individual invoices in one PDF", () => {
  const second = input.replace("348", "349");
  const grouped = uniqueFiscal([input, input, "not fiscal", second]);
  assert.deepEqual(
    grouped.map((item) => item.number),
    ["FT 2026/348", "FT 2026/349"],
  );
});
test("the text check flags missing evidence instead of imputing a total", () => {
  const document = "123 456 789 FT 2026/348 11/12/2026   1 042,00";
  assert.deepEqual(evidence(document, fact), {
    supplierTaxId: true,
    issued: true,
    number: true,
    total: false,
  });
  assert.ok(evidence("42,00 EUR", fact).total);
});
test("render untrusted document fields as text", () => {
  const markup = record({ ...fact, number: "<script>alert(1)</script>" });
  assert(!markup.includes("<script>"));
  assert(markup.includes("&lt;script&gt;"));
});
test("word recall counts occurrences and skips absent references", () => {
  assert.equal(wordRecall("FATURA 1 1", "Fatura 1 extra"), 2 / 3);
  assert.equal(wordRecall("", "other"), null);
});

test("preserve the printed sign of a credit note without negating it twice", () => {
  const credit = input.replace("D:FT", "D:NC");
  assert.equal(fiscalCode(credit)?.total, "42.00");
  assert.equal(fiscalCode(credit.replace("O:42", "O:-42"))?.total, "-42.00");
  assert.equal(fiscalCode(input.replace("O:42", "O:-42")), null);
});
