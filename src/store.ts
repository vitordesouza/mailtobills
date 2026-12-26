import { createHash } from "node:crypto";
import { existsSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { readPDF } from "../poc/pdf.ts";
import { validDocuments, type Suggestion } from "./gemini.ts";
import type { Fiscal, verify } from "./verify.ts";

export type Reading = ReturnType<typeof verify> & { fiscal: Fiscal[] };
export type FileRef = { hash: string; name: string };
export type Attachment = FileRef & {
  pages: number;
  reading: Reading | null;
  confirmed: Suggestion[] | null;
  version: number;
};
export type Document = {
  focus?: string;
  id: number;
  received: string;
  origin: string;
  main: string;
  files: Attachment[];
};
export type Collection = {
  month: string;
  counts: Record<string, number>;
  pending: number;
  docs: Document[];
  stamp: string;
  today: string;
};
export class Problem extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}
export const hashOf = (bytes: Buffer | string) =>
  createHash("sha256").update(bytes).digest("hex");
export const lisbonDate = (d: Date) =>
  new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Europe/Lisbon",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
export const validDay = (s: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(s) &&
  Number.isFinite(Date.parse(s)) &&
  new Date(s).toISOString().slice(0, 10) === s;
export function checkMonth(month: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))
    throw new Problem("Mês inválido.");
}
export const active = (f: Attachment) =>
  f.confirmed ?? f.reading?.records ?? [];
export const pending = (f: Attachment) =>
  f.confirmed === null && !!f.reading?.review;
const currencies = new Set(Intl.supportedValuesOf("currency"));

export function checkedRecords(data: unknown): Suggestion[] {
  if (!validDocuments(data) || data.length > 100)
    throw new Problem("Revê os registos do PDF.");
  return data.map((r) => {
    const item = { ...r };
    for (const k of [
      "supplier",
      "supplierTaxId",
      "type",
      "issued",
      "number",
      "total",
      "currency",
    ] as const) {
      const value = item[k]?.trim() || null;
      if (value && (value.length > 500 || /[\u0000-\u001f]/.test(value)))
        throw new Problem(
          "Há um campo demasiado longo ou com caracteres inválidos.",
        );
      item[k] = value;
    }
    if (!item.supplier && !item.number)
      throw new Problem("Indica o fornecedor ou o número de cada registo.");
    if (item.issued && !validDay(item.issued))
      throw new Problem("Data de emissão inválida.");
    if (item.total) {
      const value = item.total.replace(",", ".");
      if (!/^-?\d{1,15}([.]\d{1,2})?$/.test(value))
        throw new Problem(
          "Usa um total como 25,50, sem separador de milhares.",
        );
      const [whole, fraction = ""] = value.split(".");
      item.total = whole + "." + fraction.padEnd(2, "0");
    }
    if (item.currency) {
      item.currency = item.currency.toUpperCase();
      if (!currencies.has(item.currency))
        throw new Problem("Usa um código de moeda como EUR.");
    }
    if (item.total && !item.currency)
      throw new Problem("Indica a moeda do total ou deixa o valor em branco.");
    return item;
  });
}

type Stored = {
  hash: string;
  pages: number;
  reading: string | null;
  confirmed: string | null;
  version: number;
};
type Message = {
  id: number;
  received: string;
  origin: string;
  main: string;
  attachments: string;
};
export function openArchive(
  root = process.env.MTB_HOME ??
    join(homedir(), ".local/share/mailtobills-arquivo"),
) {
  process.umask(0o077);
  mkdirSync(root, { recursive: true, mode: 0o700 });
  root = realpathSync(root);
  const repo = realpathSync(".");
  if (root === repo || root.startsWith(repo + "/"))
    throw new Error("O arquivo deve ficar fora do projeto.");
  mkdirSync(join(root, "pdf"), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(join(root, "archive.sqlite"));
  db.exec(`
    PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS files (
      hash TEXT PRIMARY KEY, pages INTEGER NOT NULL, reading TEXT, confirmed TEXT,
      version INTEGER NOT NULL DEFAULT 0
    ) STRICT;
    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY, source TEXT UNIQUE NOT NULL, received TEXT NOT NULL,
      origin TEXT NOT NULL, main TEXT NOT NULL REFERENCES files(hash), attachments TEXT NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS by_month ON messages(received DESC,id DESC);
  `);
  const lookup = db.prepare("SELECT * FROM files WHERE hash=?");
  function file(hash: string): Omit<Attachment, "name"> {
    const row = lookup.get(hash) as Stored | undefined;
    if (!row) throw new Problem("PDF não encontrado.", 404);
    return {
      ...row,
      reading: row.reading ? JSON.parse(row.reading) : null,
      confirmed: row.confirmed ? JSON.parse(row.confirmed) : null,
    };
  }
  function original(hash: string) {
    try {
      return readPDF(root, hash + ".pdf");
    } catch {
      throw new Problem(
        "O original está em falta ou foi alterado. Verifica o arquivo.",
        409,
      );
    }
  }
  function addFile(pdf: Buffer, pages: number, reading: Reading | null) {
    const hash = hashOf(pdf);
    const path = join(root, "pdf", hash + ".pdf");
    if (!existsSync(path))
      writeFileSync(path, pdf, { mode: 0o600, flag: "wx" });
    else original(hash);
    db.prepare(
      "INSERT OR IGNORE INTO files(hash,pages,reading) VALUES(?,?,?)",
    ).run(hash, pages, reading ? JSON.stringify(reading) : null);
    return hash;
  }
  function addMessage(
    source: string,
    received: string,
    origin: string,
    files: FileRef[],
    main: string,
  ) {
    if (
      !validDay(received) ||
      !files.some((f) => f.hash === main) ||
      files.some((f) => !lookup.get(f.hash))
    )
      throw new Problem("Mensagem ou data inválida.");
    db.prepare(
      "INSERT OR IGNORE INTO messages(source,received,origin,main,attachments) VALUES(?,?,?,?,?)",
    ).run(source, received, origin, main, JSON.stringify(files));
    return db
      .prepare("SELECT id, received FROM messages WHERE source=?")
      .get(source) as { id: number; received: string };
  }
  function resolve(row: Message): Document {
    const files: FileRef[] = JSON.parse(row.attachments);
    return {
      id: row.id,
      received: row.received,
      origin: row.origin,
      main: row.main,
      files: files.map((f) => ({ ...f, ...file(f.hash) })),
    };
  }
  function collection(
    month: string,
    scope: "month" | "review" | "search" = "month",
    term = "",
  ): Collection {
    checkMonth(month);
    const counts: Record<string, number> = {};
    for (const row of db
      .prepare(
        "SELECT substr(received,1,7) m,count(*) n FROM messages GROUP BY m",
      )
      .all()) {
      counts[String(row.m)] = Number(row.n);
    }
    const pendingCount = Number(
      db
        .prepare(
          "SELECT count(*) n FROM files WHERE confirmed IS NULL AND json_extract(reading,'$.review') = 1",
        )
        .get()!.n,
    );
    const base = "SELECT * FROM messages ";
    const order = " ORDER BY received DESC, id DESC";
    const rows = (
      scope === "month"
        ? db
            .prepare(base + "WHERE received BETWEEN ? AND ?" + order)
            .all(month + "-01", month + "-31")
        : db.prepare(base + order).all()
    ) as Message[];
    const docs = rows.map(resolve);
    const stamp = hashOf(
      JSON.stringify(
        docs.map((d) => [
          d.id,
          d.main,
          d.files.map((f) => [f.hash, f.version]),
        ]),
      ),
    );
    const seen = new Set<string>();
    const normalize = (s: string) =>
      s
        .toLowerCase()
        .normalize("NFD")
        .replace(/\p{M}/gu, "")
        .replace(/,/g, ".");
    const q = normalize(term.trim());
    const filtered =
      scope === "month"
        ? docs
        : docs.flatMap((d) => {
            const hits = d.files.filter((f) => {
              if (scope === "review") return pending(f) && !seen.has(f.hash);
              const text = [
                d.origin,
                f.name,
                d.received,
                ...active(f).flatMap((r) => Object.values(r)),
              ].join(" ");
              return normalize(text).includes(q);
            });
            for (const f of hits) seen.add(f.hash);
            return hits.map((f) => ({ ...d, focus: f.hash }));
          });
    return {
      month,
      counts,
      pending: pendingCount,
      docs: filtered,
      stamp,
      today: lisbonDate(new Date()),
    };
  }
  function setMain(id: number, previous: string, hash: string) {
    const row = db.prepare("SELECT * FROM messages WHERE id=?").get(id) as
      Message | undefined;
    if (!row || !resolve(row).files.some((f) => f.hash === hash))
      throw new Problem("Anexo inválido.");
    if (
      !db
        .prepare("UPDATE messages SET main=? WHERE id=? AND main=?")
        .run(hash, id, previous).changes
    )
      throw conflict();
  }
  function conflict() {
    return new Problem(
      "O documento mudou noutra janela. Atualiza antes de continuar.",
      409,
    );
  }
  function confirm(hash: string, version: number, records: unknown) {
    const value =
      records === null ? null : JSON.stringify(checkedRecords(records));
    if (
      !db
        .prepare(
          "UPDATE files SET confirmed=?,version=version+1 WHERE hash=? AND version=?",
        )
        .run(value, hash, version).changes
    )
      throw conflict();
  }
  function saveReading(hash: string, version: number, result: Reading) {
    if (
      !db
        .prepare(
          "UPDATE files SET reading=?,version=version+1 WHERE hash=? AND version=? AND reading IS NULL AND confirmed IS NULL",
        )
        .run(JSON.stringify(result), hash, version).changes
    )
      throw conflict();
  }
  return {
    root,
    db,
    original,
    addFile,
    addMessage,
    file,
    collection,
    setMain,
    confirm,
    saveReading,
  };
}
export type Archive = ReturnType<typeof openArchive>;
