import { randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { join } from "node:path";
import { hashOf, openArchive, Problem, type Archive } from "./store.ts";

export type Account = {
  email: string;
  address: string;
  previousAddress?: string;
  senders: string[];
  store: Archive;
  verified: boolean;
};
export type Access = {
  owner: string;
  guests?: string[];
  readers?: string[];
  paidGemini?: boolean;
  openSignup?: boolean;
  ownerSender?: string;
  domain: string;
  previousDomain?: string;
  sendCode: (to: string, code: string) => Promise<void>;
};
export const sessionSeconds = 7 * 86400;
const random = () => randomBytes(32).toString("hex");
export function address(input: unknown) {
  const email = typeof input === "string" ? input.trim().toLowerCase() : "";
  if (
    email.length > 254 ||
    !/^[a-z0-9._%+'-]{1,64}@[a-z0-9.-]+\.[a-z]{2,}$/.test(email)
  )
    throw new Problem("Indica um endereço de email válido.");
  return email;
}

export function accounts(home: Archive, config: Access, clock = Date.now) {
  const { db } = home;
  db.exec(`
    CREATE TABLE IF NOT EXISTS accounts (
      email TEXT PRIMARY KEY, folder TEXT NOT NULL UNIQUE,
      alias TEXT NOT NULL UNIQUE, verified INTEGER NOT NULL DEFAULT 0
    ) STRICT;
    CREATE TABLE IF NOT EXISTS registrations (
      email TEXT PRIMARY KEY REFERENCES accounts(email), created INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY, email TEXT NOT NULL REFERENCES accounts(email), expires INTEGER NOT NULL
    ) STRICT;
  `);
  const owner = address(config.owner);
  const existing = db
    .prepare("SELECT email FROM accounts WHERE folder='owner'")
    .get();
  if (existing && existing.email !== owner)
    throw Error("O titular configurado não corresponde ao arquivo existente.");
  const members = new Map<string, Account>();
  const alias = config.ownerSender && address(config.ownerSender);
  const active = new Set([owner, ...(config.guests ?? []).map(address)]);
  for (const row of db.prepare("SELECT email FROM registrations").all())
    active.add(String(row.email));
  if (alias && alias !== owner && active.has(alias))
    throw Error("O remetente do titular pertence a outra conta.");
  function register(email: string) {
    // Only the owner explicitly configured on this machine can use the original archive.
    db.prepare(
      `INSERT INTO accounts(email,folder,alias) VALUES(?,?,?)
                ON CONFLICT(email) DO NOTHING`,
    ).run(
      email,
      email === owner ? "owner" : random(),
      randomBytes(12).toString("hex"),
    );
    const row = db.prepare("SELECT * FROM accounts WHERE email=?").get(email)!;
    const store =
      email === owner
        ? home
        : openArchive(join(home.root, "accounts", String(row.folder)));
    members.set(email, {
      email,
      store,
      senders:
        email === owner && alias && alias !== email ? [email, alias] : [email],
      address: "pdf-" + row.alias + "@" + config.domain,
      previousAddress:
        email === owner && config.previousDomain
          ? "pdf-" + row.alias + "@" + config.previousDomain
          : undefined,
      verified: !!row.verified,
    });
  }
  for (const email of active) register(email);
  for (const row of db.prepare("SELECT DISTINCT email FROM sessions").all())
    if (!members.has(String(row.email)))
      db.prepare("DELETE FROM sessions WHERE email=?").run(row.email);

  type Challenge = {
    id: string;
    code: Buffer;
    sent: number;
    attempts: number;
    signup: boolean;
  };
  const pending = new Map<string, Challenge>();
  let windowStart = clock(),
    requests = 0;

  async function begin(input: unknown) {
    const email = address(input);
    const now = clock();
    if (now - windowStart >= 60000) {
      windowStart = now;
      requests = 0;
    }
    if (++requests > 20)
      throw new Problem("Espera um minuto e volta a tentar.", 429);
    const account = members.get(email);
    const id = random();
    for (const [key, challenge] of pending)
      if (now - challenge.sent >= 600000) pending.delete(key);
    const previous = pending.get(email);
    if (previous && now - previous.sent < 60000) return { id: previous.id };
    // A suspended guest or an owner's additional sender cannot re-enrol as a new account.
    const signup =
      !!config.openSignup &&
      !account &&
      email !== alias &&
      !db.prepare("SELECT 1 FROM accounts WHERE email=?").get(email);
    const digits = randomInt(100_000_000).toString().padStart(8, "0");
    pending.set(email, {
      id,
      code: Buffer.from(digits),
      sent: now,
      attempts: 0,
      signup,
    });
    try {
      if (account || signup) await config.sendCode(email, digits);
    } catch {
      if (pending.get(email)?.id === id) pending.delete(email);
      throw new Problem(
        "Não foi possível enviar o código. Verifica a configuração de email e tenta novamente.",
        502,
      );
    }
    return { id };
  }

  function verify(input: unknown, id: unknown, code: unknown) {
    const email = address(input);
    const challenge = pending.get(email);
    if (
      !challenge ||
      (!members.has(email) && !challenge.signup) ||
      challenge.id !== id ||
      clock() - challenge.sent >= 600000 ||
      ++challenge.attempts > 5 ||
      typeof code !== "string" ||
      !/^\d{8}$/.test(code) ||
      !timingSafeEqual(challenge.code, Buffer.from(code))
    )
      throw new Problem(
        "Código inválido ou expirado. Confere o email ou pede outro código.",
        401,
      );
    pending.delete(email);
    if (challenge.signup) {
      db.exec("BEGIN IMMEDIATE");
      try {
        register(email);
        db.prepare("INSERT INTO registrations VALUES(?,?)").run(email, clock());
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        members.get(email)?.store.db.close();
        members.delete(email);
        throw error;
      }
    }
    const token = random();
    db.prepare("DELETE FROM sessions WHERE expires<=?").run(clock());
    db.prepare("UPDATE accounts SET verified=1 WHERE email=?").run(email);
    members.get(email)!.verified = true;
    db.prepare("INSERT INTO sessions VALUES(?,?,?)").run(
      hashOf(token),
      email,
      clock() + sessionSeconds * 1000,
    );
    return token;
  }
  function session(token: string) {
    if (!/^[a-f0-9]{64}$/.test(token)) return;
    const row = db
      .prepare("SELECT email FROM sessions WHERE token=? AND expires>?")
      .get(hashOf(token), clock());
    if (row) return members.get(String(row.email));
  }
  function logout(token: string) {
    db.prepare("DELETE FROM sessions WHERE token=?").run(hashOf(token));
  }
  function close() {
    for (const { store } of members.values())
      if (store !== home) store.db.close();
  }
  return { begin, verify, session, logout, members, close };
}
