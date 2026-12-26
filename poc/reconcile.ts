import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { rows } from "./gemini.ts";
import { verify } from "../src/verify.ts";
import { cached, cohort, output } from "./extract.ts";
import { corpus, openPDF } from "./pdf.ts";
import { printed, type Page } from "../src/printed.ts";
export { printed } from "../src/printed.ts";
import { writeReview } from "./review.ts";

async function inspect(root: string, id: string) {
  const task = openPDF(root, id + ".pdf");
  try {
    const pdf = await task.promise;
    const pages: Page[] = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const { items } = await page.getTextContent();
      pages.push(
        items.flatMap((item) =>
          "str" in item && item.str.trim()
            ? [
                {
                  v: item.str.trim(),
                  x: item.transform[4],
                  y: item.transform[5],
                },
              ]
            : [],
        ),
      );
      page.cleanup();
    }
    return printed(pages);
  } catch {
    return { unreadable: true };
  } finally {
    await task.destroy();
  }
}

const month = new Intl.DateTimeFormat("sv-SE", {
  year: "numeric",
  month: "2-digit",
  timeZone: "Europe/Lisbon",
});
export function receivedMonths(
  sources: { sha256: string; received: string }[],
) {
  const months = new Map<string, Set<string>>();
  for (const { sha256, received } of sources) {
    const dates = months.get(sha256) ?? new Set<string>();
    dates.add(month.format(new Date(received)));
    months.set(sha256, dates);
  }
  return months;
}

export async function reconcile(root: string) {
  const months = receivedMonths(rows(join(root, "sources.jsonl")));
  const entries = [];
  for (const doc of cohort(root)) {
    const result = cached(root, doc.sha256);
    const evidence = result?.documents.length
      ? await inspect(root, doc.sha256)
      : {};
    const reading = verify(result?.documents, {
      fiscal: doc.fiscal,
      ...evidence,
    });
    const received = [...(months.get(doc.sha256) ?? [])].sort();
    if (!received.length) throw Error("Falta a data de receção do PDF.");
    entries.push({ ...doc, result, received, ...reading });
  }
  return entries;
}
export type VerifiedEntry = Awaited<ReturnType<typeof reconcile>>[number];

if (import.meta.main) {
  const root = corpus();
  const entries = await reconcile(root);
  mkdirSync(output(root), { recursive: true, mode: 0o700 });
  writeReview(output(root), entries);
  console.log({
    files: entries.length,
    pending: entries.filter((d) => !d.result).length,
    records: entries.flatMap((d) => d.records).length,
    review: entries.filter((d) => d.review).length,
  });
}
