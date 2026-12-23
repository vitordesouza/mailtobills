import { test, type TestContext } from "node:test";
import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  rmSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  existsSync,
  utimesSync,
  chmodSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { PDFDocument } from "@napi-rs/canvas";
import { accounts } from "../src/accounts.ts";
import { openArchive } from "../src/store.ts";
import { inbox } from "../src/inbox.ts";
import { inspectArchive, snapshot } from "../scripts/snapshot.ts";

async function archive(t: TestContext) {
  const temp = mkdtempSync(join(tmpdir(), "mtb-backup-"));
  const root = join(temp, "live");
  const home = openArchive(root);
  let code = "";
  const access = {
    owner: "owner@example.test",
    guests: ["one@example.test", "two@example.test"],
    domain: "example.test",
    sendCode: async (_: string, value: string) => {
      code = value;
    },
  };
  const auth = accounts(home, access);
  t.after(() => {
    auth.close();
    home.db.close();
    rmSync(temp, { recursive: true, force: true });
  });
  const tokens: string[] = [];
  for (const account of auth.members.values()) {
    inbox(account, {
      sendCode: access.sendCode,
      async *list() {},
      async message() {
        throw Error();
      },
      async attachment() {
        throw Error();
      },
    });
    const { email, store } = account;
    tokens.push(auth.verify(email, (await auth.begin(email)).id, code));
    const doc = new PDFDocument();
    doc.beginPage(200, 200).fillText(email, 20, 20);
    doc.endPage();
    const hash = store.addFile(doc.close(), 1, null);
    store.addMessage(
      "mail",
      "2026-01-03",
      "Por email",
      [{ hash, name: "exemplo.pdf" }],
      hash,
    );
    store.confirm(hash, 0, [
      {
        category: "receipt",
        supplier: email,
        total: "8.00",
        currency: "EUR",
        supplierTaxId: null,
        number: null,
        type: null,
        issued: null,
      },
    ]);
  }
  function verify(target: string) {
    assert.deepEqual(inspectArchive(target), {
      ...inspectArchive(root),
      sessions: 0,
    });
    const restored = openArchive(target);
    const members = accounts(restored, access);
    try {
      for (const token of tokens) {
        assert.ok(auth.session(token));
        assert.equal(members.session(token), undefined);
      }
      for (const [email, { store }] of auth.members) {
        const copy = members.members.get(email)!.store;
        const expected = store.collection("2026-01");
        assert.deepEqual(copy.collection("2026-01"), expected);
        const hash = expected.docs[0].main;
        assert.deepEqual(copy.original(hash), store.original(hash));
      }
    } finally {
      members.close();
      restored.db.close();
    }
  }
  return { temp, root, auth, verify };
}

test("all registered accounts survive a snapshot, missing or tampered originals fail closed", async (t) => {
  const { temp, root, auth } = await archive(t);
  const target = join(temp, "saved");
  const member = auth.members.get("two@example.test")!;
  auth.members.delete("two@example.test");
  const saved = await snapshot(root, target);
  assert.equal(saved.accounts, 3);
  assert.equal(saved.documents, 3);
  auth.members.set(member.email, member);
  assert.deepEqual(inspectArchive(target), {
    ...inspectArchive(root),
    sessions: 0,
  });
  const first = auth.members.get("one@example.test")!.store;
  const pdf = join(
    first.root,
    "pdf",
    first.collection("2026-01").docs[0].main + ".pdf",
  );
  writeFileSync(pdf, "broken");
  const broken = join(temp, "broken");
  await assert.rejects(snapshot(root, broken), /Content mismatch/);
  assert.ok(!existsSync(broken));
  rmSync(pdf);
  await assert.rejects(snapshot(root, broken), /ENOENT/);
  assert.ok(!existsSync(broken));
});

test(
  "restic round trip via an isolated SFTP process, including failure and freshness checks",
  { skip: process.env.MTB_TEST_RESTIC !== "1" },
  async (t) => {
    const { temp, root, verify } = await archive(t);
    const bridge = [
      "/usr/libexec/sftp-server",
      "/usr/lib/openssh/sftp-server",
    ].find(existsSync);
    assert.ok(bridge);
    const restic = execFileSync("which", ["restic"], {
      encoding: "utf8",
    }).trim();
    const state = join(temp, "state");
    mkdirSync(state, { mode: 0o700 });
    const runtime = join(temp, "runtime");
    mkdirSync(runtime, { mode: 0o700 });
    const password = join(temp, "key");
    writeFileSync(password, "synthetic password for a temporary repository", {
      mode: 0o600,
    });
    writeFileSync(
      join(temp, "restic"),
      `#!/bin/sh\nexec "${restic}" -o sftp.command=${bridge} "$@"\n`,
      { mode: 0o700 },
    );
    const env = {
      HOME: temp,
      PATH: temp + ":" + process.env.PATH,
      RUNTIME_DIRECTORY: runtime,
      RESTIC_PASSWORD_FILE: password,
      RESTIC_REPOSITORY: "sftp:test:" + join(temp, "repo"),
      MTB_HOME: root,
      MTB_BACKUP_STATE: state,
    };
    const run = (...args: string[]) =>
      execFileSync(process.execPath, ["scripts/backup.ts", ...args], {
        env,
        stdio: "pipe",
      });
    const repo = (...args: string[]) =>
      execFileSync("restic", args, { env, stdio: "pipe" });
    repo("init");
    const dummy = join(temp, "old");
    writeFileSync(dummy, "synthetic");
    for (let day = 1; day <= 14; day++)
      repo(
        "backup",
        "--host",
        "mailtobills",
        "--tag",
        "arquivo",
        "--time",
        "2025-01-" + String(day).padStart(2, "0") + " 10:00:00",
        dummy,
      );
    assert.throws(() => run("status"));
    run("backup");
    run("status");
    const retained = JSON.parse(repo("snapshots", "--json").toString());
    assert.equal(retained.length, 14);
    assert.ok(
      retained.every(
        (row: { time: string }) => !row.time.startsWith("2025-01-01"),
      ),
    );
    const id = readFileSync(join(state, "last-success"), "utf8").trim();
    const target = join(temp, "recovered");
    run("restore", id, target);
    verify(join(target, "data"));
    assert.throws(() => run("restore", id, target));
    chmodSync(password, 0o644);
    assert.throws(() => run("backup"));
    assert.throws(() => run("status"));
    chmodSync(password, 0o600);
    rmSync(join(state, "unverified"));
    utimesSync(join(state, "last-success"), 1, 1);
    assert.throws(() => run("status"));
    writeFileSync(password, "wrong");
    assert.throws(() => run("backup"));
    assert.throws(() => run("status"));
    assert.throws(() => run("restore", id, join(temp, "invalid")));
  },
);
