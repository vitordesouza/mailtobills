import { createServer, type IncomingMessage } from "node:http";
import { readFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import {
  openArchive,
  Problem,
  lisbonDate,
  hashOf,
  type Archive,
} from "./store.ts";
import { billing, type PaddleSandbox } from "./billing.ts";
import { premium } from "./premium.ts";
import { readings, geminiReader, type Reader } from "./readings.ts";
import { preview, upload } from "./pdf.ts";
import { exportMonth } from "./export.ts";
import { accounts, sessionSeconds, type Access } from "./accounts.ts";
import { inbox } from "./inbox.ts";
import { mailConfig, resend, type Mailbox } from "./resend.ts";

async function body(req: IncomingMessage, max: number) {
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > max)
      throw new Problem(
        "O ficheiro ou os dados excedem o limite permitido.",
        413,
      );
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
function integer(n: unknown) {
  if (typeof n !== "number" || !Number.isSafeInteger(n) || n < 0)
    throw new Problem("Identificador inválido.");
  return n;
}
export function application(
  home: Archive,
  config: Omit<Access, "sendCode">,
  provider: Mailbox,
  publicOrigin?: string,
  reader: Reader | null = null,
  sandbox?: PaddleSandbox,
) {
  const siteURL = publicOrigin ? new URL(publicOrigin) : null;
  if (
    siteURL &&
    (siteURL.protocol !== "https:" || siteURL.origin !== publicOrigin)
  )
    throw Error("Indica apenas a origem HTTPS pública, sem caminhos.");

  if (sandbox && (siteURL || process.env.NODE_ENV === "production"))
    throw Error("Faturação de teste restrita ao ambiente local.");
  const auth = accounts(home, { ...config, sendCode: provider.sendCode });
  const payments = sandbox ? billing(home, sandbox) : undefined;
  const plans = premium(home, auth.members, payments);
  const reading = readings(
    home,
    config,
    reader,
    undefined,
    (account) => plans.source(account) !== "free",
  );
  const boxes = new Map(
    Array.from(auth.members.values(), (account) => [
      account,
      inbox(account, provider),
    ]),
  );
  function mailbox(user: NonNullable<ReturnType<typeof auth.session>>) {
    let box = boxes.get(user);
    if (!box) {
      box = inbox(user, provider);
      boxes.set(user, box);
    }
    return box;
  }
  const refresh = () => {
    for (const box of boxes.values()) void box.sync();
  };
  const css = readFileSync("dist/app.css");
  const script = readFileSync("dist/app.js");
  const login = readFileSync("dist/login.js");
  const options = { requestTimeout: 60000, headersTimeout: 10000 };
  const server = createServer(options, async (req, res) => {
    const send = (type: string, data: Buffer | string, status = 200) => {
      res.writeHead(status, { "Content-Type": type });
      res.end(data);
    };
    const json = (data: unknown, status = 200) =>
      send("application/json", JSON.stringify(data), status);
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'",
    );
    try {
      const host = siteURL?.host ?? "127.0.0.1:" + req.socket.localPort;
      const origin = siteURL?.origin ?? "http://" + host;
      if (siteURL) {
        res.setHeader("X-Robots-Tag", "noindex, nofollow, noarchive");
        if (req.headers.host !== host)
          throw new Problem("O domínio não corresponde ao Arquivo.", 403);
        // Only the private tunnel can reach this listener. Never derive the origin from proxy headers.
        const proto = req.headers["x-forwarded-proto"];
        if (
          proto === "http" &&
          (req.method === "GET" || req.method === "HEAD")
        ) {
          const page = ["/exemplo", "/privacidade"].includes(req.url ?? "")
            ? req.url
            : "/";
          res.writeHead(308, { Location: origin + page });
          res.end();
          return;
        }
        if (proto !== "https") throw new Problem("Usa uma ligação HTTPS.", 403);
        res.setHeader("Strict-Transport-Security", "max-age=31536000");
      }
      const site = req.headers["sec-fetch-site"];
      if (
        req.headers.host !== host ||
        (site &&
          site !== "same-origin" &&
          site !== "none" &&
          !["/", "/exemplo", "/privacidade"].includes(req.url ?? "")) ||
        (req.headers.origin && req.headers.origin !== origin)
      )
        throw new Problem("Origem não autorizada.", 403);
      const url = new URL(req.url!, origin);
      if (url.origin !== origin)
        throw new Problem("Pedido externo recusado.", 403);
      const path = url.pathname;
      if (
        req.method === "HEAD" &&
        ["/", "/exemplo", "/privacidade"].includes(path)
      )
        return send("text/html; charset=utf-8", "");
      if (req.method === "GET") {
        if (path === "/privacidade")
          return send(
            "text/html; charset=utf-8",
            readFileSync("src/web/privacy.html"),
          );
        if (path === "/exemplo")
          return send(
            "text/html; charset=utf-8",
            readFileSync(
              config.openSignup
                ? "dist/example/launch.html"
                : "dist/example/index.html",
            ),
          );
        const sample =
          /^\/exemplo\/(tour\.js|(?:fatura|recibo|folheto)\.jpg|2026-01\.zip|(?:2026-01-00[12]|folheto)\.pdf)$/.exec(
            path,
          );
        if (sample) {
          const file = sample[1];
          const type = file.endsWith(".zip")
            ? "application/zip"
            : file.endsWith(".pdf")
              ? "application/pdf"
              : file.endsWith(".jpg")
                ? "image/jpeg"
                : "text/javascript";
          return send(type, readFileSync("dist/example/" + file));
        }
      }
      const cookie = siteURL
        ? "__Host-arquivo="
        : "mtb_" + req.socket.localPort + "=";
      const token =
        req.headers.cookie
          ?.split(/;\s*/)
          .find((c) => c.startsWith(cookie))
          ?.slice(cookie.length) ?? "";
      const account = auth.session(token);
      const tag = hashOf("page:" + token);
      const setSession = (value: string) =>
        res.setHeader(
          "Set-Cookie",
          cookie +
            value +
            (siteURL ? "; Secure" : "") +
            "; HttpOnly; SameSite=Strict; Path=/; Max-Age=" +
            (value ? sessionSeconds : 0),
        );
      const requireAccess = () => {
        if (
          !account ||
          (req.method === "POST" && req.headers["x-session"] !== tag)
        )
          throw new Problem("A sessão terminou. Volta a entrar.", 401);
        return account;
      };
      if (req.method === "GET") {
        if (path === "/")
          return send(
            "text/html; charset=utf-8",
            account
              ? readFileSync("src/web/index.html", "utf8").replace(
                  "SESSION_TAG",
                  tag,
                )
              : readFileSync("src/web/login.html", "utf8").replace(
                  "SIGNUP_MODE",
                  config.openSignup ? "open" : "private",
                ),
          );
        if (path === "/app.css") return send("text/css", css);
        if (path === "/login.js") return send("text/javascript", login);
        if (path === "/app.js") return send("text/javascript", script);
        const asset = /^\/(assets|fonts)\/[a-z0-9-]+\.(woff2|svg|png)$/.exec(
          path,
        );
        if (asset)
          return send(
            asset[2] === "woff2"
              ? "font/woff2"
              : asset[2] === "svg"
                ? "image/svg+xml"
                : "image/png",
            readFileSync("design/resources" + path),
          );
        const doc = /^\/pdf\/([a-f0-9]{64})(?:\/(\d+))?$/.exec(path);
        if (doc) {
          const { store } = requireAccess();
          store.file(doc[1]);
          if (doc[2])
            return send(
              "image/jpeg",
              await preview(store, doc[1], Number(doc[2])),
            );
          const bytes = store.original(doc[1]);
          res.setHeader(
            "Content-Disposition",
            url.searchParams.has("download") ? "attachment" : "inline",
          );
          return send("application/pdf", bytes);
        }
      }
      if (req.method !== "POST") throw new Problem("Página inexistente.", 404);
      if (path === "/paddle/webhook" && payments) {
        payments.webhook(
          await body(req, 512 * 1024),
          String(req.headers["paddle-signature"] ?? ""),
        );
        return json({ ok: true });
      }
      if (req.headers.origin !== origin || req.headers["x-arquivo"] !== "1")
        throw new Problem("Pedido externo recusado.", 403);
      if (path === "/auth/start" || path === "/auth/verify") {
        const raw = await body(req, 2048);
        let fields;
        try {
          fields = JSON.parse(raw.toString());
        } catch {
          throw new Problem("Pedido inválido.");
        }
        if (path === "/auth/start") {
          const start = Date.now();
          const challenge = await auth.begin(fields?.email);
          if (siteURL) await wait(Math.max(0, 1200 - (Date.now() - start)));
          return json(challenge);
        }
        const value = auth.verify(fields?.email, fields?.id, fields?.code);
        auth.logout(token);
        setSession(value);
        void mailbox(auth.session(value)!).sync();
        return json({ ok: true });
      }
      const user = requireAccess(),
        { store } = user;
      if (path === "/logout") {
        auth.logout(token);
        setSession("");
        return json({ ok: true });
      }
      const box = mailbox(user);
      if (path === "/inbox" || path === "/sync") {
        if (path === "/sync") await box.sync();
        return json(box.status());
      }
      if (path === "/import") {
        if (req.headers["content-type"] !== "application/pdf")
          throw new Problem("Escolhe um PDF.");
        const pdf = await body(req, 15 * 1024 * 1024);
        return json(
          await upload(
            store,
            pdf,
            decodeURIComponent(
              String(req.headers["x-name"] || "documento.pdf"),
            ),
            String(req.headers["x-received"]),
          ),
        );
      }
      const raw = await body(req, 512 * 1024);
      let fields;
      try {
        fields = JSON.parse(raw.toString());
      } catch {
        throw new Problem("Pedido inválido.");
      }
      if (!fields || typeof fields !== "object")
        throw new Problem("Pedido inválido.");
      if (path === "/premium/payment") {
        const plan = plans.source(user);
        if (!payments || plan === "owner" || plan === "gift")
          throw new Problem("Pagamento indisponível.", 403);
        if (
          fields.action === "checkout" &&
          (!reader || !config.paidGemini || reading.allowed(user))
        )
          throw new Problem("A compra de leituras está indisponível.", 409);
        return json(await payments.action(user, fields.action));
      }
      if (path === "/premium/gift")
        return json(plans.change(user, fields.email, fields.action));
      if (path === "/collection") {
        const { month, scope, term } = fields;
        if (
          !["month", "review", "search"].includes(scope) ||
          typeof term !== "string" ||
          term.length > 500
        )
          throw new Problem("Pesquisa inválida.");
        const plan = plans.source(user);
        const configured = reading.allowed(user);
        const showBilling =
          fields.settings === true &&
          payments &&
          plan !== "owner" &&
          plan !== "gift" &&
          (payments.hasOrder(user.email) ||
            (reader && config.paidGemini && !configured));
        return json({
          ...store.collection(
            month || lisbonDate(new Date()).slice(0, 7),
            scope,
            term,
          ),
          plan,
          billing: showBilling ? payments?.info(user.email) : undefined,
          gifts:
            user.store === home && fields.settings === true
              ? plans.gifts(user)
              : undefined,
          configured,
          readsLeft: reading.remaining(user),
          inbox: box.status(),
        });
      }
      if (path === "/export") {
        const zip = exportMonth(
          store,
          fields.month,
          fields.stamp,
          fields.extra,
        );
        res.setHeader(
          "Content-Disposition",
          'attachment; filename="' + fields.month + '.zip"',
        );
        return send("application/zip", zip);
      }
      const { hash } = fields;
      if (typeof hash !== "string" || !/^[a-f0-9]{64}$/.test(hash))
        throw new Problem("PDF inválido.");
      if (path === "/main" && typeof fields.previous === "string") {
        store.setMain(integer(fields.id), fields.previous, hash);
      } else if (path === "/confirm") {
        store.confirm(hash, integer(fields.version), fields.records);
      } else if (path === "/read" && fields.authorize === true) {
        try {
          await reading.read(user, hash, integer(fields.version));
        } finally {
          res.setHeader("X-Reads-Left", String(reading.remaining(user)));
        }
      } else throw new Problem("Ação inválida.");
      return json({ ok: true });
    } catch (error) {
      if (error instanceof Problem)
        return json({ error: error.message }, error.status);
      json(
        {
          error: "Não foi possível concluir o pedido. Tenta novamente.",
        },
        500,
      );
    }
  });
  let timer: NodeJS.Timeout, billingTimer: NodeJS.Timeout | undefined;
  server.on("listening", () => {
    refresh();
    timer = setInterval(refresh, 120000);
    timer.unref();
    if (payments)
      billingTimer = setInterval(() => void payments.refresh(), 5000).unref();
  });
  server.on("close", () => {
    clearInterval(timer);
    clearInterval(billingTimer);
    auth.close();
  });
  return server;
}

if (import.meta.main) {
  const port = Number(process.env.PORT ?? 4317);
  const publicOrigin = process.env.MTB_PUBLIC_ORIGIN;
  if (
    process.env.NODE_ENV === "production" &&
    (!publicOrigin || !process.env.MTB_HOME)
  )
    throw Error("Configura a origem pública e o volume de dados.");
  const config = mailConfig();
  const store = openArchive();
  application(
    store,
    config,
    resend(config.key, config.from),
    publicOrigin,
    geminiReader(),
  ).listen(port, publicOrigin ? "0.0.0.0" : "127.0.0.1", () =>
    console.log("Arquivo em " + (publicOrigin ?? "http://127.0.0.1:" + port)),
  );
}
