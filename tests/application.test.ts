import { test, type TestContext } from "node:test";
import { strict as assert } from "node:assert";
import { mkdtempSync, rmSync, writeFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { PDFDocument } from "@napi-rs/canvas";
import { checkedRecords, openArchive, lisbonDate } from "../src/store.ts";
import { type Suggestion, model } from "../src/gemini.ts";
import { verify } from "../src/verify.ts";
import { primary } from "../src/primary.ts";
import { exportMonth, csv } from "../src/export.ts";
import { application } from "../src/server.ts";
import { upload, analyze, preview } from "../src/pdf.ts";

const record: Suggestion = {
  category: "invoice",
  type: "Factura",
  supplier: "Estúdio Exemplo",
  supplierTaxId: "123456789",
  number: "FT XX/004",
  issued: "2024-12-28",
  total: "17.30",
  currency: "EUR",
};
const reading = {
  ...verify([{ ...record, number: null }], { fiscal: [] }),
  fiscal: [],
};
function pdf(label: string) {
  const doc = new PDFDocument();
  const page = doc.beginPage(360, 480);
  page.fillText(label, 24, 72);
  doc.endPage();
  return doc.close();
}
function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "arquivo-test-"));
  const store = openArchive(root);
  t.after(() => {
    store.db.close();
    rmSync(root, { recursive: true, force: true });
  });
  return store;
}

test("reception month in Lisbon and attachment scoring are deterministic", () => {
  assert.equal(
    primary([
      { filename: "fatura.pdf", bytes: 1000, identified: false },
      { filename: "documento.pdf", bytes: 100, identified: true },
    ]),
    1,
  );
  assert.equal(lisbonDate(new Date("2026-03-31T23:30:00Z")), "2026-04-01");
  assert.equal(
    primary([
      { filename: "promo.pdf", bytes: 500000 },
      { filename: "FATURA.PDF", bytes: 1000 },
      { filename: "contrato.pdf", bytes: 20000 },
    ]),
    1,
  );
  assert.equal(
    primary([
      { filename: "a", bytes: 500 },
      { filename: "b", bytes: 500 },
    ]),
    0,
  );
  assert.equal(
    primary([
      { filename: "a", bytes: 500 },
      { filename: "b", bytes: 501 },
    ]),
    1,
  );
});

test("one review per PDF across messages, persistent overrides, reset, search and stale writes", (t) => {
  const db = fixture(t);
  const f = { hash: db.addFile(pdf("ABC"), 1, reading), name: "Exemplo.pdf" };
  db.addMessage("a", "2025-01-03", "mail.example", [f], f.hash);
  db.addMessage("a", "2025-01-03", "mail.example", [f], f.hash);
  db.addMessage("b", "2025-02-01", "mail.example", [f], f.hash);
  assert.equal(db.collection("2025-01").docs.length, 1);
  assert.equal(db.collection("2025-01", "review").docs.length, 1);
  db.confirm(f.hash, 0, [{ ...record, total: "17,3" }]);
  assert.throws(() => db.confirm(f.hash, 0, []), /mudou/);
  const second = openArchive(db.root);
  try {
    assert.equal(second.collection("2025-02").pending, 0);
    assert.deepEqual(second.file(f.hash).confirmed, [record]);
    assert.deepEqual(second.file(f.hash).reading, reading);
    assert.equal(
      second.collection("2025-02", "search", "estudio").docs.length,
      2,
    );
    assert.equal(
      second.collection("2025-01", "search", "17,30").docs.length,
      2,
    );
    assert.equal(
      second.collection("2025-01", "search", "XX/004").docs.length,
      2,
    );
    second.confirm(f.hash, 1, null);
    assert.equal(db.collection("2025-02").pending, 1);
    assert.equal(db.file(f.hash).confirmed, null);
  } finally {
    second.db.close();
  }
});

test("reject invalid fields and preserve leading zeros, signed amounts and empty archives", () => {
  for (const patch of [
    { issued: "2025-02-30" },
    { currency: "XXX" },
    { total: "17.333" },
    { currency: null },
    { supplier: null, number: null },
  ]) {
    assert.throws(() => checkedRecords([{ ...record, ...patch }]));
  }
  assert.deepEqual(checkedRecords([]), []);
  assert.equal(
    checkedRecords([{ ...record, category: "credit_note", total: "-42,50" }])[0]
      .total,
    "-42.50",
  );
  assert.equal(checkedRecords([record])[0].number, "FT XX/004");
  assert.equal(
    csv([["=formula", "-42,50", 'a";b']]),
    '\uFEFF"\'=formula";"-42,50";"a"";b"\r\n',
  );
});

test("ZIP is all-or-nothing, one copy per primary PDF, only confirmed rows enter CSV", (t) => {
  const db = fixture(t);
  const main = pdf("Main"),
    other = pdf("Other");
  const f = { hash: db.addFile(main, 1, reading), name: "a.pdf" },
    alt = { hash: db.addFile(other, 1, reading), name: "a.pdf" };
  const { id } = db.addMessage(
    "a",
    "2025-01-03",
    "mail.example",
    [f, alt],
    f.hash,
  );
  db.addMessage("b", "2025-01-04", "mail.example", [f], f.hash);
  const month = () => db.collection("2025-01");
  const write = () => {
    const path = join(db.root, "month.zip");
    writeFileSync(path, exportMonth(db, "2025-01", month().stamp));
    return (file: string) => execFileSync("unzip", ["-p", path, file]);
  };
  const withOther = exportMonth(db, "2025-01", month().stamp, [
    alt.hash,
    alt.hash,
    f.hash,
  ]);
  const extraPath = join(db.root, "with-extra.zip");
  writeFileSync(extraPath, withOther);
  assert.deepEqual(
    execFileSync("unzip", ["-p", extraPath, "2025-01-001.pdf"]),
    other,
  );
  assert.throws(
    () => exportMonth(db, "2025-01", month().stamp, ["bad"]),
    /fora do mês/,
  );
  const initial = write();
  assert.deepEqual(initial("*.pdf"), main);
  assert.equal(
    initial("registos.csv").toString().trim().split(/\r\n/).length,
    1,
  );
  const stamp = month().stamp;
  assert.throws(() => db.setMain(id, f.hash, "d".repeat(64)), /inválido/);
  db.setMain(id, f.hash, alt.hash);
  assert.throws(() => db.setMain(id, f.hash, alt.hash), /mudou/);
  assert.throws(() => exportMonth(db, "2025-01", stamp), /mudou/);
  db.confirm(alt.hash, 0, [record, { ...record, number: "FT XX/005" }]);
  const final = write();
  assert.deepEqual(final("2025-01-001.pdf"), other);
  assert.deepEqual(final("2025-01-002.pdf"), main);
  assert.equal(final("registos.csv").toString().trim().split(/\r\n/).length, 3);
  assert.match(final("registos.csv").toString(), /FT XX\/005/);
  writeFileSync(join(db.root, "pdf", alt.hash + ".pdf"), "corrupt");
  assert.throws(() => exportMonth(db, "2025-01", month().stamp), /ZIP parcial/);
  assert.equal(
    readdirSync(db.root).filter((n) => n.startsWith(".export-")).length,
    0,
  );
});

test("upload validates PDFs, duplicate upload reopens original, failed reading can be retried", async (t) => {
  const db = fixture(t);
  await assert.rejects(
    upload(db, Buffer.from("x"), "foo.pdf", "2025-01-01"),
    /PDF/,
  );
  const bytes = pdf("1");
  const added = await upload(db, bytes, "one.pdf", "2025-01-01");
  const again = await upload(db, bytes, "two.pdf", "2025-02-01");
  assert.equal(again.duplicate, true);
  assert.equal(added.hash, again.hash);
  assert.equal(db.collection("2025-02").docs.length, 0);
  const image = await preview(db, added.hash, 1);
  assert.equal(image.readUInt16BE(), 0xffd8);
  await assert.rejects(preview(db, added.hash, 2), /Página/);
  await assert.rejects(
    analyze(db, added.hash, 0, async () => {
      throw Error("transport");
    }),
    /continua guardado/,
  );
  assert.equal(db.file(added.hash).reading, null);
  await analyze(db, added.hash, 0, async (input) => {
    assert.deepEqual(input, bytes);
    return { model, documents: [record], inputTokens: 10, outputTokens: 20 };
  });
  assert.deepEqual(db.file(added.hash).reading?.records, [record]);
  assert.equal(db.file(added.hash).reading?.notes.length, 0);
  await assert.rejects(
    analyze(db, added.hash, 1, async () => {
      throw Error("must not send");
    }),
    /já tem registos/,
  );
});

test("local app refuses foreign origins, missing authorization and unknown PDF paths", async (t) => {
  const db = fixture(t);
  let code = "";
  const email = "clara@example.com";
  const server = application(
    db,
    { owner: email, domain: "example.test" },
    {
      async sendCode(_, digits) {
        code = digits;
      },
      async *list() {},
      async message() {
        throw Error("unexpected message");
      },
      async attachment() {
        throw Error("unexpected attachment");
      },
    },
  );
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const addr = server.address();
  assert.ok(addr && typeof addr !== "string");
  const url = "http://127.0.0.1:" + addr.port;
  const options = {
    method: "POST",
    headers: { origin: url, "x-arquivo": "1" },
    body: JSON.stringify({ month: "2025-01", scope: "month", term: "" }),
  };
  assert.equal((await fetch(url + "/collection", options)).status, 401);
  const challenge = await fetch(url + "/auth/start", {
    ...options,
    body: JSON.stringify({ email }),
  });
  const { id } = await challenge.json();
  const login = await fetch(url + "/auth/verify", {
    ...options,
    body: JSON.stringify({ email, id, code }),
  });
  const cookie = login.headers.get("set-cookie")!.split(";")[0];
  const html = await (await fetch(url, { headers: { cookie } })).text();
  const tag = /name="arquivo" content="(.*?)"/.exec(html)![1];
  Object.assign(options.headers, { cookie, "x-session": tag });
  assert.equal((await fetch(url + "/collection", options)).status, 200);
  assert.equal(
    (
      await fetch(url + "/collection", {
        ...options,
        headers: { ...options.headers, origin: "https://other.invalid" },
      })
    ).status,
    403,
  );
  assert.equal(
    (await fetch(url + "/collection", { ...options, headers: { origin: url } }))
      .status,
    403,
  );
  const hash = db.addFile(pdf("XXX"), 1, null);
  assert.equal(
    (
      await fetch(url + "/read", {
        ...options,
        body: JSON.stringify({ hash, version: 0 }),
      })
    ).status,
    400,
  );
  assert.equal(
    (await fetch(url + "/pdf/" + "b".repeat(64), { headers: { cookie } }))
      .status,
    404,
  );
  assert.equal((await fetch(url + "/pdf/" + hash)).status, 401);
  assert.equal((await fetch(url + "/pdf/" + hash + "/1")).status, 401);
  assert.equal(
    (await fetch(url + "/pdf/" + hash, { headers: { cookie } })).status,
    200,
  );
  assert.equal(
    (await fetch(url + "/pdf/" + hash)).headers.get("cache-control"),
    "no-store",
  );
});
