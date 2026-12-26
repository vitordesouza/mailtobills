import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  development,
  model,
  rows,
  type Baseline,
  type Extracted,
} from "./gemini.ts";
import { openPDF } from "./pdf.ts";
import type { Fiscal } from "./fields.ts";

type Document = Baseline & { pages: number; qrCount: number; error?: string };
type Result = {
  model: string;
  documents: Extracted[];
  inputTokens: number;
  outputTokens: number;
};
export type Reading = {
  source: "qr" | "gemini" | "pending";
  records: Extracted[];
  notes: string[];
};
type Span = { v: string; x: number; y: number };
export type Page = Span[];
const normalized = (value: string | null) =>
  value?.normalize("NFKC").toUpperCase().replace(/\s/g, "") ?? "";
const label = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").trim();

function invoiceTotals(pages: Page[]): Set<string> {
  const amounts = new Set<string>();
  for (const page of pages) {
    for (const item of page) {
      if (
        !/^(?:valor total da fac?tura|total da fac?tura|invoice total|grand total)\s*:?$/i.test(
          item.v,
        )
      )
        continue;
      const right = page
        .filter(
          (p) =>
            p.x > item.x &&
            Math.abs(p.y - item.y) < 2 &&
            /^-?\d+[.,]\d{2}$/.test(p.v),
        )
        .sort((a, b) => b.x - a.x)[0];
      if (right) amounts.add(right.v.replace(",", "."));
    }
  }
  return amounts;
}

function supported(type: string | null) {
  const name = label(type ?? "");
  return (
    /^(ft|fr|nc|fs|rg|rc|nf-?e|nfs-?e|nota fiscal|fac?tura|recibo|invoice|tax invoice|receipt|nota de credito|credit note)\b/.test(
      name,
    ) && !/\b(pro[ -]?forma|estimate|orcamento)\b/.test(name)
  );
}

// Keep the QR authoritative. Use a proposed name only when both issuer and full number identify one record.
export function matchQR(fact: Fiscal, suggestions: Extracted[]) {
  const matches = suggestions.filter(
    (s) =>
      normalized(s.supplierTaxId).replace(/^PT/, "") === fact.supplierTaxId &&
      normalized(s.number) === normalized(fact.number),
  );
  return matches.length === 1 ? matches[0] : null;
}

export function readArchive(
  fiscal: Fiscal[],
  suggestions: Extracted[] | undefined,
  pages: Page[] = [],
): Reading {
  const notes = new Set<string>();
  if (fiscal.length) {
    const records = fiscal.map((f) => {
      const match = matchQR(f, suggestions ?? []);
      if (
        suggestions &&
        (!match || match.total !== f.total || match.issued !== f.issued)
      )
        notes.add(
          "Há diferenças na leitura do Gemini. Prevalecem os dados do QR.",
        );
      return { ...f, supplier: null, currency: null };
    });
    if (suggestions && suggestions.length !== fiscal.length)
      notes.add("O número de registos propostos difere do QR.");
    return { source: "qr", records, notes: [...notes] };
  }
  if (!suggestions)
    return {
      source: "pending",
      records: [],
      notes: ["Não há QR fiscal utilizável nem resposta guardada do Gemini."],
    };
  const records: Extracted[] = [];
  const text = pages
    .flat()
    .map((s) => s.v)
    .join(" ");
  const head = label(pages[0]?.map((s) => s.v).join(" ") ?? "");
  const totals = invoiceTotals(pages);
  for (const guess of suggestions) {
    if (!supported(guess.type)) {
      notes.add(
        "O tipo de documento sugerido ficou fora das faturas, notas de crédito e recibos.",
      );
      continue;
    }
    if (
      /\b(resumo das condicoes|informacao pre-contratual|condicoes gerais do contrato)\b/.test(
        head,
      ) &&
      !/\b(fac?tura (n|numero)|invoice number|total da fac?tura)\b/.test(head)
    ) {
      notes.add(
        "O documento apresenta condições contratuais sem identificação de fatura.",
      );
      continue;
    }
    const item = { ...guess };
    if (
      !item.total ||
      !/^-?\d{1,15}\.\d{2}$/.test(item.total) ||
      (suggestions.length === 1 && totals.size > 0 && !totals.has(item.total))
    ) {
      notes.add(
        "Total ausente ou em conflito com o valor impresso. Confere o original.",
      );
      item.total = null;
    }
    if (item.currency && !hasCurrency(text, item.currency)) {
      item.currency = null;
      notes.add("Moeda sem indicação explícita no texto.");
    }
    if (
      item.issued &&
      (!/^\d{4}-\d\d-\d\d$/.test(item.issued) ||
        !Number.isFinite(Date.parse(item.issued)) ||
        new Date(item.issued).toISOString().slice(0, 10) !== item.issued)
    )
      item.issued = null;
    if (!item.number || !item.issued || !item.supplier)
      notes.add("Falta identificar o emitente, a data ou o número.");
    records.push(item);
  }
  return { source: "gemini", records, notes: [...notes] };
}

function hasCurrency(text: string, code: string) {
  if (!/^[A-Z]{3}$/.test(code)) return false;
  return (
    new RegExp("\\b" + code + "\\b", "i").test(text) ||
    (code === "EUR" && /€|\beuros?\b/i.test(text)) ||
    (code === "BRL" && /R\$|\breais\b/i.test(text)) ||
    (code === "USD" && /US\$/i.test(text))
  );
}

async function layout(root: string, sha256: string): Promise<Page[]> {
  const task = openPDF(root, sha256 + ".pdf");
  try {
    const doc = await task.promise;
    const pages: Page[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const { items } = await page.getTextContent();
      pages.push(
        items.flatMap((i) =>
          "str" in i && i.str.trim()
            ? [{ v: i.str.trim(), x: i.transform[4], y: i.transform[5] }]
            : [],
        ),
      );
      page.cleanup();
    }
    return pages;
  } finally {
    await task.destroy();
  }
}

// A single invoice sometimes omits a series prefix on paper. Use that
// suggestion only for the name and only if date, issuer and total all agree.
export function nameCandidate(
  fact: Fiscal,
  fiscalCount: number,
  guesses: Extracted[],
) {
  const exact = matchQR(fact, guesses);
  if (exact) return exact.supplier;
  if (fiscalCount !== 1 || guesses.length !== 1) return null;
  const g = guesses[0];
  return normalized(g.supplierTaxId).replace(/^PT/, "") ===
    fact.supplierTaxId &&
    g.total === fact.total &&
    g.issued === fact.issued
    ? g.supplier
    : null;
}
const keyForName = (s: string) =>
  label(s)
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
export function confirmedName(names: Set<string> | undefined, text: string) {
  if (names?.size !== 1) return null;
  const name = [...names][0],
    key = keyForName(name);
  return key.length >= 4 &&
    (" " + keyForName(text) + " ").includes(" " + key + " ")
    ? name
    : null;
}

export async function archive(root: string) {
  const all = rows<Document>(join(root, "baseline.jsonl"));
  const split = join(root, "split.jsonl");
  const selected = existsSync(split)
    ? development(all, rows(join(root, "split.jsonl")))
    : all;

  const names = new Map<string, Set<string>>();
  const inputs = selected.map((doc) => {
    if (!/^[a-f0-9]{64}$/.test(doc.sha256))
      throw Error("Invalid PDF reference");
    const path = join(root, model, doc.sha256 + ".json");
    const result: Result | undefined = existsSync(path)
      ? JSON.parse(readFileSync(path, "utf8"))
      : undefined;
    if (result && result.model !== model) throw Error("Unexpected model");
    for (const f of doc.fiscal ?? []) {
      const candidate = nameCandidate(
        f,
        doc.fiscal.length,
        result?.documents ?? [],
      );
      if (!candidate) continue;
      const options = names.get(f.supplierTaxId) ?? new Set<string>();
      options.add(candidate);
      names.set(f.supplierTaxId, options);
    }
    return { ...doc, result };
  });
  const output = [];
  for (const doc of inputs) {
    const fiscal = doc.fiscal ?? [];
    const needName = fiscal.some((f) => names.has(f.supplierTaxId));
    let pages: Page[] = [];
    const needsText =
      needName || (!fiscal.length && doc.result?.documents.length);
    let unavailable = false;
    if (needsText) {
      try {
        pages = await layout(root, doc.sha256);
      } catch {
        unavailable = true;
      }
    }
    const reading = readArchive(
      fiscal,
      unavailable ? undefined : doc.result?.documents,
      pages,
    );
    if (unavailable || doc.error)
      reading.notes = ["Não foi possível verificar o original. Confere o PDF."];
    if (needName) {
      const text = pages
        .flat()
        .map((p) => p.v)
        .join(" ");
      for (const row of reading.records)
        if (row.supplierTaxId)
          row.supplier = confirmedName(names.get(row.supplierTaxId), text);
    }
    output.push({ ...doc, ...reading });
  }
  return output;
}
export type Entry = Awaited<ReturnType<typeof archive>>[number];
