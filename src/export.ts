import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Problem, pending, type Archive, type Document } from "./store.ts";

const types = {
  invoice: "Fatura",
  invoice_receipt: "Fatura-recibo",
  credit_note: "Nota de crédito",
  receipt: "Recibo",
};
export function csv(rows: string[][]) {
  return (
    "\uFEFF" +
    rows
      .map((row) =>
        row
          .map((cell) => {
            // Spreadsheet software may evaluate a formula even in a quoted cell.
            const value =
              /^\s*[=+@-]/.test(cell) && !/^-\d+[.,]\d{2}$/.test(cell)
                ? "'" + cell
                : cell;
            return '"' + value.replaceAll('"', '""') + '"';
          })
          .join(";"),
      )
      .join("\r\n") +
    "\r\n"
  );
}
export function mainFiles(docs: Document[]) {
  const seen = new Set<string>();
  return docs.flatMap((d) => {
    const f = d.files.find((file) => file.hash === d.main);
    if (!f) throw new Problem("Falta a seleção do PDF principal.", 409);
    if (seen.has(f.hash)) return [];
    seen.add(f.hash);
    return [{ d, f }];
  });
}
export function exportMonth(
  store: Archive,
  month: string,
  stamp: string,
  extra: unknown = [],
) {
  const current = store.collection(month);
  if (current.stamp !== stamp)
    throw new Problem("A coleção mudou. Atualiza antes de exportar.", 409);
  const items = mainFiles(current.docs);
  if (
    !Array.isArray(extra) ||
    !extra.every((value) => typeof value === "string")
  )
    throw new Problem("Seleção inválida.");
  const others = new Set(extra);
  for (const { f } of items) others.delete(f.hash);
  for (const d of current.docs) {
    for (const f of d.files) {
      if (others.delete(f.hash)) items.push({ d, f });
    }
  }
  if (others.size)
    throw new Problem("Há um anexo fora do mês selecionado.", 409);
  if (!items.length) throw new Problem("Este mês ainda não tem PDFs.");
  const dir = mkdtempSync(join(store.root, ".export-"));
  const manifest = [
    ["PDF", "Original", "Receção", "Origem", "Estado", "Registos confirmados"],
  ];
  const records = [
    ["PDF", "Tipo", "Fornecedor", "NIF", "Número", "Emissão", "Total", "Moeda"],
  ];
  const index = ["manifest.csv", "registos.csv"];
  try {
    for (const [i, { d, f }] of items.entries()) {
      const name =
        month + "-" + String(items.length - i).padStart(3, "0") + ".pdf";
      let bytes: Buffer;
      try {
        bytes = store.original(f.hash);
      } catch {
        throw new Problem(
          "Falta o original de " + f.name + ". Não foi criado um ZIP parcial.",
          409,
        );
      }
      writeFileSync(join(dir, name), bytes, { mode: 0o600 });
      index.push(name);
      const status =
        f.confirmed !== null
          ? "Confirmado"
          : pending(f)
            ? "A conferir"
            : f.reading?.records.length
              ? "Sugestão"
              : "Só original";
      manifest.push([
        name,
        f.name,
        d.received,
        d.origin,
        status,
        String(f.confirmed?.length ?? 0),
      ]);
      for (const r of f.confirmed ?? [])
        records.push([
          name,
          types[r.category],
          r.supplier ?? "",
          r.supplierTaxId ?? "",
          r.number ?? "",
          r.issued ?? "",
          r.total?.replace(".", ",") ?? "",
          r.currency ?? "",
        ]);
    }
    writeFileSync(join(dir, "manifest.csv"), csv(manifest), { mode: 0o600 });
    writeFileSync(join(dir, "registos.csv"), csv(records), { mode: 0o600 });
    // ZIP only generated names. Fail closed on any missing member or test error.
    execFileSync("zip", ["-q", "-X", "-0", "-MM", "-T", "arquivo.zip", "-@"], {
      cwd: dir,
      input: index.join("\n") + "\n",
      env: { PATH: process.env.PATH },
      stdio: ["pipe", "ignore", "pipe"],
    });
    return readFileSync(join(dir, "arquivo.zip"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
