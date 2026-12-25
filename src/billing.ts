import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import type { Account } from "./accounts.ts";
import { Problem, type Archive } from "./store.ts";

// The sandbox has a separate account, catalog and credentials. No live API host.
export type PaddleSandbox = {
  key: string;
  webhookSecret: string;
  priceId: string;
  priceCents: number;
  checkoutURL: string;
  portalURL: string;
  http?: typeof fetch;
};

type Line = {
  quantity: number;
  price: {
    id: string;
    billing_cycle: { interval: string; frequency: number } | null;
    unit_price: { amount: string; currency_code: string };
    trial_period: unknown;
  };
};
type Subscription = {
  id: string;
  customer_id: string;
  currency_code: string;
  status: string;
  items: Line[];
  first_billed_at: string | null;
  current_billing_period: { starts_at: string; ends_at: string } | null;
  scheduled_change: { action: string; effective_at: string } | null;
};
type Transaction = {
  id: string;
  status: string;
  currency_code: string;
  custom_data: { order: string } | null;
  items: Line[];
  customer_id: string | null;
  subscription_id: string | null;
  billing_period: { ends_at: string } | null;
  details: { adjusted_totals: { grand_total: string } };
};
type Order = {
  id: string;
  email: string;
  cents: number;
  price: string;
  txn: string;
  subscription: string | null;
  status: string;
  paid_until: number | null;
  renewing: number;
};

function invalid(): never {
  throw new Problem(
    "Não foi possível confirmar a subscrição no Paddle. Tenta novamente.",
    502,
  );
}
function signed(raw: Buffer, signature: string, secret: string, now: number) {
  const parts = signature.split(";").map((s) => s.trim());
  const ts = parts.find((s) => /^ts=\d+$/.test(s))?.slice(3);
  if (!ts || Math.abs(Math.floor(now / 1000) - Number(ts)) > 5) return false;
  const expected = createHmac("sha256", secret)
    .update(ts + ":")
    .update(raw)
    .digest();
  return parts.some(
    (s) =>
      /^h1=[0-9a-f]{64}$/.test(s) &&
      timingSafeEqual(expected, Buffer.from(s.slice(3), "hex")),
  );
}

export function billing(home: Archive, config: PaddleSandbox, now = Date.now) {
  const { db } = home;
  const {
    priceCents,
    priceId,
    key,
    webhookSecret,
    checkoutURL,
    portalURL,
    http = fetch,
  } = config;
  if (
    !Number.isSafeInteger(priceCents) ||
    priceCents <= 0 ||
    !/^pri_[a-z0-9]{26}$/.test(priceId) ||
    !key.startsWith("pdl_sdbx_apikey_") ||
    !webhookSecret.trim() ||
    !/^https:\/\/sandbox\.pay\.paddle\.io\/(?:checkout|pay)\/hsc_[a-z0-9_-]+$/i.test(
      checkoutURL,
    ) ||
    !/^https:\/\/sandbox-customer-portal\.paddle\.com\/[a-z0-9_-]+\/?$/i.test(
      portalURL,
    )
  )
    throw Error("Configuração do Paddle Sandbox inválida.");
  db.exec(`CREATE TABLE IF NOT EXISTS paddle_sandbox (
    id TEXT PRIMARY KEY, email TEXT NOT NULL REFERENCES accounts(email), cents INTEGER NOT NULL,
    price TEXT NOT NULL, txn TEXT UNIQUE NOT NULL, subscription TEXT UNIQUE, status TEXT NOT NULL,
    paid_until INTEGER, renewing INTEGER NOT NULL DEFAULT 0, refresh_after INTEGER NOT NULL DEFAULT 0
  ) STRICT;
  CREATE UNIQUE INDEX IF NOT EXISTS paddle_open ON paddle_sandbox(email) WHERE status!='closed'`);
  const current = db.prepare(
    "SELECT * FROM paddle_sandbox WHERE email=? AND status!='closed'",
  );
  const lookup = (email: string) => current.get(email) as Order | undefined;
  const inFlight = new Set<string>();
  const active = (email: string) => Number(lookup(email)?.paid_until) > now();
  function info(email: string) {
    const row = lookup(email);
    return {
      cents: row?.cents ?? priceCents,
      status:
        row?.status === "paid" && !active(email)
          ? "expired"
          : (row?.status ?? "free"),
      until: row?.paid_until ?? null,
      renewing: !!row?.renewing,
      // Sign in at Paddle. Never grant a portal session based on an email typed at checkout.
      portal:
        row?.subscription ||
        db
          .prepare(
            "SELECT 1 FROM paddle_sandbox WHERE email=? AND subscription IS NOT NULL",
          )
          .get(email)
          ? portalURL
          : null,
    };
  }
  async function api<T>(path: string, body?: object): Promise<T> {
    try {
      const response = await http("https://sandbox-api.paddle.com/" + path, {
        method: body ? "POST" : "GET",
        redirect: "error",
        signal: AbortSignal.timeout(8000),
        headers: {
          Authorization: "Bearer " + key,
          "Content-Type": "application/json",
          "Paddle-Version": "1",
        },
        body: body && JSON.stringify(body),
      });
      if (!response.ok) invalid();
      return (await response.json()).data;
    } catch {
      return invalid();
    }
  }
  function matches(
    record: Transaction | Subscription,
    price: string,
    cents: number,
  ) {
    const item = record.items?.[0],
      cycle = item?.price?.billing_cycle;
    return (
      record.currency_code === "EUR" &&
      record.items?.length === 1 &&
      item.quantity === 1 &&
      item.price?.id === price &&
      item.price.unit_price?.currency_code === "EUR" &&
      item.price.unit_price.amount === String(cents) &&
      !item.price.trial_period &&
      cycle?.interval === "month" &&
      cycle.frequency === 1
    );
  }
  async function checkout(email: string, row?: Order) {
    if (row && row.status !== "pending")
      throw new Problem("Já existe uma subscrição.", 409);
    let txn = row?.txn;
    if (!txn) {
      const id = randomUUID();
      // No email, file metadata or user-supplied values in custom_data.
      const draft = await api<Transaction>("transactions", {
        collection_mode: "automatic",
        currency_code: "EUR",
        items: [{ price_id: priceId, quantity: 1 }],
        custom_data: { order: id },
      });
      if (
        !/^txn_[a-z0-9]{26}$/.test(draft.id) ||
        draft.custom_data?.order !== id ||
        !["draft", "ready"].includes(draft.status) ||
        !matches(draft, priceId, priceCents)
      )
        invalid();
      txn = draft.id;
      db.prepare(
        "INSERT INTO paddle_sandbox(id,email,cents,price,txn,status,refresh_after) VALUES(?,?,?,?,?,'pending',?)",
      ).run(id, email, priceCents, priceId, txn, now() + 120000);
    }
    const url = new URL(checkoutURL);
    url.searchParams.set("transaction_id", txn);
    return { url: url.href };
  }

  // Events are wake-ups only. Read authoritative state even for duplicate or late notifications.
  async function sync(row: Order) {
    let subId = row.subscription;
    let original: Transaction | undefined;
    if (!subId) {
      original = await api<Transaction>("transactions/" + row.txn);
      if (original.id !== row.txn || original.custom_data?.order !== row.id)
        invalid();
      if (original.status === "canceled") {
        db.prepare("UPDATE paddle_sandbox SET status='closed' WHERE id=?").run(
          row.id,
        );
        return;
      }
      if (original.status !== "completed") return;
      if (!matches(original, row.price, row.cents) || !original.subscription_id)
        invalid();
      subId = original.subscription_id;
    }
    if (!/^sub_[a-z0-9]{26}$/.test(subId)) invalid();
    const sub = await api<Subscription>("subscriptions/" + subId);
    if (
      sub.id !== subId ||
      !sub.customer_id ||
      (original && original.customer_id !== sub.customer_id)
    )
      invalid();
    let status = sub.status === "canceled" ? "closed" : "inactive";
    let until: number | null = null,
      renewing = false;
    if (sub.status === "active" && matches(sub, row.price, row.cents)) {
      const end = Date.parse(sub.current_billing_period?.ends_at ?? "");
      if (!Number.isFinite(end)) invalid();
      // An active subscription alone does not prove that the new month was paid.
      const transactions = await api<Transaction[]>(
        "transactions?subscription_id=" +
          subId +
          "&status=completed&per_page=10&order_by=id%5BDESC%5D",
      );
      const paid = transactions.find(
        (tx) =>
          tx.subscription_id === subId &&
          tx.customer_id === sub.customer_id &&
          tx.status === "completed" &&
          matches(tx, row.price, row.cents) &&
          (Date.parse(tx.billing_period?.ends_at ?? "") === end ||
            (!tx.billing_period &&
              tx.id === row.txn &&
              sub.first_billed_at &&
              Date.parse(sub.first_billed_at) ===
                Date.parse(sub.current_billing_period!.starts_at))) &&
          Number(tx.details?.adjusted_totals?.grand_total) > 0,
      );
      if (paid) {
        renewing = !sub.scheduled_change;
        until = renewing
          ? end
          : Math.min(end, Date.parse(sub.scheduled_change!.effective_at));
        if (!Number.isFinite(until)) invalid();
        status = "paid";
      }
    }
    db.prepare(
      "UPDATE paddle_sandbox SET subscription=?,status=?,paid_until=?,renewing=? WHERE id=?",
    ).run(subId, status, until, Number(renewing), row.id);
  }
  async function action(user: Pick<Account, "email">, what: unknown) {
    const { email } = user;
    if (inFlight.has(email))
      throw new Problem("Aguarda a conclusão do pedido.", 409);
    inFlight.add(email);
    try {
      const row = lookup(email);
      if (what === "checkout") return await checkout(email, row);
      if (what !== "check" || !row)
        throw new Problem("Não há pagamento para consultar.", 404);
      // Mark before I/O, so a webhook arriving during reconciliation schedules another run.
      db.prepare("UPDATE paddle_sandbox SET refresh_after=? WHERE id=?").run(
        now() + (row.status === "pending" ? 120000 : 3600000),
        row.id,
      );
      try {
        await sync(row);
      } catch {
        db.prepare("UPDATE paddle_sandbox SET refresh_after=? WHERE id=?").run(
          now() + 60000,
          row.id,
        );
        invalid();
      }
      return info(email);
    } finally {
      inFlight.delete(email);
    }
  }
  function webhook(raw: Buffer, signature: string) {
    if (!signed(raw, signature, webhookSecret, now()))
      throw new Problem("Assinatura inválida.", 401);
    let event;
    try {
      event = JSON.parse(raw.toString());
    } catch {
      throw new Problem("Evento inválido.");
    }
    const data = event?.data,
      kind = event?.event_type;
    if (typeof kind !== "string" || !data)
      throw new Problem("Evento inválido.");
    if (!/^(subscription|transaction|adjustment)\./.test(kind)) return;
    const txn = kind.startsWith("transaction.") ? data.id : data.transaction_id;
    const subscription = kind.startsWith("subscription.")
      ? data.id
      : data.subscription_id;
    db.prepare(
      "UPDATE paddle_sandbox SET refresh_after=0 WHERE status!='closed' AND (txn=? OR subscription=?)",
    ).run(
      typeof txn === "string" ? txn : null,
      typeof subscription === "string" ? subscription : null,
    );
  }
  let running = false;
  async function refresh() {
    if (running) return;
    running = true;
    try {
      const due = db
        .prepare(
          "SELECT email FROM paddle_sandbox WHERE status!='closed' AND refresh_after<=? ORDER BY refresh_after LIMIT 10",
        )
        .all(now());
      for (const row of due) {
        try {
          await action({ email: String(row.email) }, "check");
        } catch {
          console.warn(
            "Paddle Sandbox indisponível. A verificação será repetida.",
          );
        }
      }
    } finally {
      running = false;
    }
  }
  return {
    active,
    info,
    action,
    webhook,
    refresh,
    hasOrder: (email: string) => inFlight.has(email) || !!lookup(email),
  };
}
