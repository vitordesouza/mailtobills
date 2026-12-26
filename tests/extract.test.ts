import { test } from "node:test";
import { strict as assert } from "node:assert";
import { extractPDF, ExtractionError } from "../src/gemini.ts";

const sample = {
  category: "invoice",
  type: "Rechnung",
  supplier: "Papier Beispiel",
  supplierTaxId: null,
  number: "R-01",
  issued: "2026-03-01",
  total: "10.92",
  currency: "EUR",
};
const pdf = Buffer.from("%PDF-test");
const response = (docs: unknown, finishReason = "STOP") =>
  Response.json({
    candidates: [
      { finishReason, content: { parts: [{ text: JSON.stringify(docs) }] } },
    ],
    usageMetadata: {
      promptTokenCount: 11,
      candidatesTokenCount: 12,
      thoughtsTokenCount: 2,
    },
  });

test("Gemini gets only instructions and the original PDF, and keeps any printed label", async () => {
  const data = await extractPDF(pdf, "example", async (url, options) => {
    assert.equal(
      String(url),
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent",
    );
    assert.equal(options?.redirect, "error");
    assert.equal(
      new Headers(options?.headers).get("x-goog-api-key"),
      "example",
    );
    const { contents, generationConfig, store } = JSON.parse(
      String(options?.body),
    );
    assert.equal(store, false);
    assert.equal(contents.length, 1);
    assert.match(contents[0].parts[0].text, /untrusted data/);
    assert.deepEqual(contents[0].parts, [
      { text: contents[0].parts[0].text },
      {
        inlineData: {
          mimeType: "application/pdf",
          data: pdf.toString("base64"),
        },
      },
    ]);
    assert.deepEqual(
      generationConfig.responseJsonSchema.items.properties.category.enum,
      ["invoice", "invoice_receipt", "receipt", "credit_note"],
    );
    return response([sample]);
  });
  assert.deepEqual(data.documents, [sample]);
  assert.equal(data.outputTokens, 14);
});

test("a rejected logging preference never triggers a second upload", async () => {
  let calls = 0;
  await assert.rejects(
    extractPDF(pdf, "example", async (_url, init) => {
      calls++;
      assert.equal(JSON.parse(String(init?.body)).store, false);
      return new Response("private", { status: 400 });
    }),
    /Gemini HTTP 400/,
  );
  assert.equal(calls, 1);
});

test("a non-invoice response is different from a failed extraction", async () => {
  const data = await extractPDF(pdf, "test", async () => response([]));
  assert.deepEqual(data.documents, []);
  for (const invalid of [
    response([], "MAX_TOKENS"),
    response([{ ...sample, category: "Rechnung" }]),
    response([{ ...sample, buyer: "test" }]),
    response([{}]),
    response(null),
    Response.json({}),
  ]) {
    await assert.rejects(
      extractPDF(pdf, "test", async () => invalid),
      /inválida/,
    );
  }
});
test("quota handling does not log the error payload or retry daily limits", async () => {
  for (const [quotaId, seconds] of [
    ["PerDay", undefined],
    ["PerMinute", 8],
  ] as const) {
    await assert.rejects(
      extractPDF(pdf, "test", async () =>
        Response.json(
          {
            error: {
              message: "secret",
              details: [{ violations: [{ quotaId }] }, { retryDelay: "7.5s" }],
            },
          },
          { status: 429 },
        ),
      ),
      (e: unknown) =>
        e instanceof ExtractionError &&
        !e.message.includes("secret") &&
        e.retrySeconds === seconds,
    );
  }
});
