import { PDFDocument, GlobalFonts } from "@napi-rs/canvas";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { openArchive } from "../src/store.ts";
import { exportMonth } from "../src/export.ts";
import { preview } from "../src/pdf.ts";

function document(
  supplier: string,
  title: string,
  date: string,
  total: string,
) {
  const doc = new PDFDocument();
  const page = doc.beginPage(400, 440);
  page.fillStyle = "#1b1b19";
  page.font = "600 34px Inter, sans-serif";
  page.fillText(supplier, 30, 65);
  page.fillRect(30, 92, 340, 2);
  page.font = "600 19px Inter, sans-serif";
  page.fillText(title, 30, 138);
  page.font = "19px Inter, sans-serif";
  page.fillText("Oficina Norte", 30, 193);
  page.fillText(date, 30, 231);
  page.fillRect(30, 265, 340, 1);
  page.fillText("Total", 30, 314);
  page.font = "600 32px Inter, sans-serif";
  page.textAlign = "right";
  page.fillText(total, 370, 314);
  page.textAlign = "left";
  page.font = "15px Inter, sans-serif";
  page.fillText("Exemplo fictício · Sem valor fiscal", 30, 400);
  doc.endPage();
  return doc.close();
}

// This archive is transient and never shares state or configuration with an account.
export async function buildExample() {
  for (const weight of [400, 600])
    GlobalFonts.registerFromPath(
      "design/resources/fonts/inter-" + weight + ".woff2",
      "Inter",
    );
  const root = mkdtempSync(join(tmpdir(), "mtb-example-"));
  const store = openArchive(root);
  try {
    const invoice = document(
      "Nuvem Azul",
      "Fatura   FT 26/001",
      "12/01/2026",
      "24,90 €",
    );
    const receipt = document(
      "Papelaria do Cais",
      "Recibo   RC 26/002",
      "08/01/2026",
      "8,00 €",
    );
    const brochure = new PDFDocument();
    const page = brochure.beginPage(400, 440);
    page.font = "24px Inter, sans-serif";
    page.fillText("Nuvem Azul", 30, 66);
    page.fillText("Novidades de janeiro", 30, 130);
    page.font = "16px Inter, sans-serif";
    page.fillText("Folheto fictício · Sem valor fiscal", 30, 390);
    brochure.endPage();
    const flyer = brochure.close();
    const bill = store.addFile(invoice, 1, null);
    const ad = store.addFile(flyer, 1, null);
    const other = store.addFile(receipt, 1, null);
    const message = store.addMessage(
      "example:cloud",
      "2026-01-13",
      "Por email",
      [
        { hash: bill, name: "Fatura.pdf" },
        { hash: ad, name: "Folheto.pdf" },
      ],
      ad,
    );
    store.addMessage(
      "example:paper",
      "2026-01-08",
      "Por email",
      [{ hash: other, name: "Recibo.pdf" }],
      other,
    );
    store.setMain(message.id, ad, bill);
    store.confirm(bill, 0, [
      {
        category: "invoice",
        type: "Fatura",
        supplier: "Nuvem Azul",
        supplierTaxId: null,
        number: "FT 26/001",
        issued: "2026-01-12",
        total: "24.90",
        currency: "EUR",
      },
    ]);
    const month = store.collection("2026-01");
    mkdirSync("dist/example", { recursive: true });
    writeFileSync(
      "dist/example/2026-01.zip",
      exportMonth(store, month.month, month.stamp),
    );
    writeFileSync("dist/example/2026-01-002.pdf", invoice);
    writeFileSync("dist/example/2026-01-001.pdf", receipt);
    writeFileSync("dist/example/folheto.pdf", flyer);
    writeFileSync("dist/example/fatura.jpg", await preview(store, bill, 1));
    writeFileSync("dist/example/recibo.jpg", await preview(store, other, 1));
    writeFileSync("dist/example/folheto.jpg", await preview(store, ad, 1));
  } finally {
    store.db.close();
    rmSync(root, { recursive: true, force: true });
  }
}
