import { policies } from "../public-pages.ts";

const brand = `<a class="brand" href="/exemplo"><img src="/assets/postmark.svg" width="24" height="24" alt="">MailToBills</a>`;

export function header(home = "") {
  return `<header><nav class="wrap navigation" aria-label="Principal">
    ${brand}
    <div><a href="${home}#exemplo">Como funciona</a><a href="${home}#precos">Preços</a><a href="${home}#perguntas">Perguntas frequentes</a></div>
    <a class="btn dark" href="/">Entrar no Arquivo</a>
  </nav></header>`;
}

export function footer(page = "") {
  const links = Array.from(
    policies,
    ([path, { title }]) =>
      `<a href="${path}"${path === page ? ' aria-current="page"' : ""}>${title}</a>`,
  );
  return `<footer>${brand}<nav aria-label="Informação e apoio">
    <a href="${page ? "/exemplo" : ""}#precos">Preços</a>
    ${links.join("\n    ")}
    <a href="/privacidade#contactos">Contactos</a>
  </nav></footer>`;
}

export function policyPage(path: string, title: string, content: string) {
  return `<!doctype html>
<html lang="pt-PT">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${title} · MailToBills</title>
  <link rel="icon" href="/assets/postmark.svg">
  <link rel="stylesheet" href="/app.css">
</head>
<body class="public">
${header("/exemplo")}
<main class="privacy">
  <div class="phase">MailToBills &nbsp;/&nbsp; <time datetime="2026-12-27">27 de dezembro de 2026</time></div>
  <h1>${title}</h1>
  ${content}
  <p class="return-link"><a href="/exemplo#precos">Voltar aos preços</a></p>
</main>
${footer(path)}
</body></html>`;
}
