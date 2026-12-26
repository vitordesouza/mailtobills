export type Page = { v: string; x: number; y: number }[];
// Inspect printed labels, not arbitrary amounts that may be the previous balance.
export function printed(pages: Page[]) {
  const totals = new Set<string>();
  for (const page of pages) {
    for (const label of page) {
      if (
        !/^(?:(?:valor )?total da fac?tura|invoice total|grand total)\s*:?$/i.test(
          label.v,
        )
      )
        continue;
      const amount = page
        .filter(
          (p) =>
            p.x > label.x &&
            Math.abs(p.y - label.y) < 2 &&
            /^-?\d+[.,]\d{2}$/.test(p.v),
        )
        .sort((a, b) => b.x - a.x)[0];
      if (amount) totals.add(amount.v.replace(",", "."));
    }
  }
  const lines = pages.map((page) => page.map((item) => item.v).join(" "));
  const text = lines.join("\n");
  const head = (lines[0] ?? "").normalize("NFD").replace(/\p{M}/gu, "");
  return {
    totals: [...totals],
    text,
    paymentRows:
      pages.length === 1
        ? /\bvalor pendente\b.{0,60}?\bpago\b.{0,30}?\b(fatura .+)/i.exec(
            text.replace(/\s+/g, " "),
          )?.[1]
        : undefined,
    contract:
      /\b(resumo das condicoes|informacao pre-contratual|condicoes gerais do contrato)\b/i.test(
        head,
      ) &&
      !/\b(fac?tura (n|numero)|invoice number|total da fac?tura)\b/i.test(head),
  };
}
