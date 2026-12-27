import { perAccount, perDay } from "./reading-limits.ts";
import { address, type Access, type Account } from "./accounts.ts";
import { extractPDF, type ResponseData } from "./gemini.ts";
import { analyze, serverKey } from "./pdf.ts";
import { lisbonDate, Problem, type Archive } from "./store.ts";

export type Reader = (pdf: Buffer) => Promise<ResponseData>;

export function geminiReader(): Reader | null {
  const key = serverKey();
  return key ? (pdf) => extractPDF(pdf, key) : null;
}

export function readings(
  home: Archive,
  config: Omit<Access, "sendCode">,
  send: Reader | null,
  now = () => new Date(),
  hasPremium: (user: Account) => boolean = () => false,
) {
  const invited = new Set((config.guests ?? []).map(address));
  const guests = new Set(
    (config.readers ?? []).map(address).filter((email) => invited.has(email)),
  );
  const { db } = home;
  db.exec(`CREATE TABLE IF NOT EXISTS reading_usage (
    email TEXT PRIMARY KEY REFERENCES accounts(email), day TEXT NOT NULL, attempts INTEGER NOT NULL
  ) STRICT`);
  const active = new Set<Account>();
  function allowed(user: Account) {
    return (
      !!send &&
      (user.store === home ||
        (config.paidGemini === true &&
          (guests.has(user.email) || hasPremium(user))))
    );
  }
  function remaining(user: Account, day = lisbonDate(now())) {
    if (!allowed(user)) return 0;
    const counts = db
      .prepare(
        `SELECT coalesce(sum(attempts),0) total,
      coalesce(sum(attempts) FILTER(WHERE email=?),0) own FROM reading_usage WHERE day=?`,
      )
      .get(user.email, day)!;
    return Math.max(
      0,
      Math.min(perAccount - Number(counts.own), perDay - Number(counts.total)),
    );
  }
  async function read(user: Account, hash: string, version: number) {
    if (!allowed(user) || !send)
      throw new Problem("Leitura indisponível nesta conta.", 403);
    if (active.has(user) || active.size >= 2)
      throw new Problem(
        "Há uma leitura em curso. Tenta novamente mais tarde.",
        429,
      );
    const limit = () =>
      new Problem(
        "Limite diário atingido. Podes preencher os dados à mão ou tentar amanhã.",
        429,
      );
    if (!remaining(user)) throw limit();
    active.add(user);
    try {
      await analyze(user.store, hash, version, async (pdf) => {
        // Reserve immediately before dispatch. A failed request may still be billed.
        if (!allowed(user))
          throw new Problem("Leitura indisponível nesta conta.", 403);
        const day = lisbonDate(now());
        db.exec("BEGIN IMMEDIATE");
        try {
          if (!remaining(user, day)) throw limit();
          db.prepare(
            `INSERT INTO reading_usage VALUES(?,?,1)
            ON CONFLICT(email) DO UPDATE SET day=excluded.day,
            attempts=CASE WHEN day=excluded.day THEN attempts+1 ELSE 1 END`,
          ).run(user.email, day);
          db.exec("COMMIT");
        } catch (e) {
          db.exec("ROLLBACK");
          throw e;
        }
        return send(pdf);
      });
    } finally {
      active.delete(user);
    }
  }
  return { allowed, remaining, read };
}
