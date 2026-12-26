import { join } from "node:path";
import { corpus, readPDF } from "../poc/pdf.ts";
import { output } from "../poc/extract.ts";
import { rows } from "../poc/gemini.ts";
import { hashOf, lisbonDate, openArchive, type Reading } from "../src/store.ts";

type Source = {
  source: string;
  message: string;
  filename: string;
  received: string;
  senderDomain: string;
  sha256: string;
  bytes: number;
};
import { primary } from "../src/primary.ts";

if (import.meta.main) {
  const root = corpus();
  const sources = rows<Source>(join(root, "sources.jsonl"));
  const readings = rows<Reading & { sha256: string }>(
    join(output(root), "readings.jsonl"),
  );
  const pages = new Map(
    rows<{ sha256: string; pages: number }>(join(root, "baseline.jsonl")).map(
      (d) => [d.sha256, d.pages],
    ),
  );
  const messages = Map.groupBy(sources, (s) =>
    hashOf(JSON.stringify([s.source, s.message])),
  );
  const keys = new Set(sources.map((s) => s.sha256));
  if (
    keys.size !== readings.length ||
    readings.some(
      (r) =>
        !keys.delete(r.sha256) || !pages.get(r.sha256) || r.source !== "gemini",
    )
  )
    throw Error(
      "Confere os índices privados e executa pnpm archive antes de importar.",
    );
  const store = openArchive();
  store.db.exec("BEGIN IMMEDIATE");
  try {
    for (const {
      sha256,
      records,
      source,
      notes,
      review,
      checks,
      fiscal,
    } of readings) {
      store.addFile(readPDF(root, sha256 + ".pdf"), pages.get(sha256)!, {
        records,
        source,
        notes,
        review,
        checks,
        fiscal,
      });
    }
    const identified = new Set(
      readings.filter((r) => r.records.length).map((r) => r.sha256),
    );
    for (const [key, items] of messages) {
      const files = items.map((s) => ({ hash: s.sha256, name: s.filename }));
      const first = items[0];
      store.addMessage(
        key,
        lisbonDate(new Date(first.received)),
        first.senderDomain,
        files,
        files[
          primary(
            items.map((s) => ({ ...s, identified: identified.has(s.sha256) })),
          )
        ].hash,
      );
    }
    store.db.exec("COMMIT");
    console.log({
      messages: messages.size,
      attachments: sources.length,
      originals: readings.length,
    });
  } finally {
    store.db.close();
  }
}
