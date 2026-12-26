import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { Account } from "./accounts.ts";
import type { Mailbox } from "./resend.ts";
import { cleanName, inspectPDF } from "./pdf.ts";
import { primary } from "./primary.ts";
import { hashOf, lisbonDate, Problem } from "./store.ts";

type Envelope = Awaited<ReturnType<Mailbox["message"]>>;
function isDestination(account: Account, value: string) {
  return (
    value === account.address ||
    (!!account.previousAddress && value === account.previousAddress)
  );
}
function matches(account: Account, mail: Envelope) {
  const raw = mail.from.trim().toLowerCase();
  const sender = /^[^<>@,]*<([^<>]+)>$/.exec(raw)?.[1] ?? raw;
  return (
    account.senders.includes(sender) &&
    mail.to.length === 1 &&
    isDestination(account, mail.to[0].toLowerCase())
  );
}

export function inbox(account: Account, provider: Mailbox) {
  const { store } = account;
  const { db } = store;
  db.exec(`
    CREATE TABLE IF NOT EXISTS deliveries (
      source TEXT PRIMARY KEY, received TEXT NOT NULL, result TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS inbox (
      id INTEGER PRIMARY KEY CHECK(id=1), checked TEXT
    ) STRICT;
  `);
  const seen = db.prepare("SELECT 1 FROM deliveries WHERE source=?");
  const track = db.prepare("INSERT OR IGNORE INTO deliveries VALUES(?,?,?)");
  const last = () =>
    db.prepare("SELECT checked FROM inbox WHERE id=1").get()?.checked as
      | string
      | undefined;
  let running: Promise<void> | undefined;
  let failed = false;

  async function receive(summary: Envelope) {
    const source = "resend:" + hashOf(summary.id);
    if (
      seen.get(source) ||
      !summary.to.some((to) => isDestination(account, to))
    )
      return;
    if (!matches(account, summary)) {
      track.run(source, summary.created_at, "sender");
      return;
    }
    const mail = await provider.message(summary.id);
    const received = lisbonDate(new Date(mail.created_at));
    const auth = mail.authentication;
    // Trust the receiving server's verdict only. Message headers are user input.
    if (
      !matches(account, mail) ||
      !(
        auth?.dmarc === "pass" ||
        (auth?.dmarc === "gray" && auth.dkim === "pass")
      )
    ) {
      track.run(source, mail.created_at, "sender");
      return;
    }
    const parts = mail.attachments.filter(
      (p) =>
        p.content_type?.split(";")[0].trim().toLowerCase() ===
          "application/pdf" || /\.pdf$/i.test(p.filename ?? ""),
    );
    if (!parts.length) {
      track.run(source, mail.created_at, "empty");
      return;
    }
    if (
      parts.length > 20 ||
      parts.some(
        (p) =>
          !Number.isSafeInteger(p.size) ||
          p.size < 1 ||
          p.size > 15 * 1024 * 1024,
      ) ||
      parts.reduce((sum, p) => sum + p.size, 0) > 30 * 1024 * 1024
    ) {
      track.run(source, mail.created_at, "size");
      return;
    }
    const files = [];
    for (const part of parts) {
      const pdf = await provider.attachment(mail.id, part);
      try {
        files.push({
          pdf,
          bytes: pdf.length,
          filename: cleanName(part.filename || "documento.pdf"),
          pages: await inspectPDF(pdf),
          hash: hashOf(pdf),
        });
      } catch (e) {
        if (!(e instanceof Problem)) throw e;
        track.run(source, mail.created_at, "invalid");
        return;
      }
    }
    const added = [];
    db.exec("BEGIN IMMEDIATE");
    try {
      if (!seen.get(source)) {
        const refs = [];
        for (const file of files) {
          const path = join(store.root, "pdf", file.hash + ".pdf");
          if (!existsSync(path)) added.push(path);
          store.addFile(file.pdf, file.pages, null);
          refs.push({ hash: file.hash, name: file.filename });
        }
        store.addMessage(
          source,
          received,
          "Por email",
          refs,
          files[primary(files)].hash,
        );
        track.run(source, mail.created_at, "saved");
      }
      db.exec("COMMIT");
    } catch (e) {
      for (const path of added) rmSync(path, { force: true });
      db.exec("ROLLBACK");
      throw e;
    }
  }

  async function poll() {
    const start = new Date().toISOString();
    const previous = last();
    const since =
      previous && new Date(Date.parse(previous) - 86400000).toISOString();
    let incomplete = false;
    try {
      for await (const mail of provider.list(
        [account.address, account.previousAddress].filter(Boolean).join(","),
        since,
      )) {
        try {
          await receive(mail);
        } catch {
          // A transient failure must not hide a different message or advance the cursor.
          incomplete = true;
        }
      }
      if (!incomplete)
        db.prepare("INSERT OR REPLACE INTO inbox VALUES(1,?)").run(start);
    } catch {
      incomplete = true;
    }
    failed = incomplete;
  }
  async function sync() {
    if (!account.verified) return;
    if (!running)
      running = poll().finally(() => {
        running = undefined;
      });
    await running;
  }
  function status() {
    return {
      email: account.email,
      address: account.address,
      senders: account.senders,
      checked: last() ?? null,
      failed,
      busy: !!running,
      received: Number(
        db
          .prepare("SELECT count(*) n FROM deliveries WHERE result='saved'")
          .get()!.n,
      ),
      recent: db
        .prepare(
          "SELECT received,result FROM deliveries ORDER BY received DESC LIMIT 5",
        )
        .all(),
    };
  }
  return { status, sync };
}
export type Inbox = ReturnType<typeof inbox>;
