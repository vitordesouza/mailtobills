import { existsSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseEnv } from "node:util";
import { setTimeout as wait } from "node:timers/promises";
import { address } from "./accounts.ts";

export function mailConfig() {
  const path = join(homedir(), ".config/mailtobills-rebuild/correio.env");
  if (existsSync(path) && statSync(path).mode & 0o077)
    throw Error(
      "Restringe as permissões de correio.env ao teu utilizador (600).",
    );
  const env = {
    ...(existsSync(path) ? parseEnv(readFileSync(path, "utf8")) : {}),
    ...process.env,
  };
  const key = env.RESEND_API_KEY?.trim(),
    domain = env.MTB_INBOUND_DOMAIN?.trim().toLowerCase();
  if (
    !key ||
    !domain ||
    !env.MTB_OWNER ||
    !/^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/.test(domain)
  )
    throw Error(
      "Configura RESEND_API_KEY, MTB_OWNER e MTB_INBOUND_DOMAIN em correio.env.",
    );
  const previousDomain = env.MTB_PREVIOUS_DOMAIN?.trim().toLowerCase();
  if (previousDomain && !/^[a-z0-9-]+\.resend\.app$/.test(previousDomain))
    throw Error("Domínio anterior de receção inválido.");
  const guests = env.MTB_GUESTS?.split(",").filter(Boolean).map(address) ?? [];
  const from = address(env.MTB_FROM ?? "onboarding@resend.dev");
  const openSignup = env.MTB_OPEN_SIGNUP === "1";
  if ((guests.length || openSignup) && from.endsWith("@resend.dev"))
    throw Error(
      "Para convidar outras contas, configura um remetente verificado.",
    );
  return {
    owner: address(env.MTB_OWNER),
    ownerSender: env.MTB_OWNER_SENDER,
    guests,
    openSignup,
    readers: env.MTB_GEMINI_GUESTS?.split(",").filter(Boolean).map(address),
    paidGemini: env.MTB_GEMINI_PAID === "1",
    domain,
    previousDomain,
    key,
    from,
  };
}

type Part = {
  id: string;
  filename: string | null;
  content_type: string;
  size: number;
};
type Email = {
  id: string;
  from: string;
  to: string[];
  created_at: string;
  attachments: Part[];
  authentication?: { dmarc: string; dkim: string } | null;
};
function checkedId(id: string) {
  if (typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id))
    throw Error("ID de correio inválido.");
  return id;
}
export function resend(key: string, from: string, http: typeof fetch = fetch) {
  // Space requests across the scheduled poll, manual refreshes and sign-ins.
  let next = 0;
  async function api<T>(path: string, body?: object): Promise<T> {
    const start = Math.max(Date.now(), next);
    next = start + 550;
    if (start > Date.now()) await wait(start - Date.now());
    const res = await http("https://api.resend.com/emails" + path, {
      method: body ? "POST" : "GET",
      headers: {
        Authorization: "Bearer " + key,
        "Content-Type": "application/json",
      },
      body: body && JSON.stringify(body),
      redirect: "error",
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) throw Error("Erro de correio " + res.status);
    return (await res.json()) as T;
  }
  async function sendCode(to: string, code: string) {
    const result = await api<{ id: string }>("", {
      from: "MailToBills <" + from + ">",
      to: [to],
      subject: "Código de acesso ao Arquivo",
      text:
        "Usa o código " +
        code +
        " para entrar no MailToBills. É válido durante 10 minutos e só pode ser usado uma vez. Se não pediste este código, ignora esta mensagem.",
    });
    if (!result.id) throw Error("O envio do código não foi confirmado.");
  }
  async function* list(to: string, since?: string) {
    const params = new URLSearchParams({ to, limit: "100" });
    if (since) params.set("start_date", since);
    const cursors = new Set<string>();
    for (;;) {
      const page = await api<{ data: Email[]; has_more: boolean }>(
        "/receiving?" + params,
      );
      if (!Array.isArray(page.data) || typeof page.has_more !== "boolean")
        throw Error("Resposta de correio incompleta.");
      for (const mail of page.data) {
        checkedId(mail.id);
        yield mail;
      }
      if (!page.has_more) break;
      const after = checkedId(page.data.at(-1)?.id ?? "");
      if (cursors.has(after)) throw Error("Página de correio repetida.");
      params.set("after", after);
      cursors.add(after);
    }
  }
  async function message(id: string) {
    const email = await api<Email>(
      "/receiving/" + checkedId(id) + "?html_format=cid",
    );
    if (email.id !== id || !Array.isArray(email.attachments))
      throw Error("Mensagem incompleta.");
    return email;
  }
  async function attachment(id: string, part: Part): Promise<Buffer> {
    const item = await api<{ download_url: string; id: string }>(
      "/receiving/" + checkedId(id) + "/attachments/" + checkedId(part.id),
    );
    const url = new URL(item.download_url);
    if (
      item.id !== part.id ||
      url.protocol !== "https:" ||
      url.port ||
      url.username ||
      url.password ||
      !/(^|\.)resend\.(app|com)$/.test(url.hostname)
    )
      throw Error("Origem de anexo inválida.");
    // The CDN receives its signed URL only, never the API credential.
    const response = await http(url, {
      redirect: "error",
      signal: AbortSignal.timeout(30000),
    });
    if (!response.ok || !response.body) throw Error("Anexo indisponível.");
    const chunks: Buffer[] = [];
    let bytes = 0;
    const reader = response.body.getReader();
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.length;
      if (bytes > part.size || bytes > 15 * 1024 * 1024) {
        await reader.cancel();
        throw Error("Tamanho de anexo inesperado.");
      }
      chunks.push(Buffer.from(value));
    }
    if (bytes !== part.size) throw Error("Anexo incompleto.");
    return Buffer.concat(chunks);
  }
  return { sendCode, list, message, attachment };
}
export type Mailbox = ReturnType<typeof resend>;
