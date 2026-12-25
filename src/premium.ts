import type { billing } from "./billing.ts";
import { address, type Account } from "./accounts.ts";
import { Problem, type Archive } from "./store.ts";

// An offer is an access decision, never a payment or a change to the user's archive.
export function premium(
  home: Archive,
  members: Map<string, Account>,
  payments?: ReturnType<typeof billing>,
) {
  const { db } = home;
  db.exec(`CREATE TABLE IF NOT EXISTS premium_gifts (
    email TEXT PRIMARY KEY REFERENCES accounts(email),
    granted INTEGER NOT NULL
  ) STRICT`);
  const offered = db.prepare("SELECT 1 FROM premium_gifts WHERE email=?");
  function source(account: Account) {
    if (account.store === home) return "owner";
    if (offered.get(account.email)) return "gift";
    if (payments?.active(account.email)) return "paid";
    return "free";
  }
  function gifts(user: Account) {
    if (user.store !== home)
      throw new Problem("Acesso reservado ao titular.", 403);
    return db
      .prepare("SELECT email FROM premium_gifts ORDER BY email")
      .all()
      .map((row) => String(row.email));
  }
  function change(user: Account, input: unknown, action: unknown) {
    if (user.store !== home)
      throw new Problem("Acesso reservado ao titular.", 403);
    const email = address(input);
    if (action === "grant") {
      const account = members.get(email);
      if (!account?.verified || account.store === home)
        throw new Problem("Escolhe outra conta ativa com email confirmado.");
      if (payments?.hasOrder(email))
        throw new Problem(
          "Esta conta tem um pagamento em curso ou uma subscrição. Confirma o estado antes de oferecer Premium.",
          409,
        );
      if (source(account) !== "free")
        throw new Problem("Esta conta já tem Premium.", 409);
      db.prepare("INSERT INTO premium_gifts VALUES(?,?)").run(
        email,
        Date.now(),
      );
    } else if (action === "revoke") {
      if (
        !db.prepare("DELETE FROM premium_gifts WHERE email=?").run(email)
          .changes
      )
        throw new Problem("A oferta já não está ativa.", 409);
    } else throw new Problem("Indica se queres oferecer ou retirar o Premium.");
    return gifts(user);
  }
  return { source, change, gifts };
}
