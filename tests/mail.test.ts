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
