import { test, type TestContext } from "node:test";
import { strict as assert } from "node:assert";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { accounts } from "../src/accounts.ts";
import { application } from "../src/server.ts";
import { openArchive } from "../src/store.ts";
import { premium } from "../src/premium.ts";
import { billing } from "../src/billing.ts";
import { fakePaddle } from "./paddle-fixture.ts";
import { readings } from "../src/readings.ts";

const owner = "titular@example.test";
const guest = "ana@example.test";
const other = "rita@example.test";
function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "mtb-plans-"));
  const home = openArchive(root);
  t.after(() => {
    home.db.close();
    rmSync(root, { recursive: true, force: true });
  });
  const codes = new Map<string, string>();
  const provider = {
    async sendCode(to: string, code: string) {
      codes.set(to, code);
    },
    async *list() {},
    async message(): Promise<never> {
      throw Error();
    },
    async attachment(): Promise<never> {
      throw Error();
    },
  };
  const config = {
    owner,
    ownerSender: "sender@example.test",
    domain: "example.test",
  };
  return { home, codes, provider, config };
}

test("open sign-up requires a confirmed code, protects suspended accounts and keeps registrations on restart", async (t) => {
  const { home, codes, provider, config } = fixture(t);
  const credentials = { ...config, sendCode: provider.sendCode };
  const initial = accounts(home, { ...credentials, guests: [guest] });
  await initial.begin(other);
  assert.equal(codes.has(other), false);
  initial.close();
  const auth = accounts(home, { ...credentials, openSignup: true });
  await auth.begin(guest);
  await auth.begin(config.ownerSender);
  assert.equal(codes.size, 0);
  const { id } = await auth.begin(other);
  assert.equal(auth.members.has(other), false);
  assert.throws(() => auth.verify(other, id, ""), /inválido/);
  assert.equal(
    home.db.prepare("SELECT 1 FROM accounts WHERE email=?").get(other),
    undefined,
  );
  const token = auth.verify(other, id, codes.get(other));
  const created = auth.session(token)!;
  assert.notEqual(created.store.root, home.root);
  assert.equal(created.verified, true);
  assert.throws(() => auth.verify(other, id, codes.get(other)));
  const plans = premium(home, auth.members);
  const administrator = auth.members.get(owner)!;
  plans.change(administrator, other, "grant");
  assert.equal(plans.source(created), "gift");
  const unavailable = readings(
    home,
    config,
    async () => assert.fail(),
    undefined,
    () => true,
  );
  assert.equal(unavailable.allowed(created), false);
  auth.close();
  const reopened = accounts(home, credentials);
  t.after(() => reopened.close());
  assert.equal(reopened.members.get(other)!.address, created.address);
  assert.equal(
    premium(home, reopened.members).source(reopened.members.get(other)!),
    "gift",
  );
  assert.equal(reopened.members.has(guest), false);
});

test("owner offers, paid subscriptions and PDF consent are independent, isolated and reversible", async (t) => {
  const { home, codes, provider, config } = fixture(t);
  const paddle = fakePaddle();
  const receipt = readFileSync("dist/example/2026-01-002.pdf");
  let reads = 0;
  assert.throws(
    () =>
      application(
        home,
        config,
        provider,
        "https://example.test",
        null,
        paddle.config,
      ),
    /restrita/,
  );
  const server = application(
    home,
    { ...config, openSignup: true, paidGemini: true },
    provider,
    undefined,
    async (pdf) => {
      reads++;
      assert.deepEqual(pdf, receipt);
      return {
        model: "fixture",
        inputTokens: 0,
        outputTokens: 0,
        documents: [],
      };
    },
    paddle.config,
  );
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    server.close();
    await once(server, "close");
  });
  const addr = server.address();
  assert.ok(addr && typeof addr !== "string");
  const base = "http://127.0.0.1:" + addr.port;
  const post = (
    path: string,
    data: unknown,
    headers: Record<string, string> = {},
  ) =>
    fetch(base + path, {
      method: "POST",
      headers: { origin: base, "X-Arquivo": "1", ...headers },
      body: JSON.stringify(data),
    });
  async function login(email: string) {
    const { id } = await (await post("/auth/start", { email })).json();
    const res = await post("/auth/verify", {
      email,
      id,
      code: codes.get(email),
    });
    const cookie = res.headers.get("set-cookie")!.split(";")[0];
    const html = await (await fetch(base, { headers: { cookie } })).text();
    return {
      cookie,
      "X-Session": /name="arquivo" content="(.*?)"/.exec(html)![1],
    };
  }
  const landing = await (await fetch(base + "/exemplo")).text();
  assert.match(landing, /Criar conta gratuita/);
  assert.match(landing, /5,99 €.*mês/);
  assert.match(landing, /Ainda não aceitamos pagamentos/);
  assert.doesNotMatch(landing, /por convite|sandbox|checkout/i);
  const admin = await login(owner),
    first = await login(guest),
    second = await login(other);
  const get = async (headers: Record<string, string>, settings = true) =>
    (
      await post(
        "/collection",
        { scope: "month", month: "2026-01", term: "", settings },
        headers,
      )
    ).json();
  const route = "/premium/gift";
  const grant = { action: "grant", email: guest.toUpperCase() };
  codes.clear();
  assert.equal((await post(route, grant)).status, 401);
  assert.equal(
    (await post(route, grant, { ...admin, cookie: first.cookie })).status,
    401,
  );
  assert.equal(
    (await post(route, { ...grant, owner: true }, first)).status,
    403,
  );
  assert.equal(
    (await post(route, { ...grant, email: "unknown@example.test" }, admin))
      .status,
    400,
  );
  assert.equal((await get(first)).plan, "free");
  assert.deepEqual(await (await post(route, grant, admin)).json(), [guest]);
  assert.equal((await post(route, grant, admin)).status, 409);
  assert.equal((await get(first)).plan, "gift");
  assert.equal((await get(first)).configured, true);
  assert.equal((await get(first)).gifts, undefined);
  assert.equal((await get(second)).configured, false);
  assert.equal((await get(second)).gifts, undefined);
  assert.equal((await get(admin, false)).gifts, undefined);
  assert.deepEqual((await get(admin)).gifts, [guest]);
  const payment = "/premium/payment";
  assert.equal((await get(first)).billing, undefined);
  assert.equal((await get(admin)).billing, undefined);
  assert.equal(
    (await post(payment, { action: "checkout" }, first)).status,
    403,
  );
  assert.equal(
    (await post(payment, { action: "checkout" }, admin)).status,
    403,
  );
  assert.equal(paddle.state.calls, 0);
  const added = await fetch(base + "/import", {
    method: "POST",
    body: new Uint8Array(receipt),
    headers: {
      ...first,
      origin: base,
      "X-Arquivo": "1",
      "X-Received": "2026-01-05",
      "Content-Type": "application/pdf",
    },
  });
  assert.equal(added.status, 200);
  const { hash } = await added.json();
  assert.equal((await post("/read", { hash, version: 0 }, first)).status, 400);
  assert.equal(reads, 0);
  assert.equal(
    (await post("/read", { hash, version: 0, authorize: true }, first)).status,
    200,
  );
  assert.equal(reads, 1);
  assert.equal((await get(second)).docs.length, 0);
  const revoke = { email: guest, action: "revoke" };
  assert.equal((await post(route, revoke, second)).status, 403);
  const before = await get(first);
  assert.deepEqual(await (await post(route, revoke, admin)).json(), []);
  const after = await get(first);
  assert.equal(after.plan, "free");
  assert.equal(after.configured, false);
  assert.equal(before.inbox.address, after.inbox.address);
  assert.equal(before.docs.length, 1);
  assert.deepEqual(after.docs, before.docs);
  assert.deepEqual(
    Buffer.from(
      await (
        await fetch(base + "/pdf/" + hash, { headers: first })
      ).arrayBuffer(),
    ),
    receipt,
  );
  assert.equal(
    (
      await post(
        "/read",
        { authorize: true, hash: "a".repeat(64), version: 0 },
        first,
      )
    ).status,
    403,
  );
  assert.equal(codes.size, 0);

  const purchase = {
    action: "checkout",
    email: guest,
    cents: 1,
    status: "paid",
    price_id: "untrusted",
  };
  const checkout = await (await post(payment, purchase, second)).json();
  assert.equal(
    checkout.url,
    paddle.config.checkoutURL + "?transaction_id=" + paddle.txn,
  );
  assert.deepEqual(
    await (await post(payment, purchase, second)).json(),
    checkout,
  );
  assert.equal(paddle.state.creates, 1);
  assert.equal((await get(second)).billing.cents, 750);
  assert.equal((await get(second)).billing.status, "pending");
  assert.equal(
    (await post(route, { ...grant, email: other }, admin)).status,
    409,
  );
  assert.equal(
    (
      await post(
        payment,
        { action: "check", status: "paid", email: other },
        first,
      )
    ).status,
    404,
  );
  const check = () =>
    post(payment, { action: "check", status: "paid", email: guest }, second);
  assert.equal((await check()).status, 200);
  assert.equal((await get(second)).configured, false);
  const event = paddle.event();
  const webhook = (signature: string) =>
    fetch(base + "/paddle/webhook", {
      method: "POST",
      body: event.raw,
      headers: { "paddle-signature": signature },
    });
  assert.equal((await webhook("bad")).status, 401);
  assert.equal((await webhook(event.signature)).status, 200);
  assert.equal((await get(second)).plan, "free");
  paddle.state.completed = true;
  assert.equal((await check()).status, 200);
  const subscription = await get(second);
  assert.equal(subscription.plan, "paid");
  assert.equal(subscription.configured, true);
  assert.equal(subscription.billing.portal, paddle.config.portalURL);
  assert.equal(subscription.billing.renewing, true);
  assert.equal((await get(first)).billing.portal, null);
  assert.equal((await get(second, false)).billing, undefined);
  assert.equal((await post(payment, purchase, second)).status, 409);
  assert.equal(
    (await post(route, { ...grant, email: other }, admin)).status,
    409,
  );
  assert.equal(JSON.stringify(subscription).includes(paddle.config.key), false);
  assert.equal(
    JSON.stringify(subscription).includes(paddle.state.order),
    false,
  );
  paddle.state.renewing = false;
  await check();
  assert.equal((await get(second)).billing.renewing, false);
  assert.equal((await get(second)).plan, "paid");
  paddle.state.status = "canceled";
  await check();
  assert.equal((await get(second)).plan, "free");
  assert.equal((await get(second)).billing.portal, paddle.config.portalURL);
  assert.equal(
    (await post(route, { ...grant, email: other }, admin)).status,
    200,
  );
  assert.equal((await get(second)).plan, "gift");
  assert.equal((await post(payment, purchase, second)).status, 403);
  assert.equal(paddle.state.creates, 1);
  assert.equal(reads, 1);
  assert.equal(codes.size, 0);
});

test("Paddle Sandbox requires a bound completed transaction for each month, handles failures, refunds, replays and expiry", async (t) => {
  const { home, config, provider, codes } = fixture(t);
  const auth = accounts(home, {
    ...config,
    guests: [guest],
    sendCode: provider.sendCode,
  });
  t.after(() => auth.close());
  let time = Date.now();
  const clock = () => time;
  const { state, config: paddle, event, month } = fakePaddle(clock);
  for (const override of [
    { priceCents: 0 },
    { key: "live" },
    { checkoutURL: "https://example.test" },
    { portalURL: "https://sandbox-customer-portal.paddle.com/portal?token=x" },
  ])
    assert.throws(() => billing(home, { ...paddle, ...override }), /inválida/);
  const payments = billing(home, paddle, clock);
  const user = auth.members.get(guest)!;
  await auth
    .begin(guest)
    .then(({ id }) => auth.verify(guest, id, codes.get(guest)));
  const check = () => payments.action(user, "check");
  const order = () => payments.action(user, "checkout");
  state.wrongCycle = true;
  await assert.rejects(order(), /confirmar/);
  state.wrongCycle = false;
  state.extraTax = true;
  await assert.rejects(order(), /confirmar/);
  state.extraTax = false;
  const attempt = order();
  await assert.rejects(order(), /Aguarda/);
  assert.throws(() =>
    premium(home, auth.members, payments).change(
      auth.members.get(owner)!,
      guest,
      "grant",
    ),
  );
  await attempt;
  state.completed = true;
  state.wrongOrder = true;
  await assert.rejects(check(), /confirmar/);
  state.wrongOrder = false;
  state.wrongPrice = true;
  await assert.rejects(check(), /confirmar/);
  assert.equal(payments.active(guest), false);
  state.wrongPrice = false;
  const { raw, signature } = event();
  assert.throws(
    () => payments.webhook(Buffer.concat([raw, Buffer.from(" ")]), signature),
    /Assinatura/,
  );
  assert.throws(
    () => payments.webhook(raw, event(Math.floor(time / 1000) - 6).signature),
    /Assinatura/,
  );
  payments.webhook(raw, signature);
  payments.webhook(raw, signature);
  await payments.refresh();
  assert.equal(payments.active(guest), true);
  assert.equal(payments.info(guest).until, time + month);
  time += month;
  state.offline = true;
  await assert.rejects(check(), /confirmar/);
  assert.equal(payments.active(guest), false);
  state.offline = false;
  state.period = 2;
  await check();
  assert.equal(payments.active(guest), false);
  state.paid = 2;
  await check();
  assert.equal(payments.info(guest).until, time + month);
  assert.equal(payments.active(guest), true);
  state.refunded = true;
  await check();
  assert.equal(payments.active(guest), false);
  state.refunded = false;
  state.status = "past_due";
  await check();
  assert.equal(payments.active(guest), false);
  state.status = "canceled";
  await check();
  const late = event();
  payments.webhook(late.raw, late.signature);
  await payments.refresh();
  assert.equal(payments.hasOrder(guest), false);
  assert.equal(payments.active(guest), false);
});
