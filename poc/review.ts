import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Fiscal } from "./fields.ts";
import type { Extracted } from "./gemini.ts";
import { archive, type Entry } from "./archive.ts";
import type { Audit } from "./score.ts";
import { corpus } from "./pdf.ts";
import type { Check } from "../src/verify.ts";
import type { Suggestion } from "../src/gemini.ts";
import type { VerifiedEntry } from "./reconcile.ts";

type Document = Entry | VerifiedEntry;
const labels = {
  invoice: "Fatura",
  invoice_receipt: "Fatura-recibo",
  credit_note: "Nota de crédito",
  receipt: "Recibo",
};
type Token = { scope: string[]; name: string; value: string | number };
function css(): string {
  const groups = ["colors", "typography", "layout"].flatMap((file) => {
    const data = execFileSync(
      "elyx",
      ["tokens", "design/tokens/" + file + ".elyx"],
      { encoding: "utf8" },
    );
    return JSON.parse(data).tokens as Token[];
  });
  const vars = groups
    .filter((t) => ["size", "color", "layout"].includes(t.scope[0]))
    .map(
      (t) =>
        "--elyx-" +
        t.scope[0] +
        "-" +
        t.name +
        ":" +
        t.value +
        (typeof t.value === "number" ? "px" : "") +
        ";",
    )
    .join("");
  const fonts = ["inter-400", "inter-600", "ibm-plex-mono-500"].map((file) => {
    const name = file.startsWith("inter") ? "Inter" : "Plex";
    const data = readFileSync(
      "design/resources/fonts/" + file + ".woff2",
    ).toString("base64");
    return `@font-face{font-family:${name};font-weight:${file.slice(-3)};src:url(data:font/woff2;base64,${data}) format("woff2")}`;
  });
  return (
    ":root{" +
    vars +
    "}" +
    fonts.join("") +
    readFileSync("poc/review.css", "utf8")
  );
}

function escape(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function display(value: string | null): string {
  return value?.trim() ? escape(value) : "—";
}

function total(fact: Extracted | Fiscal): string {
  if (!fact.total) return "—";
  const amount = display(fact.total).replace(".", ",");
  const currency = "currency" in fact ? fact.currency : null;
  return currency ? amount + " " + display(currency) : amount;
}

// @elyx design/blocks/breakdown.elyx#record
export function record(fact: Extracted | Fiscal | Suggestion): string {
  const kind =
    "category" in fact
      ? labels[fact.category] +
        (fact.type && fact.type !== labels[fact.category]
          ? "<small>" + display(fact.type) + "</small>"
          : "")
      : display(fact.type);
  const name =
    "supplier" in fact && fact.supplier
      ? "<small>" + display(fact.supplier) + "</small>"
      : "";
  const tax = fact.supplierTaxId
    ? "<small>NIF " + display(fact.supplierTaxId) + "</small>"
    : "";
  return `<div class="record"><span>${kind}</span><strong>${display(fact.number)}${name}${tax}</strong><time>${display(fact.issued)}</time><span>${total(fact)}</span></div>`;
}

function missingTotal(doc: Entry): boolean {
  return doc.records.some((r) => r.total === null);
}

const fieldName = {
  supplier: "Emitente",
  supplierTaxId: "NIF",
  issued: "Emissão",
  total: "Total",
  number: "Número",
  currency: "Moeda",
};

export function assessment(audit: Audit, raw?: Extracted[]): string {
  const suggestion =
    raw?.length === 1 && audit.matches.length <= 1 ? raw[0] : undefined;
  const type = suggestion?.type
    ? "<p>Tipo lido pelo Gemini · " + display(suggestion.type) + "</p>"
    : "";
  const checks = audit.matches.flatMap((m, i) => {
    const diffs = m.fields.filter(
      (f) => f.status === "wrong" || f.status === "missing",
    );
    const prefix = audit.matches.length > 1 ? String(i + 1) + " · " : "";
    return diffs.map((f) => {
      const format = (s: string | null) =>
        f.key === "total" ? display(s).replace(".", ",") : display(s);
      return `<div><span>${prefix}${fieldName[f.key]}</span><span>${format(suggestion?.[f.key] ?? null)}</span><span>${format(f.actual)}</span><strong>${format(f.value)}</strong></div>`;
    });
  });
  const unknown = audit.matches.flatMap((m) =>
    m.fields.filter((f) => f.status === "unknown").map((f) => fieldName[f.key]),
  );
  const extra = audit.extra
    ? `<p>Registos sem correspondência na referência · ${audit.extra}</p>`
    : "";
  const caption = checks.length
    ? '<div class="compare"><div><span>Campo</span><span>Gemini</span><span>Arquivo</span><strong>Referência</strong></div>' +
      checks.join("") +
      "</div>"
    : extra
      ? ""
      : "<p>Sem diferenças nos campos verificados.</p>";
  const skip = unknown.length
    ? "<p>Sem referência inequívoca · " +
      [...new Set(unknown)].join(", ") +
      "</p>"
    : "";
  return '<div class="assessment">' + type + extra + caption + skip + "</div>";
}

function showChecks(doc: VerifiedEntry): string {
  const names = { ...fieldName, type: "Tipo", category: "Categoria" };
  const reasons = {
    qr: "QR fiscal",
    printed: "PDF",
    missing: "Em falta",
    invalid: "A confirmar",
    support: "Possível anexo de apoio",
    reference: "Fatura mencionada no recibo",
  };
  const format = (check: Check, value: string | null) =>
    check.field === "total" ? display(value).replace(".", ",") : display(value);
  const rows = doc.checks.map((c) => {
    const prefix =
      (doc.result?.documents.length ?? 0) > 1 ? c.record + " · " : "";
    const proposed =
      c.field === "category" && c.proposed && Object.hasOwn(labels, c.proposed)
        ? labels[c.proposed as Suggestion["category"]]
        : format(c, c.proposed);
    return `<div><span>${prefix}${names[c.field]}</span><span>${proposed}</span><strong>${format(c, c.observed)}</strong><span>${reasons[c.reason]}</span></div>`;
  });
  const conflicts = rows.length
    ? '<div class="compare"><div><span>Campo</span><span>Gemini</span><span>Original</span><span>Verificação</span></div>' +
      rows.join("") +
      "</div>"
    : "";
  const codes = doc.fiscal.length
    ? "<p>QR fiscal</p>" + doc.fiscal.map(record).join("")
    : "";
  return conflicts + codes;
}

export function section(doc: Document, index: number, audit?: Audit): string {
  const verified = "checks" in doc ? doc : undefined;
  if (!/^[a-f0-9]{64}$/.test(doc.sha256)) throw Error("Invalid PDF reference");
  const count = doc.records.length;
  const kind =
    count > 1
      ? "multi"
      : count
        ? "one"
        : doc.source === "pending"
          ? "pending"
          : "empty";
  const origin =
    doc.source === "qr"
      ? "QR fiscal"
      : doc.source === "pending"
        ? "Por ler"
        : verified?.review
          ? "A conferir"
          : verified?.fiscal.length
            ? "Gemini + QR"
            : "Gemini";
  const name =
    doc.records[0]?.supplier ||
    (doc.records[0]?.supplierTaxId
      ? "NIF " + doc.records[0].supplierTaxId
      : null);
  const title =
    name ?? doc.records[0]?.number ?? "PDF " + doc.sha256.slice(0, 8);
  const label =
    count === 0
      ? doc.source === "pending"
        ? "Leitura em falta"
        : "Sem registos"
      : count === 1
        ? doc.records[0].total
          ? total(doc.records[0])
          : "Sem total"
        : count + " registos";
  const heading =
    doc.source === "qr"
      ? "Dados do QR fiscal"
      : doc.source === "pending"
        ? "Leitura por concluir"
        : count
          ? "Sugestões do Gemini"
          : verified?.review
            ? "Conferir o original"
            : "Sem registos no arquivo";
  const hasName = doc.source === "qr" && doc.records.some((r) => r.supplier);
  const note = hasName
    ? "<p>O nome sugerido pelo Gemini aparece no texto do PDF. Os restantes campos vêm do QR. A moeda não foi extraída do código.</p>"
    : "";
  const messages = doc.notes.map((n) => "<p>" + escape(n) + "</p>").join("");
  return `<details ${verified ? `data-fiscal="${!!verified.fiscal.length}" ` : ""}data-kind="${kind}" data-wrong="${!!audit?.wrong}" data-incomplete="${!!audit?.missing}" data-missing-total="${missingTotal(doc)}" data-source="${doc.source}" data-note="${audit ? audit.wrong || audit.missing : (verified?.review ?? Boolean(doc.notes.length))}"><summary><span>${String(index + 1).padStart(3, "0")}</span><b>${escape(title)}</b><span>${origin}</span><span>${label}</span></summary>
  <div class="inside">
  <div class="heading"><b>${heading}</b><a href="${verified ? "../../" : ""}pdf/${doc.sha256}.pdf" target="_blank" rel="noopener noreferrer">Abrir original ↗</a></div>
  ${count ? '<div class="record titles"><span>Tipo</span><span>Número e emitente</span><span>Emissão</span><span>Total</span></div>' + doc.records.map(record).join("") : ""}
  ${audit ? assessment(audit, doc.result?.documents) : verified ? showChecks(verified) : ""}
  ${note}${messages}
  ${!count && !messages && !verified?.checks.length ? "<p>O Gemini não identificou uma fatura, nota de crédito ou recibo.</p>" : ""}
  ${count > 1 ? "<p>Confere cada total em separado.</p>" : ""}
  <small>${verified ? "Receção " + escape(verified.received.join(" · ")) + " · " : ""}PDF ${doc.sha256.slice(0, 8)} · ${doc.pages ?? "—"} pág.</small>
  </div></details>`;
}

export async function generate(root: string): Promise<void> {
  writeReview(root, await archive(root));
}
export function writeReview(
  root: string,
  docs: Document[],
  audit?: Map<string, Audit>,
) {
  if (audit && docs.some((d) => !audit.has(d.sha256)))
    throw Error("Missing comparison");

  if (!docs.length) throw Error("No development documents");
  const verified = "checks" in docs[0];
  const count = (fn: (d: Document) => boolean) => docs.filter(fn).length;
  const qr = count((d) => (verified ? d.fiscal.length > 0 : d.source === "qr"));
  const suggested = count((d) => d.source === "gemini" && d.records.length > 0);
  const pending = count((d) => d.source === "pending");
  const filters = audit
    ? [
        ["all", "Todos", docs.length],
        ["wrong", "Divergências", count((d) => !!audit.get(d.sha256)?.wrong)],
        [
          "incomplete",
          "Completar",
          count((d) => !!audit.get(d.sha256)?.missing),
        ],
        ["qr", "QR fiscal", qr],
        ["model", "Sem QR", docs.length - qr],
        ["empty", "Sem registos", count((d) => !d.records.length)],
      ]
    : [
        ["all", "Todos", docs.length],
        ...(verified
          ? [
              ["check", "A conferir", count((d) => "checks" in d && d.review)],
              ["fiscal", "Com QR", qr],
            ]
          : [
              ["qr", "QR fiscal", qr],
              ["gemini", "Sugestões", suggested],
            ]),
        ["multi", "Vários", count((d) => d.records.length > 1)],
        ...(verified
          ? []
          : [["check", "Com avisos", count((d) => d.notes.length > 0)]]),
        ["unpriced", "Sem total", count(missingTotal)],
        [
          "empty",
          "Sem registos",
          count((d) => d.source !== "pending" && !d.records.length),
        ],
        ...(pending ? [["pending", "Por ler", pending]] : []),
      ];
  const items = docs.map((doc) => {
    const { sha256, source, records, notes } = doc;
    return JSON.stringify({
      sha256,
      source,
      records,
      notes,
      ...("checks" in doc && {
        received: doc.received,
        review: doc.review,
        checks: doc.checks,
        fiscal: doc.fiscal,
      }),
    });
  });
  writeFileSync(join(root, "readings.jsonl"), items.join("\n") + "\n", {
    mode: 0o600,
  });
  const mark = readFileSync("design/resources/assets/postmark.svg").toString(
    "base64",
  );
  const html = `<!doctype html><html lang="pt-PT"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
 <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src data:; base-uri 'none'; form-action 'none'">
 <title>Arquivo · Conferência local</title><style>${css()}${verified ? 'main:has(input[value="fiscal"]:checked) details:not([data-fiscal="true"]) {display:none}' : ""}</style>
 <header><div><strong><img alt="" src="data:image/svg+xml;base64,${mark}">MailToBills</strong><span>ARQUIVO &nbsp; / &nbsp; ENSAIO LOCAL</span></div></header>
 <main><h1>${audit ? "Conferir o teste cego" : "Conferir documentos"}</h1>
 <p>${docs.length} PDFs ${audit ? "de avaliação" : verified ? "do ensaio local" : "de desenvolvimento"} · ${qr} com QR fiscal · ${suggested} com sugestões do Gemini</p>
 <fieldset><legend>Filtrar por resultado</legend>
 ${filters.map(([value, name, n]) => `<label><input type="radio" name="scope" value="${value}" ${value === "all" ? "checked" : ""}>${name} <span>${n}</span></label>`).join("")}</fieldset>
 <div class="list">${docs.map((d, i) => section(d, i, audit?.get(d.sha256))).join("")}</div>
 <footer>${audit ? "Os filtros de divergências e campos por completar podem incluir o mesmo PDF. O travessão indica um campo em branco. " : ""}As sugestões precisam de conferência. O total pode diferir do saldo a pagar. A leitura preserva os originais.</footer>
 </main></html>`;
  writeFileSync(join(root, "review.html"), html, { mode: 0o600 });
}
if (import.meta.main) {
  await generate(corpus());
  console.log("Created private review.html and readings.jsonl.");
}
