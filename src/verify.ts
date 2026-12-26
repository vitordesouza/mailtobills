import type { Suggestion } from "./gemini.ts";

export type Fiscal = {
  supplierTaxId: string;
  type: string;
  number: string;
  issued: string;
  total: string;
};
export type Evidence = {
  fiscal: Fiscal[];
  totals?: string[];
  text?: string;
  paymentRows?: string;
  contract?: boolean;
  unreadable?: boolean;
};

const fiscalTypes: Record<string, Suggestion["category"]> = {
  FT: "invoice",
  FS: "invoice",
  FR: "invoice_receipt",
  NC: "credit_note",
  RG: "receipt",
  RC: "receipt",
};
const compact = (s: string | null) =>
  s
    ?.normalize("NFKC")
    .toUpperCase()
    .replace(/[\s./-]/g, "") ?? "";
const taxId = (s: string | null) => compact(s).replace(/^PT(?=\d{9}$)/, "");
const identity = (d: Suggestion | Fiscal) =>
  taxId(d.supplierTaxId) && compact(d.number)
    ? taxId(d.supplierTaxId) + "|" + compact(d.number)
    : null;

function isSupport(label: string | null) {
  // Contradictory labels are reviewable, never a whitelist of invoice languages.
  return /^(?:(?:[\p{L}]+-)?ticket|bilhete|t[íi]tulo de transporte|boleto|(?:guia de )?(?:remessa|transporte|entrega)|delivery note|comprovativo de pagamento|pro[ -]?forma(?: invoice)?|fatura pro[ -]?forma)$/iu.test(
    label?.trim() ?? "",
  );
}

const validDate = (s: string) =>
  /^\d{4}-\d\d-\d\d$/.test(s) &&
  Number.isFinite(Date.parse(s)) &&
  new Date(s).toISOString().slice(0, 10) === s;
const currencies = new Set(Intl.supportedValuesOf("currency"));

export type Check = {
  record: number;
  field: keyof Suggestion;
  reason: "missing" | "invalid" | "printed" | "qr" | "support" | "reference";
  proposed: string | null;
  observed: string | null;
};

export function verify(
  suggestions: Suggestion[] | undefined,
  evidence: Evidence,
) {
  const { fiscal, totals = [], text = "" } = evidence;
  const bareDollar =
    text.includes("$") && !/\bUSD\b|US\$|US dollars?/i.test(text);
  const records: Suggestion[] = [];
  const checks: Check[] = [];
  const notes = new Set<string>();
  const paired = new Set<Fiscal>();
  const candidates = suggestions ?? [];
  const receipt =
    fiscal.length === 1 &&
    fiscalTypes[fiscal[0].type] === "receipt" &&
    candidates.some((d) => identity(d) === identity(fiscal[0]))
      ? fiscal[0]
      : undefined;
  if (!suggestions)
    notes.add("Leitura por concluir. O original continua disponível.");
  if (evidence.unreadable)
    notes.add("Não foi possível verificar o texto do PDF.");
  for (const [i, raw] of candidates.entries()) {
    const item = { ...raw };
    const check = (
      field: keyof Suggestion,
      reason: Check["reason"],
      observed: string | null = null,
    ) =>
      checks.push({
        record: i + 1,
        field,
        reason,
        proposed: raw[field],
        observed,
      });
    if ((isSupport(item.type) || evidence.contract) && !fiscal.length) {
      check("type", "support");
      continue;
    }
    // A receipt's settlement table can refer to an older invoice.
    if (
      receipt &&
      item.category === "invoice" &&
      item.number &&
      item.issued &&
      validDate(item.issued) &&
      item.issued < receipt.issued &&
      taxId(item.supplierTaxId) === taxId(receipt.supplierTaxId) &&
      item.total === receipt.total &&
      evidence.paymentRows &&
      (evidence.paymentRows.toUpperCase() + " ").startsWith(
        "FATURA " + item.number.toUpperCase() + " ",
      )
    ) {
      check("number", "reference");
      continue;
    }
    const key = identity(item);
    const duplicate =
      key && candidates.filter((s) => identity(s) === key).length > 1;
    if (duplicate)
      notes.add(
        "Há números repetidos para o mesmo emitente. Confere os registos.",
      );
    const matching =
      key && !duplicate ? fiscal.filter((f) => identity(f) === key) : [];
    // In a single pair we can expose mismatches, even when the keys disagree.
    const qr =
      matching.length === 1
        ? matching[0]
        : fiscal.length === 1 && candidates.length === 1
          ? fiscal[0]
          : undefined;
    if (qr) {
      paired.add(qr);
      if (fiscalTypes[qr.type] !== item.category)
        check("category", "qr", qr.type);
      if (taxId(item.supplierTaxId) !== taxId(qr.supplierTaxId))
        check("supplierTaxId", "qr", qr.supplierTaxId);
      if (compact(item.number) !== compact(qr.number))
        check("number", "qr", qr.number);
      if (item.issued !== qr.issued) check("issued", "qr", qr.issued);
    } else if (fiscal.length)
      notes.add("Há sugestões sem correspondência única no QR fiscal.");

    for (const field of [
      "supplier",
      "supplierTaxId",
      "number",
      "issued",
      "total",
      "currency",
    ] as const) {
      const value = item[field]?.trim() || null;
      item[field] = value;
      if (!value) {
        if (!qr || field === "currency" || field === "supplier")
          check(field, "missing");
        continue;
      }
      if (
        (field === "issued" && !validDate(value)) ||
        (field === "currency" &&
          (!currencies.has(value) || (value === "USD" && bareDollar))) ||
        (field === "total" &&
          (!/^-?\d{1,15}\.\d{2}$/.test(value) ||
            (value.startsWith("-") && item.category !== "credit_note")))
      ) {
        check(field, "invalid");
        item[field] = null;
      }
    }
    // Keep an explicit PT. Drop a guessed prefix only when the exact digits are printed alone.
    const nif = compact(item.supplierTaxId);
    if (
      /^PT\d{9}$/.test(nif) &&
      !compact(text).includes(nif) &&
      new RegExp(
        "(?<!\\d)" + nif.slice(2).split("").join("[ .-]*") + "(?!\\d)",
      ).test(text)
    ) {
      item.supplierTaxId = nif.slice(2);
    }
    if (
      item.total === "0.00" &&
      /\b(?:credits?|créditos?)\b/i.test(text) &&
      !qr
    ) {
      check("total", "invalid");
      item.total = null;
    }
    if (qr && raw.total !== qr.total) {
      check("total", "qr", qr.total);
      item.total = null;
    }
    if (
      candidates.length === 1 &&
      totals.length &&
      (totals.length > 1 || !totals.includes(raw.total ?? ""))
    ) {
      check("total", "printed", totals.join(" / "));
      item.total = null;
    }
    records.push(item);
  }
  if (paired.size !== fiscal.length)
    notes.add(
      "Há registos do QR sem correspondência única. Confere o original.",
    );
  return {
    source: suggestions ? ("gemini" as const) : ("pending" as const),
    records,
    checks,
    notes: [...notes],
    review: checks.length > 0 || notes.size > 0,
  };
}
