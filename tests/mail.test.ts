import { test, type TestContext } from "node:test";
import { strict as assert } from "node:assert";
import { mkdtempSync, rmSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { once } from "node:events";
import { PDFDocument } from "@napi-rs/canvas";
import { openArchive, hashOf } from "../src/store.ts";
import { accounts, sessionSeconds, type Account } from "../src/accounts.ts";
import { application } from "../src/server.ts";
import { inbox } from "../src/inbox.ts";
import { resend, type Mailbox } from "../src/resend.ts";

const owner = "clara@example.com",
  guest = "ana@example.com",
  sender = "work@example.com";
const access = {
  owner,
  guests: [guest],
  domain: "receiving.example.com",
  ownerSender: sender,
};
function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "mtb-mail-"));
  const home = openArchive(root);
  t.after(() => {
    home.db.close();
    rmSync(root, { recursive: true, force: true });
  });
  return home;
}
function pdf(text: string) {
  const doc = new PDFDocument();
  const page = doc.beginPage(120, 200);
  page.fillText(text, 10, 20);
  doc.endPage();
  return doc.close();
}
function provider() {
  const codes = new Map<string, string>();
  const mock: Mailbox = {
    async sendCode(to, code) {
      codes.set(to, code);
    },
    async *list() {},
    async message() {
      throw Error("unexpected message");
    },
    async attachment() {
      throw Error("unexpected attachment");
    },
  };
  return { codes, mock };
}
test("owner is pinned, aliases cannot log in, codes expire and sessions are revocable", async (t) => {
  const db = fixture(t);
  const { codes, mock } = provider();
  let now = Date.now();
  const auth = accounts(db, { ...access, sendCode: mock.sendCode }, () => now);
  t.after(() => auth.close());
  assert.throws(
    () => accounts(db, { ...access, owner: guest, sendCode: mock.sendCode }),
    /titular/,
  );
  assert.throws(
    () =>
      accounts(db, { ...access, guests: [sender], sendCode: mock.sendCode }),
    /remetente/,
  );
  assert.notEqual(
    auth.members.get(owner)!.address,
    auth.members.get(guest)!.address,
  );
  assert.equal(auth.members.get(owner)!.store.root, db.root);
  assert.notEqual(auth.members.get(guest)!.store.root, db.root);
  assert.equal(auth.members.get(owner)!.verified, false);
  await auth.begin(sender);
  assert.equal(codes.size, 0);
  const start = await auth.begin(owner.toUpperCase());
  assert.match(codes.get(owner)!, /^\d{8}$/);
  assert.equal((await auth.begin(owner)).id, start.id);
  assert.throws(
    () => auth.verify(guest, start.id, codes.get(owner)),
    /inválido/,
  );
  for (let i = 0; i < 5; i++)
    assert.throws(() => auth.verify(owner, start.id, "x"), /inválido/);
  assert.throws(
    () => auth.verify(owner, start.id, codes.get(owner)),
    /inválido/,
  );
  now += 60001;
  const second = await auth.begin(owner);
  now += 600000;
  assert.throws(
    () => auth.verify(owner, second.id, codes.get(owner)),
    /expirado/,
  );
  const login = async () =>
    auth.verify(owner, (await auth.begin(owner)).id, codes.get(owner));
  const current = await auth.begin(owner);
  const token = auth.verify(owner, current.id, codes.get(owner));
  assert.throws(
    () => auth.verify(owner, current.id, codes.get(owner)),
    /inválido/,
  );
  assert.equal(auth.session(token)?.verified, true);
  assert.equal(
    db.db.prepare("SELECT token FROM sessions").get()!.token,
    hashOf(token),
  );
  auth.logout(token);
  assert.equal(auth.session(token), undefined);
  const renewed = await login();
  now += sessionSeconds * 1000;
  assert.equal(auth.session(renewed), undefined);
});

test("expired and failed delivery attempts never create a session", async (t) => {
  const db = fixture(t);
  const auth = accounts(db, {
    ...access,
    sendCode: async () => {
      throw Error("private provider details");
    },
  });
  t.after(() => auth.close());
  await assert.rejects(auth.begin(owner), /enviar o código/);
  assert.equal(auth.members.get(owner)?.verified, false);
  assert.equal(db.db.prepare("select * from sessions").get(), undefined);
  for (let i = 0; i < 19; i++) await auth.begin("unknown@example.com");
  await assert.rejects(auth.begin("unknown@example.com"), /minuto/);
});

test("the session alone selects the archive, including PDF, page, search, correction, export and logout", async (t) => {
  const db = fixture(t);
  const bytes = pdf("private");
  const hash = db.addFile(bytes, 1, null);
  db.addMessage(
    "mail",
    "2026-04-04",
    "Example",
    [{ hash, name: "private.pdf" }],
    hash,
  );
  const { codes, mock } = provider();
  const server = application(db, access, mock);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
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
  const login = async (email: string) => {
    const { id } = await (await post("/auth/start", { email })).json();
    const body = { email, id, code: codes.get(email) };
    const res = await post("/auth/verify", body);
    const auth = res.headers.get("set-cookie")!;
    assert.match(auth, /HttpOnly; SameSite=Strict/);
    assert.equal((await post("/auth/verify", body)).status, 401);
    const cookie = auth.split(";")[0];
    const html = await (await fetch(base, { headers: { cookie } })).text();
    return {
      cookie,
      "x-session": /name="arquivo" content="(.*?)"/.exec(html)![1],
    };
  };
  const a = await login(owner),
    b = await login(guest);
  const collection = { scope: "month", month: "2026-04", term: "" };
  assert.equal(
    (await post("/collection", collection, { ...a, cookie: b.cookie })).status,
    401,
  );
  const original = await (await post("/collection", collection, a)).json();
  assert.equal(original.docs.length, 1);
  assert.deepEqual(
    (
      await (
        await post(
          "/collection",
          { ...collection, email: owner, scope: "search", term: "private" },
          b,
        )
      ).json()
    ).docs,
    [],
  );
  for (const path of [
    "/pdf/" + hash,
    "/pdf/" + hash + "/1",
    "/pdf/" + hash + "?download",
  ]) {
    assert.equal((await fetch(base + path, { headers: b })).status, 404);
    assert.equal((await fetch(base + path, { headers: a })).status, 200);
  }
  assert.equal(
    (
      await post(
        "/export",
        { month: collection.month, stamp: original.stamp },
        b,
      )
    ).status,
    409,
  );
  assert.equal(
    (
      await post(
        "/export",
        { month: collection.month, stamp: original.stamp },
        a,
      )
    ).status,
    200,
  );
  assert.equal(
    (await post("/confirm", { hash, version: 0, records: [] }, b)).status,
    409,
  );
  assert.equal(
    (await post("/read", { hash, version: 0, authorize: true }, b)).status,
    403,
  );
  assert.equal(db.file(hash).confirmed, null);
  assert.equal((await post("/logout", {}, a)).status, 200);
  assert.equal((await post("/collection", collection, a)).status, 401);
  assert.equal(
    (await fetch(base + "/pdf/" + hash, { headers: a })).status,
    401,
  );
  assert.equal((await post("/inbox", {}, b)).status, 200);
});

function setup(t: TestContext) {
  const store = fixture(t);
  const account: Account = {
    email: owner,
    address: "private@inbound.example",
    store,
    verified: true,
    senders: [owner, sender],
  };
  const ad = pdf("ads"),
    bill = pdf("bill");
  const mail = {
    id: "x",
    to: [account.address],
    from: "Clara <" + sender + ">",
    created_at: "2026-03-31T23:30:00Z",
    authentication: { dkim: "pass", dmarc: "pass" },
    attachments: [
      {
        id: "a",
        filename: "promo.pdf",
        content_type: "application/pdf",
        size: ad.length,
      },
      {
        id: "b",
        filename: "../Fatura.pdf",
        content_type: "application/octet-stream",
        size: bill.length,
      },
      { id: "c", filename: "logo.gif", content_type: "image/gif", size: 1 },
    ],
  };
  const { mock } = provider();
  mock.list = async function* () {
    yield mail;
  };
  mock.message = async () => mail;
  mock.attachment = async (_, p) => (p.id === "a" ? ad : bill);
  const box = inbox(account, mock);
  return { box, mail, store, mock, account, ad, bill };
}

test("unverified accounts, forged senders, wrong addresses, missing alignment and oversized inputs cannot import", async (t) => {
  const { box, account, mock, mail, store } = setup(t);
  let downloads = 0;
  mock.attachment = async () => {
    downloads++;
    return pdf("never");
  };
  account.verified = false;
  await box.sync();
  assert.equal(box.status().checked, null);
  account.verified = true;
  mock.list = async function* () {
    yield { ...mail, id: "to", to: ["different@example.com"] };
    yield { ...mail, id: "many", to: [account.address, "other@example.com"] };
    yield { ...mail, id: "from", from: "other@example.com" };
    yield {
      ...mail,
      id: "alias",
      from: "clara@example.com <other@example.com>",
    };
    for (const id of ["fail", "missing", "large", "empty"])
      yield { ...mail, id };
  };
  mock.message = async (id) => ({
    ...mail,
    id,
    ...(id === "fail"
      ? { authentication: { dkim: "pass", dmarc: "fail" } }
      : id === "missing"
        ? { authentication: null }
        : id === "large"
          ? {
              attachments: [{ ...mail.attachments[0], size: 16 * 1024 * 1024 }],
            }
          : { attachments: [] }),
  });
  await box.sync();
  assert.equal(downloads, 0);
  assert.equal(box.status().failed, false);
  assert.equal(store.collection("2026-04").docs.length, 0);
  assert.equal(
    store.db.prepare("SELECT count(*) n FROM deliveries").get()!.n,
    7,
  );
});
test("mail is atomic, retryable, ordered and idempotent after concurrent sync and restart", async (t) => {
  const { box, mock, store, ad, bill, account } = setup(t);
  let calls = 0;
  mock.attachment = async (_, p) => {
    calls++;
    if (p.id === "b") throw Error("transport");
    return ad;
  };
  await Promise.all([box.sync(), box.sync()]);
  assert.equal(calls, 2);
  assert.equal(box.status().failed, true);
  assert.equal(box.status().checked, null);
  assert.deepEqual(readdirSync(join(store.root, "pdf")), []);
  mock.attachment = async (_, p) => (p.id === "a" ? ad : bill);
  store.db.exec(
    "CREATE TRIGGER broken BEFORE INSERT ON messages BEGIN SELECT RAISE(ABORT,'test'); END",
  );
  await box.sync();
  assert.deepEqual(readdirSync(join(store.root, "pdf")), []);
  assert.equal(store.db.prepare("select * from files").get(), undefined);
  store.db.exec("DROP TRIGGER broken");
  await box.sync();
  assert.equal(box.status().failed, false);
  assert.equal(box.status().received, 1);
  const [message] = store.collection("2026-04").docs;
  assert.equal(message.received, "2026-04-01");
  assert.equal(message.files.length, 2);
  assert.equal(message.files[1].name, ".._Fatura.pdf");
  assert.equal(message.files[1].reading, null);
  assert.equal(message.main, hashOf(bill));
  assert.deepEqual(store.original(message.main), bill);
  mock.attachment = async () => {
    throw Error("duplicate");
  };
  const other = inbox(account, mock);
  await other.sync();
  assert.equal(other.status().failed, false);
  assert.equal(store.collection("2026-04").docs.length, 1);
});
test("a broken secondary PDF visibly rejects the whole email", async (t) => {
  const { box, mock, store, ad } = setup(t);
  mock.attachment = async (_, p) =>
    p.id === "a" ? ad : Buffer.from("invalid");
  await box.sync();
  assert.equal(box.status().recent[0].result, "invalid");
  assert.deepEqual(readdirSync(join(store.root, "pdf")), []);
});
test("Resend pagination filters the recipient and never forwards the key to attachment storage", async () => {
  const id = "00000000-0000-0000-0000-000000000001",
    part = { id, filename: "a.pdf", content_type: "application/pdf", size: 3 };
  const urls: URL[] = [];
  let cdn = "https://cdn.resend.app/path";
  const mailbox = resend("private", "from@example.com", async (input, init) => {
    const u = new URL(String(input));
    urls.push(u);
    const auth = new Headers(init?.headers).get("authorization");
    assert.equal(init?.redirect, "error");
    if (u.hostname === "cdn.resend.app") {
      assert.equal(auth, null);
      return new Response("abc");
    }
    assert.equal(auth, "Bearer private");
    if (u.pathname.endsWith(id))
      return Response.json({ id, download_url: cdn });
    assert.equal(u.searchParams.get("to"), owner);
    return Response.json({
      data: [{ id }],
      has_more: !u.searchParams.get("after"),
    });
  });
  const pages = [];
  for await (const item of mailbox.list(owner)) pages.push(item);
  assert.equal(pages.length, 2);
  assert.equal(urls[1].searchParams.get("after"), id);
  assert.equal((await mailbox.attachment(id, part)).toString(), "abc");
  cdn = "https://resend.app.example.org/fake";
  await assert.rejects(mailbox.attachment(id, part), /Origem/);
});

test("hosted mode accepts only the configured origin and issues a Secure host-only session", async (t) => {
  const db = fixture(t);
  const { codes, mock } = provider();
  const host = "arquivo.example.org",
    origin = "https://" + host;
  for (const invalid of [
    "http://arquivo.example.org",
    origin + "/app",
    origin + "/",
  ]) {
    assert.throws(() => application(db, access, mock, invalid), /HTTPS/);
  }
  const server = application(db, access, mock, origin);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const addr = server.address();
  assert.ok(addr && typeof addr !== "string");
  const { request } = await import("node:http");
  function send(
    path: string,
    fields?: unknown,
    extra: Record<string, string> = {},
  ) {
    return new Promise<{
      status: number;
      headers: import("node:http").IncomingHttpHeaders;
      body: string;
    }>((resolve, reject) => {
      const req = request(
        {
          host: "127.0.0.1",
          port: (addr as import("node:net").AddressInfo).port,
          path,
          method: fields ? "POST" : "GET",
          headers: {
            host,
            "X-Forwarded-Proto": "https",
            ...(fields ? { origin, "X-Arquivo": "1" } : {}),
            ...extra,
          },
        },
        (res) => {
          let body = "";
          res.on("data", (chunk) => {
            body += chunk;
          });
          res.on("end", () =>
            resolve({ status: res.statusCode!, headers: res.headers, body }),
          );
        },
      );
      req.on("error", reject);
      req.end(fields ? JSON.stringify(fields) : undefined);
    });
  }
  assert.equal(
    (await send("/", undefined, { host: "not-allowed.example.org" })).status,
    403,
  );
  for (const path of ["/exemplo", "/privacidade", "/termos", "/reembolsos"]) {
    assert.equal(
      (await send(path, undefined, { "Sec-Fetch-Site": "cross-site" })).status,
      200,
    );
    assert.equal(
      (await send(path, undefined, { "X-Forwarded-Proto": "http" })).headers
        .location,
      origin + path,
    );
  }
  const http = await send("/", undefined, { "X-Forwarded-Proto": "http" });
  assert.equal(http.status, 308);
  assert.equal(http.headers.location, origin + "/");
  assert.equal(
    (
      await send(
        "/auth/start",
        { email: owner },
        { "X-Forwarded-Proto": "http" },
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await send(
        "/auth/start",
        { email: owner },
        { origin: "https://other.example.org" },
      )
    ).status,
    403,
  );
  assert.equal(codes.size, 0);
  const page = await send("/");
  assert.equal(page.headers["strict-transport-security"], "max-age=31536000");
  assert.equal(page.headers["cache-control"], "no-store");
  assert.ok(!page.body.includes(owner));
  const { id } = JSON.parse((await send("/auth/start", { email: owner })).body);
  const opened = await send("/auth/verify", {
    id,
    email: owner,
    code: codes.get(owner),
  });
  const cookie = opened.headers["set-cookie"]![0];
  assert.match(
    cookie,
    /^__Host-arquivo=[a-f0-9]{64}; Secure; HttpOnly; SameSite=Strict; Path=\//,
  );
  assert.doesNotMatch(cookie, /Domain=/i);
  assert.match(
    (await send("/", undefined, { cookie: cookie.split(";")[0] })).body,
    /name="arquivo"/,
  );
});

test("one owner migration keeps the original address working, without duplicating mail", async (t) => {
  const { box, mail, account, store, mock } = setup(t);
  account.previousAddress = "private@legacy.resend.app";
  mail.to = [account.previousAddress];
  let filter = "";
  mock.list = async function* (to) {
    filter = to;
    yield mail;
    yield mail;
  };
  await box.sync();
  assert.equal(filter, account.address + "," + account.previousAddress);
  assert.equal(store.collection("2026-04").docs.length, 1);
  assert.equal(box.status().address, account.address);
});

test("the snapshot preserves the private archive and credentials never move with it", async (t) => {
  const { inspectArchive, snapshot } = await import("../scripts/snapshot.ts");
  const { box, store } = setup(t);
  const { codes, mock } = provider();
  const auth = accounts(store, {
    ...access,
    guests: [],
    sendCode: mock.sendCode,
  });
  const challenge = await auth.begin(owner);
  const token = auth.verify(owner, challenge.id, codes.get(owner));
  await box.sync();
  const target = join(store.root, "snapshot");
  const saved = await snapshot(store.root, target);
  assert.deepEqual(saved, { ...inspectArchive(store.root), sessions: 0 });
  assert.equal(saved.documents, 2);
  assert.equal(saved.messages, 1);
  assert.equal(auth.session(token)?.email, owner);
  const restored = openArchive(target);
  try {
    assert.equal(
      restored.db.prepare("SELECT count(*) n FROM sessions").get()!.n,
      0,
    );
    assert.deepEqual(
      restored.collection("2026-04"),
      store.collection("2026-04"),
    );
  } finally {
    restored.db.close();
  }
  await assert.rejects(snapshot(store.root, target), /EEXIST/);
});

test("guest PDF consent, isolation, limits and failure handling at the HTTP boundary", async (t) => {
  const home = fixture(t);
  const { codes, mock } = provider();
  const blocked = "other@example.test";
  const config = {
    ...access,
    guests: [guest, blocked],
    readers: [guest],
    paidGemini: true,
  };
  const bytes = pdf("approved");
  const shared = home.addFile(bytes, 1, null);
  const privateHash = home.addFile(pdf("not shared"), 1, null);
  let attempts = 0;
  let release!: () => void;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  let sent!: () => void;
  const dispatched = new Promise<void>((resolve) => {
    sent = resolve;
  });
  const server = application(home, config, mock, undefined, async (input) => {
    attempts++;
    assert.deepEqual(input, bytes);
    if (attempts === 1) throw Error("secret upstream debug text");
    sent();
    await wait;
    return { model: "test", documents: [], inputTokens: 1, outputTokens: 1 };
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const addr = server.address();
  assert.ok(addr && typeof addr !== "string");
  const base = "http://127.0.0.1:" + addr.port;
  const post = (
    path: string,
    body: unknown,
    headers: Record<string, string> = {},
  ) =>
    fetch(base + path, {
      method: "POST",
      headers: { origin: base, "X-Arquivo": "1", ...headers },
      body: JSON.stringify(body),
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
  const authorized = await login(guest);
  const other = await login(blocked);
  const collection = async (headers: Record<string, string>) =>
    (
      await post(
        "/collection",
        { scope: "month", month: "2026-01", term: "" },
        headers,
      )
    ).json();
  assert.equal((await collection(authorized)).configured, true);
  assert.equal((await collection(other)).configured, false);
  for (const headers of [authorized, other]) {
    const res = await fetch(base + "/import", {
      method: "POST",
      body: new Uint8Array(bytes),
      headers: {
        ...headers,
        origin: base,
        "X-Arquivo": "1",
        "X-Received": "2026-01-03",
        "content-type": "application/pdf",
      },
    });
    assert.equal(res.status, 200);
  }
  const request = { hash: shared, version: 0, authorize: true };
  assert.equal(
    (await post("/read", { ...request, email: guest }, other)).status,
    403,
  );
  for (const authorize of [undefined, false, 1, "true"])
    assert.equal(
      (await post("/read", { ...request, authorize }, authorized)).status,
      400,
    );
  assert.equal(
    (await post("/read", { ...request, hash: privateHash }, authorized)).status,
    404,
  );
  assert.equal(
    (await post("/read", { ...request, version: 2 }, authorized)).status,
    409,
  );
  assert.equal(attempts, 0);
  const failed = await post("/read", request, authorized);
  assert.equal(failed.status, 502);
  assert.equal(failed.headers.get("X-Reads-Left"), "9");
  assert.doesNotMatch(await failed.text(), /secret/);
  assert.equal((await collection(authorized)).docs[0].files[0].reading, null);
  const next = post("/read", request, authorized);
  await dispatched;
  assert.equal((await post("/read", request, authorized)).status, 429);
  release();
  assert.equal((await next).status, 200);
  assert.equal(attempts, 2);
  assert.equal((await collection(authorized)).readsLeft, 8);
  assert.deepEqual(
    (await collection(authorized)).docs[0].files[0].reading.records,
    [],
  );
  assert.equal(home.file(shared).reading, null);
  assert.equal((await collection(other)).docs[0].files[0].reading, null);
  assert.equal(
    (await post("/read", { ...request, version: 1 }, authorized)).status,
    409,
  );
  home.db
    .prepare("UPDATE reading_usage SET attempts=10 WHERE email=?")
    .run(guest);
  assert.equal((await post("/read", request, authorized)).status, 429);
  assert.equal(attempts, 2);
});

test("usage persists across restarts, resets at Lisbon midnight and needs both guest grants", async (t) => {
  const { readings } = await import("../src/readings.ts");
  const db = fixture(t);
  const { mock } = provider();
  const auth = accounts(db, { ...access, sendCode: mock.sendCode });
  t.after(() => auth.close());
  const member = auth.members.get(guest)!;
  const config = { ...access, readers: [guest], paidGemini: true };
  const fake = async () => {
    throw Error("failed");
  };
  let now = new Date("2026-06-30T22:59Z");
  const clock = () => now;
  assert.equal(readings(db, config, null).allowed(member), false);
  assert.equal(
    readings(db, { ...config, paidGemini: false }, fake).allowed(member),
    false,
  );
  assert.equal(
    readings(db, { ...config, readers: [] }, fake).allowed(member),
    false,
  );
  const requests = readings(db, config, fake, clock);
  await assert.rejects(
    requests.read(member, member.store.addFile(pdf("data"), 1, null), 0),
    /falhou/,
  );
  assert.equal(readings(db, config, fake, clock).remaining(member), 9);
  db.db
    .prepare("INSERT INTO reading_usage VALUES(?,?,?)")
    .run(owner, "2026-06-30", 49);
  assert.equal(requests.remaining(member), 0);
  now = new Date("2026-06-30T23:00Z");
  assert.equal(requests.remaining(member), 10);
});

test("public example uses the real monthly export and leaves login and privacy accessible", async (t) => {
  const { execFileSync } = await import("node:child_process");
  const { writeFileSync } = await import("node:fs");
  const db = fixture(t);
  const { mock, codes } = provider();
  const server = application(db, access, mock);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const addr = server.address();
  assert.ok(addr && typeof addr !== "string");
  const base = "http://127.0.0.1:" + addr.port;
  const get = (path: string) => fetch(base + path);
  assert.match(await (await get("/")).text(), /Entrar no Arquivo/);
  const example = await (await get("/exemplo")).text();
  assert.match(example, /Ver um exemplo/);
  assert.match(example, /href="#precos"/);
  assert.match(example, /id="precos"/);
  assert.match(example, /5,99 €.*mês/);
  assert.match(example, /IVA incluído/);
  assert.match(example, /10 tentativas.*50 para o conjunto/);
  assert.match(example, /Ainda não aceitamos pagamentos/);
  assert.doesNotMatch(example, /Criar conta gratuita|sandbox|checkout/i);
  const contacts = new Set<string>();
  const operators = new Set<string>();
  for (const [path, title] of [
    ["/termos", "Termos e condições"],
    ["/reembolsos", "Política de reembolso"],
    ["/privacidade", "Privacidade"],
  ]) {
    assert.ok(example.includes(`href="${path}">${title}</a>`));
    const page = await get(path);
    assert.equal(page.status, 200);
    assert.equal(page.headers.get("set-cookie"), null);
    assert.equal(page.headers.get("cache-control"), "no-store, no-transform");
    const html = await page.text();
    assert.ok(html.includes(`<h1>${title}</h1>`));
    assert.ok(html.includes(`href="${path}" aria-current="page"`));
    assert.match(html, /href="\/exemplo#precos"/);
    assert.match(html, /href="\/">Entrar no Arquivo/);
    assert.doesNotMatch(html, /<script|<form|sandbox/i);
    assert.equal((await fetch(base + path, { method: "HEAD" })).status, 200);
    const contact = /href="mailto:([^"]+)">([^<]+)<\/a>/.exec(html);
    assert.ok(contact);
    assert.equal(contact[1], contact[2]);
    contacts.add(contact[1]);
    if (path === "/termos" || path === "/privacidade") {
      const identity = /<strong>([^<]+)<\/strong>\s*\(NIF (\d{9})\)/.exec(html);
      assert.ok(identity);
      operators.add(identity[1] + " " + identity[2]);
      assert.match(html, /nome comercial\s+<strong>[^<]+<\/strong>/);
    }
    if (path === "/termos") {
      assert.match(html, /5,99 € por mês/);
      assert.match(html, /id="limites"/);
    }
    if (path === "/reembolsos") {
      assert.match(html, /id="cancelar"/);
      assert.match(html, /14 dias/);
      assert.match(html, /paddle.com\/legal\/refund-policy/);
    }
    if (path === "/privacidade") {
      assert.match(html, /id="contactos"/);
      assert.match(html, /paddle.com\/legal\/privacy/);
    }
  }
  assert.equal(contacts.size, 1);
  assert.equal(operators.size, 1);
  assert.doesNotMatch(example, /target="_blank"/);
  for (const id of ["recibo", "fatura", "folheto"]) {
    assert.ok(example.includes(`data-reader="${id}"`));
    assert.ok(
      example.includes(`<arquivo-reader data-src="/exemplo/${id}.jpg"`),
    );
    const page = await get(`/exemplo/${id}.jpg`);
    assert.equal(page.headers.get("content-type"), "image/jpeg");
    const bytes = Buffer.from(await page.arrayBuffer());
    assert.equal(bytes.readUInt16BE(), 0xffd8);
  }
  assert.equal((await get("/exemplo/outro.jpg")).status, 404);
  assert.match(await (await get("/privacidade")).text(), /email completo/);
  const zip = join(db.root, "sample.zip");
  writeFileSync(
    zip,
    Buffer.from(await (await get("/exemplo/2026-01.zip")).arrayBuffer()),
  );
  const entry = (name: string) => execFileSync("unzip", ["-p", zip, name]);
  assert.deepEqual(
    execFileSync("unzip", ["-Z1", zip], { encoding: "utf8" })
      .trim()
      .split("\n")
      .sort(),
    ["2026-01-001.pdf", "2026-01-002.pdf", "manifest.csv", "registos.csv"],
  );
  const index = entry("manifest.csv").toString();
  assert.equal(index.trim().split("\n").length, 3);
  assert.doesNotMatch(index, /Folheto/);
  const data = entry("registos.csv").toString().trim().split("\n");
  assert.equal(data.length, 2);
  assert.match(data[1], /2026-01-002.pdf.*Nuvem Azul.*24,90.*EUR/);
  for (const name of ["2026-01-001.pdf", "2026-01-002.pdf"]) {
    assert.deepEqual(
      entry(name),
      Buffer.from(await (await get("/exemplo/" + name)).arrayBuffer()),
    );
  }
  assert.equal((await get("/exemplo/archive.sqlite")).status, 404);
  assert.equal(codes.size, 0);
  assert.equal(db.collection("2026-01").docs.length, 0);
});

test("the public site serves only the demo, policies and assets and redirects old entry points without forwarding credentials", async (t) => {
  const db = fixture(t);
  const { mock, codes } = provider();
  const server = application(db, access, mock, "https://app.mailtobills.com");
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const addr = server.address();
  assert.ok(addr && typeof addr !== "string");
  const { request } = await import("node:http");
  async function visit(
    path: string,
    host = "mailtobills.com",
    method = "GET",
    proto = "https",
  ) {
    const req = request({
      host: "127.0.0.1",
      port: (addr as import("node:net").AddressInfo).port,
      path,
      method,
      headers: {
        host,
        "x-forwarded-proto": proto,
        "sec-fetch-site": "cross-site",
      },
    });
    const response = once(req, "response");
    req.end();
    const [res] = (await response) as [import("node:http").IncomingMessage];
    let body = "";
    for await (const chunk of res) body += chunk;
    return { status: res.statusCode, headers: res.headers, body };
  }
  const home = await visit("/?utm_source=github");
  assert.equal(home.status, 200);
  assert.match(home.body, /href="https:\/\/app\.mailtobills\.com\/"/);
  assert.match(home.body, /Acesso por convite/);
  for (const path of ["/termos", "/reembolsos", "/privacidade"]) {
    const policy = await visit(path + "?utm_source=test");
    assert.equal(policy.status, 200);
    assert.equal(policy.headers["set-cookie"], undefined);
    assert.equal(policy.headers["cache-control"], "no-store, no-transform");
    assert.match(policy.body, /href="https:\/\/app\.mailtobills\.com\/"/);
    assert.match(policy.body, /href="\/#precos"/);
    assert.doesNotMatch(policy.body, /utm_source|href="\/exemplo/);
    assert.equal((await visit(path, "mailtobills.com", "HEAD")).status, 200);
    assert.equal((await visit(path, "mailtobills.com", "POST")).status, 403);
    assert.equal(
      (await visit(path + "?token=private", "www.mailtobills.com")).headers
        .location,
      "https://mailtobills.com" + path,
    );
    assert.equal((await visit(path + ".html")).status, 404);
  }
  assert.equal(home.headers["set-cookie"], undefined);
  assert.equal(home.headers["x-robots-tag"], undefined);
  for (const path of [
    "/privacidade",
    "/exemplo",
    "/exemplo/tour.js",
    "/assets/postmark.svg",
    "/app.css",
    "/exemplo/2026-01.zip",
  ])
    assert.equal((await visit(path)).status, 200);
  for (const path of [
    "/app.js",
    "/pdf/" + "a".repeat(64),
    "/auth/start",
    "/assets/../server.ts",
    "/exemplo/../index.html",
    "/assets/missing.svg",
  ])
    assert.equal((await visit(path)).status, 404);
  for (const host of [
    "www.mailtobills.com",
    "mailtobills.com",
    "arquivo.mailtobills.com",
  ])
    assert.equal((await visit("/auth/start", host, "POST")).status, 403);
  assert.equal(codes.size, 0);
  assert.equal((await visit("/", "mailtobills.com.evil.example")).status, 403);
  assert.equal(
    (await visit("/", "www.mailtobills.com")).headers.location,
    "https://mailtobills.com/",
  );
  assert.equal(
    (await visit("//evil.example/?secret=x", "arquivo.mailtobills.com")).headers
      .location,
    "https://app.mailtobills.com/",
  );
  assert.equal(
    (await visit("/privacidade", "arquivo.mailtobills.com")).headers.location,
    "https://mailtobills.com/privacidade",
  );
  assert.equal(
    (await visit("/", "mailtobills.com", "GET", "http")).headers.location,
    "https://mailtobills.com/",
  );
  assert.equal((await visit("/", "mailtobills.com", "GET", "")).status, 403);
  for (const path of ["/privacy", "/en/privacy", "/pt-PT/privacy/"])
    assert.equal(
      (await visit(path)).headers.location,
      "https://mailtobills.com/privacidade",
    );
  assert.equal(
    (await visit("/pt-PT")).headers.location,
    "https://mailtobills.com/",
  );
  assert.equal(
    (await visit("/signin?next=//evil.example", "app.mailtobills.com")).headers
      .location,
    "https://app.mailtobills.com/",
  );
  const login = await visit("/", "app.mailtobills.com");
  assert.match(login.body, /Entrar no Arquivo/);
  assert.match(login.headers["x-robots-tag"] as string, /noindex/);
});
