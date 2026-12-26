import { test } from "node:test";
import { strict as assert } from "node:assert";
import { extract, pilot } from "../poc/gemini.ts";

test("pilot selects one example per group, excluding missing or conflicting splits", () => {
  const fact = {
    supplierTaxId: "123456789",
    type: "FT",
    issued: "2026-12-01",
    number: "FT 12",
    total: "25.40",
  };
  const names = [
    "reserved",
    "unlisted",
    "ambiguous",
    "one",
    "another",
    "many",
    "zero",
  ];
  const rows = names.map((sha256) => ({
    sha256,
    fiscal:
      sha256 === "zero"
        ? []
        : sha256 === "many"
          ? [fact, { ...fact, number: "FT 13" }]
          : [fact],
  }));
  const split = names.slice(2).map((sha256) => ({ sha256, split: "dev" }));
  split.push(
    { sha256: "reserved", split: "test" },
    { sha256: "ambiguous", split: "test" },
  );
  assert.deepEqual(
    pilot(rows, split).map((r) => r.sha256),
    ["one", "many", "zero"],
  );
});

test("Gemini gets an inline PDF and no key in the URL or body", async () => {
  const pdf = Buffer.from("%PDF-example");
  const key = "test-only-secret";
  const result = await extract(pdf, key, async (url, init) => {
    assert.equal(
      new URL(String(url)).origin,
      "https://generativelanguage.googleapis.com",
    );
    assert.equal(String(url).includes(key), false);
    assert.equal(new Headers(init?.headers).get("x-goog-api-key"), key);
    assert.equal(init?.redirect, "error");
    const body = String(init?.body);
    assert.equal(body.includes(key), false);
    const parts = JSON.parse(body).contents[0].parts;
    assert.equal(parts.length, 2);
    assert.deepEqual(parts[1], {
      inlineData: { mimeType: "application/pdf", data: pdf.toString("base64") },
    });
    return Response.json({
      candidates: [
        { finishReason: "STOP", content: { parts: [{ text: "[]" }] } },
      ],
    });
  });
  assert.deepEqual(result.documents, []);
});

test("missing credentials, failed requests and malformed extractions fail closed", async () => {
  const pdf = Buffer.from("%PDF-example");
  await assert.rejects(
    extract(pdf, "", async () => assert.fail()),
    /Falta/,
  );
  await assert.rejects(
    extract(pdf, "test", async () => new Response("private", { status: 429 })),
    /^Error: Gemini HTTP 429$/,
  );
  await assert.rejects(
    extract(pdf, "test", async () =>
      Response.json({
        candidates: [
          {
            finishReason: "STOP",
            content: { parts: [{ text: '[{"customer":"private"}]' }] },
          },
        ],
      }),
    ),
    /inválida/,
  );
});

test("text comparison omits the original PDF", async () => {
  const input = "Invented document";
  await extract(input, "test", async (_url, init) => {
    const parts = JSON.parse(String(init?.body)).contents[0].parts;
    assert.equal(parts.length, 2);
    assert.deepEqual(parts[1], { text: input });
    assert.ok(
      parts.every((part: { text: string }) => typeof part.text === "string"),
    );
    return Response.json({
      candidates: [
        { finishReason: "STOP", content: { parts: [{ text: "[]" }] } },
      ],
    });
  });
});

test("development rejects duplicates and excludes test, unknown and conflicting references", async () => {
  const { development } = await import("../poc/gemini.ts");
  const docs = ["example", "reserved", "conflict", "unknown"].map((sha256) => ({
    sha256,
    fiscal: [],
  }));
  const split = [
    { sha256: "example", split: "dev" },
    { sha256: "reserved", split: "test" },
    { sha256: "conflict", split: "dev" },
    { sha256: "conflict", split: "test" },
  ];
  assert.deepEqual(development(docs, split), [docs[0]]);
  assert.throws(() => development([...docs, docs[0]], split));
});
