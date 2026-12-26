import { createHash } from "node:crypto";
import {
  copyFileSync,
  mkdirSync,
  realpathSync,
  chmodSync,
  rmSync,
  lstatSync,
} from "node:fs";
import { resolve, join, dirname } from "node:path";
import { backup, DatabaseSync } from "node:sqlite";
import { readPDF } from "../src/original.ts";

function database(dir: string) {
  const file = join(dir, "archive.sqlite");
  if (!lstatSync(file).isFile()) throw Error("Base de dados em falta.");
  const db = new DatabaseSync(file, { readOnly: true });
  db.exec("PRAGMA busy_timeout=5000; PRAGMA trusted_schema=OFF");
  return db;
}

function guests(db: DatabaseSync) {
  const rows = db.prepare("SELECT folder FROM accounts ORDER BY folder").all();
  if (rows.filter((r) => r.folder === "owner").length !== 1)
    throw Error("Falta a conta do titular.");
  return rows
    .filter((r) => r.folder !== "owner")
    .map(({ folder }) => {
      if (typeof folder !== "string" || !/^[a-f0-9]{64}$/.test(folder))
        throw Error("Pasta de conta inválida.");
      return join("accounts", folder);
    });
}

function directory(root: string, relative: string) {
  const path = join(root, relative);
  if (realpathSync(path) !== path) throw Error("Ligação simbólica inesperada.");
  return path;
}

function original(root: string, hash: string) {
  if (!/^[a-f0-9]{64}$/.test(hash)) throw Error("Referência inválida.");
  const file = join(directory(root, "pdf"), hash + ".pdf");
  if (!lstatSync(file).isFile()) throw Error("Original inválido.");
  return file;
}

export function inspectArchive(root: string) {
  root = realpathSync(root);
  const digest = createHash("sha256");
  let documents = 0,
    messages = 0,
    sessions = 0;
  const folders = [""];
  for (const folder of folders) {
    const dir = directory(root, folder);
    const db = database(dir);
    try {
      db.exec("BEGIN");
      if (
        db.prepare("PRAGMA integrity_check").get()?.integrity_check !== "ok" ||
        db.prepare("PRAGMA foreign_key_check").get()
      )
        throw Error("Falha na verificação da base de dados.");
      if (!folder) {
        folders.push(...guests(db));
        sessions = Number(
          db.prepare("SELECT count(*) n FROM sessions").get()!.n,
        );
      } else if (
        db
          .prepare(
            "SELECT 1 FROM sqlite_schema WHERE name IN ('accounts','sessions')",
          )
          .get()
      )
        throw Error("Base de convidado inesperada.");
      digest.update(folder + "\n");
      const tables = [
        ["files", "hash"],
        ["messages", "id"],
        ["deliveries", "source"],
        ["inbox", "id"],
      ];
      if (!folder) {
        tables.push(["accounts", "email"]);
        for (const table of ["reading_usage", "premium_gifts", "registrations"])
          if (
            db
              .prepare(
                "SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?",
              )
              .get(table)
          )
            tables.push([table, "email"]);
        if (
          db
            .prepare(
              "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='paddle_sandbox'",
            )
            .get()
        )
          tables.push(["paddle_sandbox", "id"]);
      }
      for (const [table, order] of tables) {
        digest.update(table + "\n");
        for (const row of db
          .prepare("SELECT * FROM " + table + " ORDER BY " + order)
          .iterate())
          digest.update(JSON.stringify(row) + "\n");
      }
      const hashes = new Set(
        db
          .prepare("SELECT hash FROM files")
          .all()
          .map((row) => String(row.hash)),
      );
      for (const hash of hashes) {
        original(dir, hash);
        readPDF(dir, hash + ".pdf");
      }
      documents += hashes.size;
      for (const row of db
        .prepare("SELECT main,attachments FROM messages")
        .iterate()) {
        const refs = JSON.parse(String(row.attachments)) as { hash: string }[];
        if (
          !refs.some((f) => f.hash === row.main) ||
          refs.some((f) => !hashes.has(f.hash))
        )
          throw Error("Anexo inconsistente.");
        messages++;
      }
    } finally {
      db.close();
    }
  }
  return {
    documents,
    messages,
    accounts: folders.length,
    sessions,
    fingerprint: digest.digest("hex"),
  };
}

async function copyAccount(root: string, target: string, owner: boolean) {
  const file = join(target, "archive.sqlite");
  const source = database(root);
  try {
    await backup(source, file);
  } finally {
    source.close();
  }
  chmodSync(file, 0o600);
  const db = new DatabaseSync(file);
  try {
    db.exec("PRAGMA trusted_schema=OFF");
    if (owner)
      db.exec("PRAGMA secure_delete=ON; DELETE FROM sessions; VACUUM;");
    mkdirSync(join(target, "pdf"), { mode: 0o700 });
    for (const row of db.prepare("SELECT hash FROM files").iterate()) {
      const hash = String(row.hash);
      const destination = join(target, "pdf", hash + ".pdf");
      copyFileSync(original(root, hash), destination);
      chmodSync(destination, 0o600);
    }
    return owner ? guests(db) : [];
  } finally {
    db.close();
  }
}

export function outsideProject(target: string) {
  const base = realpathSync(dirname(target));
  const repo = realpathSync(new URL("..", import.meta.url));
  if (base === repo || base.startsWith(repo + "/"))
    throw Error("Mantém os dados fora do repositório.");
}

export async function snapshot(root: string, target: string) {
  process.umask(0o077);
  outsideProject(target);
  root = realpathSync(root);
  mkdirSync(target, { mode: 0o700 });
  try {
    // Enumerate the copied registry, including accounts no longer in MTB_GUESTS.
    const folders = await copyAccount(root, target, true);
    for (const folder of folders) {
      const destination = join(target, folder);
      mkdirSync(destination, { recursive: true, mode: 0o700 });
      await copyAccount(directory(root, folder), destination, false);
    }
    const result = inspectArchive(target);
    if (result.sessions) throw Error("A cópia contém sessões.");
    return result;
  } catch (error) {
    rmSync(target, { recursive: true, force: true });
    throw error;
  }
}

if (import.meta.main) {
  const root = process.env.MTB_HOME;
  if (!root) throw Error("Define MTB_HOME.");
  const target = process.argv[2];
  const result = target
    ? await snapshot(root, resolve(target))
    : inspectArchive(root);
  console.log(JSON.stringify(result));
}
