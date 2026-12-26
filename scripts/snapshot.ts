import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, realpathSync, chmodSync } from "node:fs";
import { resolve, join, dirname } from "node:path";
import { backup, DatabaseSync } from "node:sqlite";
import { readPDF } from "../poc/pdf.ts";

// A release may move data to a new host, but must never transfer logged-in sessions.
export function inspectArchive(root: string) {
  const db = new DatabaseSync(join(root, "archive.sqlite"), { readOnly: true });
  try {
    db.exec("BEGIN");
    if (
      db.prepare("PRAGMA integrity_check").get()?.integrity_check !== "ok" ||
      db.prepare("PRAGMA foreign_key_check").get()
    )
      throw Error("Falha na verificação da base de dados.");
    const owners = db.prepare("SELECT folder FROM accounts").all();
    if (owners.length !== 1 || owners[0].folder !== "owner")
      throw Error("A migração abrange apenas o arquivo do titular.");
    const digest = createHash("sha256");
    for (const [table, order] of [
      ["accounts", "email"],
      ["files", "hash"],
      ["messages", "id"],
      ["deliveries", "source"],
    ]) {
      for (const row of db
        .prepare("SELECT * FROM " + table + " ORDER BY " + order)
        .iterate())
        digest.update(JSON.stringify(row) + "\n");
    }
    const files = db.prepare("SELECT hash FROM files").all();
    const hashes = new Set(files.map((r) => String(r.hash)));
    for (const hash of hashes) readPDF(root, hash + ".pdf");
    const messages = db.prepare("SELECT main,attachments FROM messages").all();
    for (const row of messages) {
      const refs = JSON.parse(String(row.attachments)) as { hash: string }[];
      if (
        !refs.some((f) => f.hash === row.main) ||
        refs.some((f) => !hashes.has(f.hash))
      )
        throw Error("Anexo inconsistente.");
    }
    return {
      documents: files.length,
      messages: messages.length,
      accounts: owners.length,
      sessions: Number(db.prepare("SELECT count(*) n FROM sessions").get()!.n),
      fingerprint: digest.digest("hex"),
    };
  } finally {
    db.close();
  }
}

export async function snapshot(root: string, target: string) {
  process.umask(0o077);
  const base = realpathSync(dirname(target));
  const repo = realpathSync(".");
  if (base === repo || base.startsWith(repo + "/"))
    throw Error("Mantém os dados fora do repositório.");
  mkdirSync(target, { mode: 0o700 });
  const file = join(target, "archive.sqlite");
  const source = new DatabaseSync(join(root, "archive.sqlite"), {
    readOnly: true,
  });
  try {
    await backup(source, file);
  } finally {
    source.close();
  }
  chmodSync(file, 0o600);
  const db = new DatabaseSync(file);
  try {
    db.exec("PRAGMA secure_delete=ON; DELETE FROM sessions; VACUUM;");
    mkdirSync(join(target, "pdf"), { mode: 0o700 });
    for (const row of db.prepare("SELECT hash FROM files").all()) {
      const name = String(row.hash) + ".pdf";
      if (!/^[a-f0-9]{64}\.pdf$/.test(name))
        throw Error("Referência inválida.");
      copyFileSync(join(root, "pdf", name), join(target, "pdf", name));
      chmodSync(join(target, "pdf", name), 0o600);
    }
  } finally {
    db.close();
  }
  return inspectArchive(target);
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
