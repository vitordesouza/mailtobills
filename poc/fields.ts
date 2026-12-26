export type Fiscal = {
  supplierTaxId: string;
  type: string;
  issued: string;
  number: string;
  total: string;
};

// Conservative subset of the Portuguese AT QR specification. Never return the buyer.
export function fiscalCode(raw: string): Fiscal | null {
  const values = new Map<string, string>();
  for (const piece of raw.split("*")) {
    const i = piece.indexOf(":");
    if (i < 1 || values.has(piece.slice(0, i))) return null;
    values.set(piece.slice(0, i), piece.slice(i + 1).trim());
  }
  const get = (k: string) => values.get(k) ?? "";
  const issued = get("F").replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3");
  if (
    !/^\d{8}$/.test(get("F")) ||
    Number.isNaN(Date.parse(issued)) ||
    new Date(issued).toISOString().slice(0, 10) !== issued
  )
    return null;
  if (
    !/^\d{9}$/.test(get("A")) ||
    !/^[A-Z]{2,3}$/.test(get("D")) ||
    !get("G") ||
    !/^-?\d{1,15}\.\d{2}$/.test(get("O")) ||
    (get("O").startsWith("-") && get("D") !== "NC") ||
    !get("B") ||
    !get("C") ||
    !get("E")
  )
    return null;
  return {
    supplierTaxId: get("A"),
    type: get("D"),
    issued,
    number: get("G"),
    total: get("O"),
  };
}

export function uniqueFiscal(codes: string[]): Fiscal[] {
  const found = new Map<string, Fiscal>();
  for (const raw of codes) {
    const facts = fiscalCode(raw);
    if (facts) found.set(JSON.stringify(facts), facts);
  }
  return [...found.values()];
}

export function evidence(text: string, facts: Fiscal) {
  const compact = text.toUpperCase().replace(/\s/g, "");
  const [year, month, day] = facts.issued.split("-");
  const matches =
    text.match(
      /(?<![\d-])-?(?:\d{1,3}(?:[., \u00a0]\d{3})+|\d+)[.,]\d{2}(?!\d)/g,
    ) ?? [];
  const amounts = matches.map(
    (v) => v.slice(0, -3).replace(/[^0-9-]/g, "") + "." + v.slice(-2),
  );
  return {
    supplierTaxId: compact.includes(facts.supplierTaxId),
    number: compact.includes(facts.number.toUpperCase().replace(/\s/g, "")),
    issued: [year + month + day, day + month + year].some((d) =>
      compact.replace(/[./-]/g, "").includes(d),
    ),
    total: amounts.includes(facts.total),
  };
}

// Multiset recall. Extra OCR words do not improve the match.
export function wordRecall(reference: string, observed: string): number | null {
  const words = (s: string) =>
    s
      .normalize("NFKC")
      .toLowerCase()
      .match(/[\p{L}\p{N}_]+/gu) ?? [];
  const expected = words(reference);
  if (!expected.length) return null;
  const available = new Map<string, number>();
  for (const word of words(observed))
    available.set(word, (available.get(word) ?? 0) + 1);
  let matches = 0;
  for (const word of expected) {
    const count = available.get(word) ?? 0;
    if (count) {
      matches++;
      available.set(word, count - 1);
    }
  }
  return matches / expected.length;
}
