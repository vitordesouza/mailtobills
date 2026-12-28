import { isPublicPage, policies } from "./public-pages.ts";
import { readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { Problem } from "./store.ts";

const landing = "https://mailtobills.com";
export const appOrigin = "https://app.mailtobills.com";

// Only the hosted MailToBills installation has companion domains. Local and
// self-hosted installations keep the single-origin policy.
export function companionSite(req: IncomingMessage, res: ServerResponse) {
  const host = req.headers.host;
  if (
    ![
      "mailtobills.com",
      "www.mailtobills.com",
      "arquivo.mailtobills.com",
    ].includes(host ?? "")
  )
    throw new Problem("O domínio não corresponde ao Arquivo.", 403);
  const proto = req.headers["x-forwarded-proto"];
  if (
    (req.method !== "GET" && req.method !== "HEAD") ||
    (proto !== "https" && proto !== "http")
  )
    throw new Problem("Pedido não autorizado.", 403);

  // Never reflect a supplied host, absolute URL, query string or login token.
  const path = req.url?.split("?")[0] ?? "";
  const legacyPrivacy = /^\/(?:(?:en|pt-PT)\/)?privacy\/?$/.test(path);
  const legacyHome = /^\/(?:en|pt-PT)\/?$/.test(path);
  const page = legacyPrivacy ? "/privacidade" : isPublicPage(path) ? path : "/";
  if (
    host === "arquivo.mailtobills.com" ||
    host === "www.mailtobills.com" ||
    legacyHome ||
    legacyPrivacy ||
    proto === "http"
  ) {
    const target =
      host === "arquivo.mailtobills.com" && page === "/" ? appOrigin : landing;
    res.writeHead(308, { Location: target + page });
    res.end();
    return;
  }
  res.setHeader("Strict-Transport-Security", "max-age=31536000");
  return path === "/" ? "/exemplo" : path;
}

const sample =
  /^\/exemplo\/(tour\.js|(?:fatura|recibo|folheto)\.jpg|2026-01\.zip|(?:2026-01-00[12]|folheto)\.pdf)$/;
const asset = /^\/(assets|fonts)\/[a-z0-9-]+\.(woff2|svg|png)$/;
const types: Record<string, string> = {
  woff2: "font/woff2",
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  pdf: "application/pdf",
  zip: "application/zip",
  js: "text/javascript",
};

// All public files are build outputs or checked-in resources. This handler
// deliberately has no access to sessions, mailboxes or archive storage.
export function publicFiles(openSignup: boolean) {
  const css = readFileSync("dist/app.css");
  const example = openSignup
    ? "dist/example/launch.html"
    : "dist/example/index.html";
  return function serve(
    path: string,
    send: (type: string, data: Buffer | string) => void,
    onLanding = false,
  ) {
    if (path === "/exemplo" || policies.has(path)) {
      const html = readFileSync(
        path === "/exemplo" ? example : "dist" + path + ".html",
        "utf8",
      );
      send(
        "text/html; charset=utf-8",
        onLanding
          ? html
              .replaceAll('href="/"', 'href="' + appOrigin + '/"')
              .replace(/href="\/exemplo(?=["#])/g, 'href="/')
          : html,
      );
    } else if (path === "/app.css") {
      send("text/css", css);
    } else {
      const file = sample.exec(path)?.[1];
      const resource = file
        ? "dist/example/" + file
        : asset.test(path)
          ? "design/resources" + path
          : null;
      if (!resource) return false;
      try {
        send(
          types[path.slice(path.lastIndexOf(".") + 1)],
          readFileSync(resource),
        );
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
        throw error;
      }
    }
    return true;
  };
}
