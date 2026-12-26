import type { Inbox } from "../inbox.ts";
type MailStatus = ReturnType<Inbox["status"]>;
import type { Attachment, Collection, Document as Entry } from "../store.ts";
import type { Suggestion } from "../gemini.ts";

const $ = <T extends HTMLElement = HTMLElement>(
  s: string,
  root: ParentNode = document,
) => root.querySelector<T>(s)!;
const sessionTag = $<HTMLMetaElement>('meta[name="arquivo"]').content;
const main = $("main"),
  rail = $("#rail"),
  dialog = $<HTMLDialogElement>("dialog"),
  search = $<HTMLInputElement>("#search input");
const icon = (name: string) =>
  `<img src="/assets/icon-${name}.svg" alt="" width="17" height="17">`;
const entities: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};
const esc = (text: string | null | undefined) =>
  text?.replace(/[&<>"']/g, (c) => entities[c]) ?? "";
const pad = (n: number, digits = 2) => String(n).padStart(digits, "0");
const months =
  "Janeiro Fevereiro Março Abril Maio Junho Julho Agosto Setembro Outubro Novembro Dezembro".split(
    " ",
  );
const monthTitle = (s: string) =>
  months[Number(s.slice(5)) - 1] + " " + s.slice(0, 4);
const date = (s: string) =>
  s.slice(8) +
  " " +
  months[Number(s.slice(5, 7)) - 1]?.slice(0, 3) +
  " " +
  s.slice(0, 4);
const count = (n: number, one: string, many = one + "s") =>
  n + " " + (n === 1 ? one : many);
const categories = {
  invoice: "Fatura",
  invoice_receipt: "Fatura-recibo",
  credit_note: "Nota de crédito",
  receipt: "Recibo",
};
const labels = {
  category: "Categoria",
  type: "Tipo",
  supplier: "Fornecedor",
  supplierTaxId: "NIF",
  number: "Número",
  issued: "Emissão",
  total: "Total",
  currency: "Moeda",
};
const records = (f: Attachment) => f.confirmed ?? f.reading?.records ?? [];
const needsCheck = (f: Attachment) => !f.confirmed && f.reading?.review;
const fileFor = (d: Entry, hash = d.focus || d.main) =>
  d.files.find((f) => f.hash === hash)!;
const supplier = (f: Attachment) =>
  records(f)[0]?.supplier ||
  (records(f).length ? "Sem fornecedor" : "Só original");
const value = (s: Suggestion) =>
  s.total
    ? s.total.replace(".", ",") +
      " " +
      (s.currency === "EUR" ? "€" : (s.currency ?? ""))
    : "—";

type Mode = "month" | "review" | "search";
type Route = {
  settings?: boolean;
  amounts?: boolean;
  month: string;
  mode: Mode;
  term: string;
  id?: number;
  hash?: string;
  focus?: string;
};
let route: Route = { month: "", mode: "month", term: "" };
let data: Collection & {
    plan: "owner" | "free" | "gift" | "paid";
    billing?: {
      cents: number;
      status: "free" | "pending" | "paid" | "expired" | "inactive";
      until: number | null;
      portal: string | null;
      renewing: boolean;
    };
    gifts?: string[];
    configured: boolean;
    readsLeft: number;
    inbox: MailStatus;
  },
  current: Entry,
  file: Attachment;
let dirty = false,
  busy = false,
  sequence = 0,
  noticeTimer = 0,
  amountCount = 0;
function notify(s: string) {
  const n = $("#notice");
  n.textContent = s;
  n.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = window.setTimeout(() => (n.hidden = true), 4700);
}
async function request(
  path: string,
  payload: unknown,
  headers: Record<string, string> = {},
) {
  const isFile = payload instanceof File;
  const response = await fetch("/" + path, {
    method: "POST",
    headers: {
      "X-Arquivo": "1",
      "X-Session": sessionTag,
      "Content-Type": isFile ? "application/pdf" : "application/json",
      ...headers,
    },
    body: isFile ? payload : JSON.stringify(payload),
  });
  if (response.status === 401) leaveSession();
  if (path === "read" && response.headers.has("X-Reads-Left")) {
    data.readsLeft = Number(response.headers.get("X-Reads-Left"));
    const counter = document.getElementById("reads-left");
    if (counter) counter.textContent = count(data.readsLeft, "tentativa");
    if (!data.readsLeft) {
      const area = document.getElementById("read-action");
      if (area) area.innerHTML = readingAction();
    }
  }
  if (!response.ok) throw Error((await response.json()).error);
  if (path === "export") return response.blob();
  return response.json();
}
function error(e: unknown) {
  const message =
    e instanceof Error ? e.message : "Algo correu mal. Tenta novamente.";
  if (dialog.open) $("output", dialog).textContent = message;
  else notify(message);
}
const canLeave = () =>
  !dirty || window.confirm("Sair sem guardar as alterações?");
function collection(month: string): Route {
  return { month, mode: "month", term: "" };
}
const list = (): Route => ({
  month: route.month,
  mode: route.mode,
  term: route.term,
  amounts: route.amounts,
});
const target = (d: Entry, hash = d.focus || d.main): Route => ({
  ...list(),
  id: d.id,
  hash,
  focus: d.focus,
});

async function navigate(next: Route, replace = false, restore = false) {
  if (!canLeave()) return;
  const job = ++sequence;
  main.setAttribute("aria-busy", "true");
  try {
    const result = await request("collection", {
      scope: next.mode,
      settings: !!next.settings,
      month: next.month,
      term: next.term,
    });
    if (job !== sequence) return;
    data = result;
    dirty = false;
    const previous = route;
    route = { ...next, month: data.month };
    if (route.mode === "review") {
      const amounts = data.docs.filter((d) =>
        fileFor(d).reading?.checks.some(
          (c) => c.field === "total" || c.field === "currency",
        ),
      );
      amountCount = amounts.length;
      if (amountCount && route.amounts) data.docs = amounts;
      if (!amountCount) route.amounts = false;
    }
    search.value = route.term;
    const index = data.docs.findIndex(
      (d) => d.id === route.id && d.focus === route.focus,
    );
    if (index < 0 && !route.settings) route = list();
    history[replace ? "replaceState" : "pushState"](
      { ...route, session: sessionTag },
      "",
      route.settings ? "#conta" : "#" + route.month,
    );
    $("#review b").textContent = String(data.pending);
    $("#review").setAttribute("aria-pressed", String(route.mode === "review"));
    document.body.classList.toggle("settings", !!route.settings);
    $("#settings").setAttribute("aria-pressed", String(!!route.settings));
    rail.hidden = !!route.settings;
    if (data.inbox.busy) window.setTimeout(() => void checkMail(), 2000);
    if (route.settings) {
      document.body.classList.remove("detail");
      document.title = "Email e conta · MailToBills";
      main.innerHTML = settings();
      window.scrollTo(0, 0);
      $('[data-act="return"]').focus({ preventScroll: true });
      return;
    }
    rail.innerHTML = yearRail(data);
    document.body.classList.toggle("detail", index >= 0);
    main.innerHTML = index < 0 ? register() : viewer(index);
    const active = $<HTMLElement>(".folder[aria-current]");
    const strip = $(".folders");
    strip.scrollLeft =
      active.offsetLeft -
      strip.offsetLeft -
      (strip.clientWidth - active.offsetWidth) / 2;
    window.scrollTo(0, 0);
    if (index >= 0) {
      const selected = $(".siblings .selected");
      const siblings = $(".siblings");
      siblings.scrollTop = selected.offsetTop - siblings.offsetTop - 70;
      $("#back").focus({ preventScroll: true });
    } else if (restore || previous.id) {
      const last = data.docs.findIndex(
        (d) => d.id === previous.id && d.focus === previous.focus,
      );
      if (last >= 0) $(virtualRow(last)).focus();
    }
    document.title = (index >= 0 ? "Conferir PDF" : title()) + " · MailToBills";
  } catch (e) {
    if (!data)
      main.innerHTML =
        '<div class="wrap empty"><h1>Arquivo indisponível</h1><button class="btn" data-act="retry">Tentar novamente</button></div>';
    error(e);
  } finally {
    if (job === sequence) main.removeAttribute("aria-busy");
  }
}
const virtualRow = (i: number) => 'button[data-row="' + i + '"]';
const title = () =>
  route.mode === "month"
    ? monthTitle(route.month)
    : route.mode === "review"
      ? "A conferir"
      : "Resultados da pesquisa";

// @elyx design/blocks/year.elyx#year
export function yearRail(state: Collection) {
  const year = state.month.slice(0, 4);
  const items = months.map((label, i) => {
    const month = year + "-" + pad(i + 1),
      n = state.counts[month] || 0,
      selected = state.month === month;
    const height = Math.min(n, 12);
    return `<button class="folder" data-month="${month}" ${selected ? 'aria-current="date"' : ""} aria-label="${label} de ${year}, ${count(n, "documento")}" style="--sheets:${height}">
    <span class="tab"></span><span class="sheets"></span><span class="paper"></span>
    <strong>${label.slice(0, 3)}</strong><small>${pad(n)}</small>${selected ? icon("arrow-down") : ""}</button>`;
  });
  const total = Object.entries(state.counts).reduce(
    (n, [m, v]) => (m.startsWith(year) ? n + v : n),
    0,
  );
  const years = Object.keys(state.counts).map((m) => Number(m.slice(0, 4)));
  const now = Number(state.today.slice(0, 4));
  const from = Math.min(...years, now, Number(year)),
    to = Math.max(...years, now, Number(year));
  return `<div class="wrap">
    <div class="year"><button data-month="${Number(year) - 1}${state.month.slice(4)}" aria-label="Ano anterior" ${Number(year) <= from ? "disabled" : ""}>${icon("chevron-left")}</button>
    <select aria-label="Ano" id="year">${Array.from({ length: to - from + 1 }, (_, i) => `<option ${to - i === Number(year) ? "selected" : ""}>${to - i}</option>`).join("")}</select>
    <button data-month="${Number(year) + 1}${state.month.slice(4)}" aria-label="Ano seguinte" ${Number(year) >= to ? "disabled" : ""}>${icon("chevron-right")}</button>
    <small>${count(total, "documento")} &nbsp; / &nbsp; ${year}</small></div>
    <div class="folders">${items.join("")}</div></div>`;
}

function reason(f: Attachment) {
  const checks = f.reading?.checks ?? [];
  const issue =
    checks.find((c) => c.field === "total") ??
    checks.find((c) => c.field === "currency") ??
    checks[0];
  if (!issue) return "Conferir os registos do QR";
  if (issue.reason === "support") return "Possível anexo de apoio";
  if (issue.reason === "reference") return "Fatura mencionada num recibo";
  return (
    labels[issue.field] +
    {
      qr: " diferente no QR",
      printed: " diferente no PDF",
      missing: " em falta",
      invalid: " a confirmar",
    }[issue.reason]
  );
}
function row(d: Entry, i: number, side = false) {
  const f = fileFor(d),
    items = records(f),
    one = items.length === 1 ? items[0] : undefined;
  const extra = d.files.length > 1 ? count(d.files.length, "anexo") : "";
  const name =
    items.length > 1 ? count(items.length, "registo") : one?.number || f.name;
  const note =
    route.mode === "review"
      ? reason(f)
      : [
          one?.issued ? date(one.issued) : "",
          one?.number || items.length > 1 ? f.name : "",
          extra,
        ]
          .filter(Boolean)
          .join("  ·  ");
  const flag =
    route.mode === "month" ? d.files.some(needsCheck) : needsCheck(f);
  const status = flag
    ? '<em class="flag" aria-label="A conferir" title="A conferir">!</em>'
    : f.confirmed
      ? '<span class="checked" title="Confirmado" aria-label="Confirmado">' +
        icon("check") +
        "</span>"
      : "";
  const id = pad(data.docs.length - i, 3);
  const cost = items.length > 1 ? "Ver detalhe" : one ? value(one) : "—";
  return side
    ? `<button class="sibling ${d.id === current.id && d.focus === current.focus ? "selected" : ""}" data-row="${i}"><small>${id}</small><span><b>${esc(supplier(f))}</b><small>${esc(route.mode === "review" ? reason(f) : f.name)}</small></span>${icon("chevron-right")}</button>`
    : `<button class="line" data-row="${i}"><span class="num">${id}${status}</span>
   <span class="received">${date(d.received)}</span><span class="supplier"><b>${esc(supplier(f))}</b><small>${esc(d.origin)}</small></span>
   <span class="document">${icon("file-text")}<span><b>${esc(name)}</b>${note ? `<small>${esc(note)}</small>` : ""}</span></span>
   <span class="amount">${esc(cost)}</span>${icon("chevron-right")}</button>`;
}
function exportFiles() {
  const files = data.docs.map((d) => fileFor(d, d.main));
  return [...new Map(files.map((f) => [f.hash, f])).values()];
}

// @elyx design/screens/extraction.elyx#desktop
export function register() {
  const docs = data.docs,
    monthly = route.mode === "month",
    n = docs.length;
  const totals = docs.reduce((sum, d) => sum + d.files.length, 0);
  const downloads = exportFiles().length;
  const sub = monthly
    ? count(n, "documento") +
      "   ·   " +
      count(totals, "anexo") +
      "   ·   " +
      count(downloads, "PDF") +
      " no ZIP"
    : route.mode === "review"
      ? count(n, "PDF") + " em todo o arquivo"
      : count(n, "resultado") + " em todo o arquivo";
  if (monthly && !Object.keys(data.counts).length)
    return `<section class="wrap empty first"><div><small>${title()} · 0 documentos</small>
    <h1>Arquiva a primeira fatura.</h1><p>Encaminha um email com um PDF a partir de ${esc(data.inbox.email)} para o teu endereço de receção.</p>${mailbox()}
    <button data-act="upload">Ou adiciona um PDF ${icon("plus")}</button></div><img src="/assets/empty.png" alt=""></section>`;
  if (!n)
    return `<section class="wrap empty"><div><small>${monthly ? title() : "Todo o arquivo"}</small>
  <h1>${monthly ? "Esta pasta está vazia." : route.mode === "review" ? "Tudo conferido." : "Sem resultados."}</h1>
  <p>${monthly ? "Os PDFs ficam na pasta do mês em que os recebeste." : route.mode === "review" ? "Não há avisos pendentes." : "Experimenta outro fornecedor, número ou valor."}</p>
  ${monthly ? '<button class="btn dark" data-act="upload">Adicionar PDF ' + icon("plus") + "</button>" : '<button class="btn" data-act="close-mode">Voltar à coleção</button>'}</div><img src="/assets/empty.png" alt=""></section>`;
  return `<section class="wrap register ${route.mode}"><div class="heading"><div><h1>${title()}</h1><p>${sub}${route.mode === "review" && amountCount ? `<button data-act="amounts" aria-pressed="${!!route.amounts}">${route.amounts ? "Mostrar todos (" + data.pending + ")" : "Totais e moedas (" + amountCount + ")"}</button>` : ""}</p></div>
  ${monthly ? `<button class="btn dark" data-act="export">Descarregar ZIP ${icon("download")}</button>` : `<button class="btn" data-act="close-mode">Voltar à coleção ${icon("x")}</button>`}</div>
  <div class="headings line"><span>N.º</span><button data-act="sort">Receção ${icon("arrow-down")}</button><span>Fornecedor</span><span>Documento / Emissão</span><span>Total</span></div>
  <div class="lines">${docs.map((d, i) => row(d, i)).join("")}</div>
  <footer>${monthly ? `${icon("archive")}<span>${route.month}.zip</span>${count(downloads, "PDF")} + manifest.csv + registos.csv` : "As correções ficam guardadas no teu arquivo."}</footer></section>`;
}

function editor(r: Suggestion, index: number) {
  const field = (k: keyof Omit<Suggestion, "type" | "category">) => {
    const val = r[k];
    const hint =
      file.confirmed ||
      file.reading?.checks.some(
        (c) => c.reason === "reference" || c.reason === "support",
      )
        ? null
        : file.reading?.checks.find(
            (c) =>
              c.record === index + 1 &&
              c.field === k &&
              c.observed &&
              !c.observed.includes(" / ") &&
              (c.reason === "qr" || c.reason === "printed"),
          );
    const action = hint
      ? `<button type="button" class="use" data-use="${esc(hint.observed)}">Usar ${hint.reason === "printed" ? "PDF" : "QR"} · ${esc(hint.observed)} ${icon("arrow-up-right")}</button>`
      : "";
    return `<div class="field ${k}"><label>${labels[k]}<input name="${k}" maxlength="500" ${k === "issued" ? 'type="date"' : k === "total" ? 'inputmode="decimal"' : k === "currency" ? 'placeholder="EUR" list="currencies"' : ""} value="${esc(k === "total" ? val?.replace(".", ",") : val)}"></label>${action}</div>`;
  };
  return `<fieldset data-type="${esc(r.type)}" data-category="${r.category}">
  <div class="record-title"><strong>Registo ${pad(index + 1)}</strong><button type="button" class="remove" data-act="remove">Remover</button></div>
  <div class="fields">
    ${field("supplier")}${field("supplierTaxId")}
    <label class="category">Tipo<select name="category">${Object.entries(
      categories,
    )
      .map(
        ([k, v]) =>
          `<option value="${k}" ${k === r.category ? "selected" : ""}>${v}</option>`,
      )
      .join("")}</select></label>
    ${field("number")}${field("issued")}${field("total")}${field("currency")}
  </div></fieldset>`;
}
function evidence(f: Attachment) {
  const read = f.reading;
  if (!read) return "";
  const descriptions = {
    support: "Possível anexo de apoio",
    reference: "Referência num recibo",
    missing: "Em falta",
    invalid: "A confirmar",
    printed: "PDF",
    qr: "QR fiscal",
  };
  const rows = read.checks
    .map((c) => {
      const v =
        c.field === "category"
          ? categories[c.proposed as Suggestion["category"]]
          : c.proposed;
      const label = read.records.length > 1 ? c.record + " · " : "";
      return `<li>${label}${labels[c.field]} · ${descriptions[c.reason]} ${esc(c.observed)}${v ? `<small>Gemini · ${esc(v)}</small>` : ""}</li>`;
    })
    .join("");
  const qr = read.fiscal
    .map(
      (q) =>
        `<p>${esc(q.number)} · ${esc(q.issued)} · ${esc(q.total)}<br>NIF ${esc(q.supplierTaxId)} · ${esc(q.type)}</p>`,
    )
    .join("");
  const notes = read.notes.map((n) => `<p>${esc(n)}</p>`).join("");
  if (!rows && !qr && !notes) return "";
  return `<details class="evidence" ${needsCheck(f) ? "open" : ""}><summary>${needsCheck(f) ? "A conferir" : read.review ? "Ver avisos da leitura" : "QR fiscal"}</summary>
    ${rows ? "<ul>" + rows + "</ul>" : ""}${notes}${qr && read.review ? "<b>QR fiscal</b>" : ""}${qr}</details>`;
}

function readingAction() {
  if (!data.configured)
    return "<p>A leitura automática está indisponível nesta conta. Podes preencher os dados à mão.</p>";
  if (!data.readsLeft)
    return "<p>Limite diário atingido. Podes preencher os dados à mão ou tentar amanhã.</p>";
  return `<p>Podes preencher os dados ou pedir sugestões à Google.</p>
    <button type="button" class="btn" data-act="analyze">Ler com Gemini</button>`;
}

function form(f: Attachment) {
  const rows = records(f);
  return `<form id="edit" autocomplete="off">
    <div class="section-title"><h2>${f.confirmed ? "Confirmado" : f.reading ? "Leitura do Gemini" : "Dados do PDF"}</h2>
    ${f.confirmed ? '<button type="button" data-act="reset">Repor</button>' : ""}</div>
    ${!f.reading && !f.confirmed ? `<div id="read-action">${readingAction()}</div>` : ""}
    ${evidence(f)}
    <div id="records">${rows.map(editor).join("")}</div>
    <p class="only-original">Sem registos. O PDF fica no arquivo.</p>
    <button class="add" type="button" data-act="add">${icon("plus")} Adicionar registo</button>
    <datalist id="currencies"><option>EUR</option><option>USD</option><option>GBP</option><option>BRL</option></datalist>
    <div class="save"><button type="submit" title="Confirmar com ⌘ ou Ctrl + Enter" class="btn dark">${route.mode === "review" && data.docs.length > 1 ? "Confirmar e avançar" : f.confirmed ? "Guardar alterações" : "Confirmar"} ${icon("check")}</button></div>
  </form>`;
}

// @elyx design/screens/document.elyx#desktop
export function viewer(index: number) {
  current = data.docs[index];
  file = current.files.find((f) => f.hash === route.hash) ?? fileFor(current);
  const primary = file.hash === current.main;
  const path = "/pdf/" + file.hash;
  const tabs = current.files
    .map(
      (f, i) =>
        `<button class="attachment" data-file="${i}" aria-pressed="${f.hash === file.hash}">PDF ${i + 1}${current.main === f.hash ? " · Principal" : ""}${needsCheck(f) ? " · !" : ""}</button>`,
    )
    .join("");
  return `<div class="viewer">
   <aside>
    <button id="back" data-act="back">${icon("arrow-left")} ${title()}</button>
    <div class="siblings">${data.docs.map((d, i) => row(d, i, true)).join("")}</div>
   </aside>
   <div class="work">
   <div class="bar"><strong title="${esc(file.name)}">${esc(file.name)}</strong>
   <a class="open" href="${path}" target="_blank" rel="noopener noreferrer">Abrir original ${icon("arrow-up-right")}</a>
   <a class="btn dark" href="${path}?download" download="${esc(file.name)}">PDF ${icon("download")}</a>
   <button data-act="back" aria-label="Fechar">${icon("x")}</button></div>
   ${current.files.length > 1 ? `<div class="attachments">${tabs}${primary ? "" : '<button data-act="primary">Tornar principal</button>'}</div>` : ""}
   <div class="split">
   <section class="preview">
   <arquivo-reader data-src="${path}/{page}" data-pages="${file.pages}"></arquivo-reader>
   <div class="meta">${esc(current.origin)} · Recebido a ${date(current.received)}</div>
   </section>
   ${form(file)}</div>
   </div></div>`;
}
function readEditor(): Suggestion[] {
  return Array.from(
    document.querySelectorAll<HTMLFieldSetElement>("#records fieldset"),
    (field) => {
      const get = (k: string) =>
        $<HTMLInputElement>('[name="' + k + '"]', field).value.trim() || null;
      const category = get("category") as Suggestion["category"];
      return {
        category,
        type:
          field.dataset.category === category
            ? field.dataset.type || null
            : null,
        supplier: get("supplier"),
        supplierTaxId: get("supplierTaxId"),
        number: get("number"),
        issued: get("issued"),
        currency: get("currency"),
        total: get("total"),
      };
    },
  );
}
function showModal(
  header: string,
  contents: string,
  submit: string,
  action: () => Promise<void>,
) {
  dialog.innerHTML = `<form><div class="section-title"><h2 id="modal-title">${header}</h2><button type="button" data-act="dismiss" aria-label="Fechar">${icon("x")}</button></div>
    ${contents}<output role="alert"></output><div class="buttons"><button type="button" data-act="dismiss">Cancelar</button>
    <button class="btn dark" type="submit">${submit}</button></div></form>`;
  $("form", dialog).onsubmit = async (e) => {
    e.preventDefault();
    if (busy) return;
    const button = $<HTMLButtonElement>("button[type=submit]", dialog),
      label = button.textContent;
    busy = true;
    button.disabled = true;
    button.textContent = "A processar…";
    $("output", dialog).textContent = "";
    try {
      await action();
      dialog.close();
    } catch (err) {
      error(err);
    } finally {
      busy = false;
      button.disabled =
        !!document.getElementById("reads-left") && !data.readsLeft;
      button.textContent = label;
    }
  };
  dialog.showModal();
}
function upload() {
  showModal(
    "Adicionar PDF",
    `<p>O original fica guardado no teu arquivo.${data.configured ? " A leitura pelo Gemini é opcional." : ""}</p>
  <label>Ficheiro PDF · até 15 MB e 50 páginas<input type="file" required id="upload" accept=".pdf,application/pdf"></label>
  <label>Data de receção<input type="date" required id="received" max="${data.today}" value="${data.today}"></label>`,
    "Guardar PDF",
    async () => {
      const source = $<HTMLInputElement>("#upload").files![0];
      if (source.size > 15 * 1024 * 1024)
        throw Error("O limite é de 15 MB por PDF.");
      const saved = await request("import", source, {
        "X-Name": encodeURIComponent(source.name),
        "X-Received": $<HTMLInputElement>("#received").value,
      });
      dirty = false;
      await navigate({
        ...collection(saved.received.slice(0, 7)),
        id: saved.id,
        hash: saved.hash,
      });
      notify(
        saved.duplicate
          ? "Este PDF já estava no arquivo."
          : "PDF guardado no teu arquivo.",
      );
    },
  );
}
function download() {
  const files = exportFiles();
  const remaining = new Map(
    data.docs.flatMap((d) => d.files.map((f) => [f.hash, f] as const)),
  );
  for (const f of files) remaining.delete(f.hash);
  const optional = [...remaining.values()];
  const duplicates = data.docs.length - files.length;
  const inputs = optional
    .map((f) => {
      const rows = records(f);
      const description =
        rows.length === 1
          ? [categories[rows[0].category], supplier(f), value(rows[0])].join(
              " · ",
            )
          : rows.length
            ? count(rows.length, "registo")
            : "Só original";
      return `<label><input type="checkbox" name="extra" value="${f.hash}"><span>${esc(f.name)}<small>${esc(description)}</small></span></label>`;
    })
    .join("");
  const selection = () =>
    Array.from(
      dialog.querySelectorAll<HTMLInputElement>('input[name="extra"]:checked'),
      (el) => remaining.get(el.value)!,
    );
  showModal(
    "Exportar " + title(),
    `<p id="contents" aria-live="polite"></p>
    ${duplicates ? `<p>${count(duplicates, "repetição", "repetições")} do mesmo PDF. Cada original entra uma vez.</p>` : ""}
    ${optional.length ? `<fieldset class="optional"><legend>Incluir também nesta exportação</legend>${inputs}</fieldset>` : ""}
    <p>O índice lista os PDFs incluídos. Só os dados confirmados entram no CSV de registos.</p>`,
    "Descarregar ZIP",
    async () => {
      const extra = selection().map((f) => f.hash);
      const blob = await request("export", {
        month: data.month,
        stamp: data.stamp,
        extra,
      });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = data.month + ".zip";
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      notify(
        "ZIP preparado com " + count(files.length + extra.length, "PDF") + ".",
      );
    },
  );
  function update() {
    const selected = [...files, ...selection()];
    const confirmed = selected.reduce(
      (sum, f) => sum + (f.confirmed?.length || 0),
      0,
    );
    $("#contents", dialog).textContent = [
      count(selected.length, "PDF"),
      count(confirmed, "registo confirmado", "registos confirmados"),
    ].join(" · ");
  }
  $("form", dialog).onchange = update;
  update();
}

async function confirmRecords() {
  if (busy) return;
  const items = readEditor(),
    index = data.docs.indexOf(current);
  const next =
    route.mode === "review" ? (data.docs[index + 1] ?? data.docs[0]) : null;
  busy = true;
  try {
    await request("confirm", {
      hash: file.hash,
      version: file.version,
      records: items,
    });
    dirty = false;
    await navigate(
      next && next !== current && route.focus === file.hash
        ? target(next)
        : list(),
      true,
    );
    notify(
      items.length
        ? "Registos confirmados."
        : "Confirmado como original sem registos.",
    );
  } catch (e) {
    error(e);
  } finally {
    busy = false;
  }
}
function mailbox() {
  return `<div class="mailbox">${icon("mail")}<code>${esc(data.inbox.address).replace("@", "<wbr>@")}</code>
  <button class="btn dark" data-act="copy">Copiar ${icon("copy")}</button></div>`;
}
const moment = (time: string) =>
  new Date(time).toLocaleString("pt-PT", {
    timeZone: "Europe/Lisbon",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
const outcomes: Record<string, string> = {
  saved: "PDFs arquivados",
  sender: "Remetente não confirmado",
  empty: "Sem PDF em anexo",
  size: "Excede o limite de anexos",
  invalid: "PDF inválido ou protegido",
};

// @elyx design/screens/settings.elyx#desktop
export function settings() {
  const box = data.inbox;
  return `<section class="account wrap">
    <button data-act="return">${icon("arrow-left")} Voltar à coleção</button>
    <div class="heading"><h1>Email e conta</h1><button class="btn" data-act="logout">Terminar sessão</button></div>
    <section><div><h2>Endereço de receção</h2><p>O Resend recebe o email completo. Guardamos os PDFs no mês em que chegam. Só enviamos um PDF à Google se autorizares a leitura desse ficheiro. <a class="policy-link" href="/privacidade">Privacidade e eliminação</a></p></div>
    <div>${mailbox()}<small>Até 20 PDFs por email, 15 MB e 50 páginas por PDF e 30 MB no total.</small></div></section>
    <section><div><h2>Remetentes autorizados</h2><p>Só aceitamos emails enviados a partir destes endereços. Envia diretamente para o Arquivo, sem outros destinatários no campo Para.</p></div>
    <div>${box.senders.map((email, i) => `<div class="sender"><strong>${esc(email)}</strong>${icon("circle-check")}<small>${i ? "Endereço de envio" : "Email de acesso"}</small></div>`).join("")}</div></section>
    <section><div><h2>Receção de emails</h2><p>Verificamos a caixa a cada dois minutos enquanto o servidor estiver ligado. Podes fechar o navegador.</p></div>
    <div id="activity" aria-live="polite">${activity(box)}</div></section>
    ${accountPlan()}
  </section>`;
}
// @elyx design/blocks/plano.elyx#ofertas
export function accountPlan() {
  const status =
    data.plan === "owner"
      ? "Titular"
      : data.plan === "gift"
        ? "Premium oferecido"
        : data.plan === "paid"
          ? "Premium"
          : "Gratuito";
  const detail = data.configured
    ? "Podes pedir ao Gemini que leia cada PDF depois de o autorizares."
    : data.billing?.status === "free"
      ? "Preenche os dados à mão ou guarda apenas os originais."
      : "A leitura assistida está indisponível. Podes preencher os dados à mão.";
  const plan = `<section id="plan"><div><h2>O teu plano</h2><p>O arquivo, a conferência manual e a entrega em ZIP estão incluídos.</p></div>
    <div><strong>${status}</strong>${data.plan === "gift" ? "<small>Sem cobrança nem renovação automática.</small>" : ""}<small>${detail}</small>${billingOptions()}</div></section>`;
  if (!data.gifts) return plan;
  return (
    plan +
    `<section id="offers"><div><h2>Ofertas Premium</h2><p>Oferece Premium a quem já tem conta. A oferta fica ativa até a retirares.</p></div>
    <div><button class="btn dark" data-act="grant">Oferecer Premium ${icon("plus")}</button>
    ${data.gifts.map((email, i) => `<div class="gift"><strong>${esc(email)}</strong><button class="btn" data-act="revoke" data-index="${i}">Retirar oferta</button></div>`).join("")}</div></section>`
  );
}

function billingOptions() {
  const bill = data.billing;
  if (!bill) return "";
  const price = new Intl.NumberFormat("pt-PT", {
    style: "currency",
    currency: "EUR",
  }).format(bill.cents / 100);
  const due = bill.until
    ? new Date(bill.until).toLocaleDateString("pt-PT", {
        timeZone: "Europe/Lisbon",
      })
    : "";
  const message = {
    free: "Com a tua autorização, o Gemini lê o PDF completo e sugere o fornecedor, a data e o total. Tu confirmas os dados. A subscrição renova-se todos os meses. Podes consultar as faturas e cancelar no Paddle.",
    pending:
      "O pagamento ainda não foi confirmado. Se já pagaste, verifica o estado.",
    inactive:
      "A subscrição está inativa. Consulta o pagamento no portal do Paddle.",
    expired: "O período pago terminou. Verifica se a subscrição foi renovada.",
    paid:
      (bill.renewing
        ? "Próxima renovação a "
        : "Renovação cancelada. Acesso até ") +
      due +
      ".",
  }[bill.status];
  return `<div class="billing"><strong>${bill.status === "paid" ? "Subscrição" : "Premium"} · ${price} por mês</strong><small>${message}</small><small>Teste no Paddle, sem cobrança.</small>
    <div>${bill.status === "pending" || bill.status === "free" ? `<button class="btn dark" data-act="checkout">${bill.status === "pending" ? "Retomar pagamento" : "Experimentar subscrição"}</button>` : ""}
    ${bill.portal ? `<a class="btn dark" href="${esc(bill.portal)}" target="_blank" rel="noopener noreferrer">Faturas e cancelamento no Paddle</a>` : ""}
    ${bill.status === "free" ? "" : '<button class="btn" data-act="check-payment">Verificar pagamento</button>'}</div></div>`;
}
async function payment(action: string) {
  busy = true;
  try {
    const result = await request("premium/payment", { action });
    if (action === "check") {
      if (!route.settings) return;
      await navigate(route, true);
      if (route.settings) {
        const plan = document.getElementById("plan");
        plan?.scrollIntoView({ block: "nearest" });
        plan?.querySelector("button")?.focus({ preventScroll: true });
        notify("Estado do pagamento atualizado.");
      }
    } else location.assign(result.url);
  } catch (e) {
    error(e);
  } finally {
    busy = false;
  }
}

function changeGift(index?: number) {
  const email = index === undefined ? undefined : data.gifts?.[index];
  if (!data.gifts || (index !== undefined && !email)) return;
  showModal(
    email ? "Retirar oferta?" : "Oferecer Premium",
    email
      ? `<p>A conta <strong>${esc(email)}</strong> volta ao plano gratuito e mantém todos os PDFs e registos.</p>`
      : `<label>Email da conta<input type="email" name="recipient" required maxlength="254" autocomplete="off" placeholder="nome@exemplo.pt"></label><p>A conta precisa de ter confirmado o email. Não há cobrança, renovação automática nem envio de convite. A leitura depende da configuração do Gemini.</p>`,
    email ? "Retirar oferta" : "Oferecer Premium",
    async () => {
      const recipient =
        email ?? $<HTMLInputElement>('[name="recipient"]', dialog).value;
      const gifts = await request("premium/gift", {
        email: recipient,
        action: email ? "revoke" : "grant",
      });
      if (route.settings && data.gifts) {
        data.gifts = gifts;
        main.innerHTML = settings();
        $<HTMLButtonElement>('[data-act="grant"]').focus({
          preventScroll: true,
        });
      }
      notify(email ? "Oferta retirada." : "Premium oferecido.");
    },
  );
}

function activity(box: MailStatus) {
  const state = box.busy
    ? "A verificar…"
    : box.failed
      ? "Verificação incompleta. Vamos voltar a tentar."
      : box.checked
        ? "Última verificação a " + moment(box.checked)
        : "A aguardar a primeira verificação.";
  return `<div class="sync"><p>${esc(state)}</p><button class="btn" data-act="sync" ${box.busy ? "disabled" : ""}>Verificar agora</button></div>
    ${box.recent.length ? "<ul>" + box.recent.map((r) => `<li><span>${outcomes[String(r.result)]}</span><small>${moment(String(r.received))}</small></li>`).join("") + "</ul>" : "<p>Ainda não recebeste emails neste endereço.</p>"}`;
}
async function checkMail(manual = false) {
  if (!data || busy || (!manual && document.hidden)) return;
  const job = sequence;
  if (manual) {
    const button = $<HTMLButtonElement>('[data-act="sync"]');
    button.disabled = true;
    button.textContent = "A verificar…";
  }
  try {
    const state: MailStatus = await request(manual ? "sync" : "inbox", {});
    if (job !== sequence) return;
    const arrived = state.received > data.inbox.received;
    const changed =
      manual || JSON.stringify(data.inbox) !== JSON.stringify(state);
    data.inbox = state;
    if (route.settings) {
      const focused = document.activeElement?.matches('[data-act="sync"]');
      if (changed) $("#activity").innerHTML = activity(state);
      if (manual || focused)
        $('[data-act="sync"]').focus({ preventScroll: true });
    } else if (
      arrived &&
      !route.id &&
      !dirty &&
      !dialog.open &&
      !busy &&
      search.value === route.term
    ) {
      await navigate(route, true);
    }
    if (arrived) notify("Recebeste novos documentos por email.");
    else if (manual && !state.failed) notify("Caixa verificada.");
    if (state.busy) window.setTimeout(() => void checkMail(), 2000);
  } catch (e) {
    if (manual && job === sequence) {
      $("#activity").innerHTML = activity(data.inbox);
      error(e);
    }
  }
}
function leaveSession() {
  dirty = false;
  document.body.replaceChildren();
  history.replaceState(null, "", "/");
  location.replace("/");
}
const sessions = new BroadcastChannel("arquivo");
sessions.onmessage = leaveSession;
window.addEventListener("pageshow", (e) => {
  if (e.persisted) leaveSession();
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) void checkMail();
});
window.setInterval(() => void checkMail(), 20000);

async function copyAddress() {
  try {
    await navigator.clipboard.writeText(data.inbox.address);
    notify("Endereço copiado.");
  } catch {
    notify("Seleciona o endereço e copia-o manualmente.");
  }
}
async function logout() {
  try {
    await request("logout", {});
    sessions.postMessage("session");
    leaveSession();
  } catch (e) {
    error(e);
  }
}
function action(b: HTMLButtonElement) {
  const { act, month, row: fileRow, file: index, use } = b.dataset;
  if (month) return navigate(collection(month));
  if (fileRow !== undefined)
    return navigate(target(data.docs[+fileRow]), !!route.id);
  if (index !== undefined)
    return navigate(target(current, current.files[+index].hash), true);
  if (use !== undefined) {
    const input = $<HTMLInputElement>("input", b.parentElement!);
    input.value = use;
    input.focus();
    dirty = true;
    return;
  }
  switch (act) {
    case "checkout":
      return payment(act);
    case "check-payment":
      return payment("check");
    case "grant":
      return changeGift();
    case "revoke":
      return changeGift(Number(b.dataset.index));
    case "copy":
      return copyAddress();
    case "sync":
      return checkMail(true);
    case "logout":
      return logout();
    case "return":
      return navigate(list());
    case "retry":
      return navigate(route, true);
    case "dismiss":
      return dialog.close();
    case "amounts":
      return navigate({ ...list(), amounts: !route.amounts }, true);
    case "back":
      return navigate(list(), true, true);
    case "close-mode":
      return navigate(collection(route.month));
    case "export":
      return download();
    case "upload":
      return upload();
    case "sort": {
      const ascending = b.getAttribute("aria-pressed") !== "true";
      b.setAttribute("aria-pressed", String(ascending));
      $(".lines").style.flexDirection = ascending ? "column-reverse" : "column";
      return;
    }
    case "primary": {
      if (!canLeave()) return;
      return showModal(
        "Mudar o PDF principal?",
        "<p>O ZIP do mês vai incluir este PDF no lugar do anterior. Ambos ficam no arquivo.</p>",
        "Tornar principal",
        async () => {
          await request("main", {
            id: current.id,
            previous: current.main,
            hash: file.hash,
          });
          dirty = false;
          await navigate(route, true);
          notify("PDF principal atualizado.");
        },
      );
    }
    case "analyze": {
      if (!canLeave()) return;
      const { name, hash, version } = file;
      return showModal(
        "Ler com Gemini?",
        `<p>Ao autorizar, envias <strong>${esc(name)}</strong> por inteiro à Google, incluindo eventuais dados pessoais. O Gemini sugere dados que deves conferir junto ao original.</p>
        <p>A Google indica 55 dias de conservação para deteção de abusos. <a class="policy-link" href="/privacidade#leitura" target="_blank" rel="noopener">Consultar privacidade</a></p>
        <p>Até <span id="reads-left">${count(data.readsLeft, "tentativa")}</span> hoje. Mesmo uma falha pode consumir uma tentativa e ter custos. Se preferires, cancela e preenche à mão.</p>`,
        "Autorizar e enviar este PDF",
        async () => {
          await request("read", { hash, version, authorize: true });
          dirty = false;
          await navigate(route, true);
          notify(
            file.reading?.records.length
              ? "Leitura concluída. Confere as sugestões."
              : "Leitura concluída. Não foram sugeridos registos.",
          );
        },
      );
    }
    case "add": {
      const root = $("#records");
      root.insertAdjacentHTML(
        "beforeend",
        editor(
          {
            category: "invoice",
            supplier: null,
            supplierTaxId: null,
            number: null,
            type: null,
            issued: null,
            total: null,
            currency: null,
          },
          root.childElementCount,
        ),
      );
      dirty = true;
      $("fieldset:last-child input", root).focus();
      return;
    }
    case "remove": {
      if (
        !window.confirm(
          "Remover este registo da lista? A alteração só fica guardada depois de confirmares. O PDF mantém-se.",
        )
      )
        return;
      b.closest("fieldset")!.remove();
      document
        .querySelectorAll(".record-title strong")
        .forEach((el, i) => (el.textContent = "Registo " + pad(i + 1)));
      dirty = true;
      return;
    }
    case "reset":
      return showModal(
        "Repor a leitura?",
        "<p>As correções feitas neste PDF serão descartadas. Mantemos o original e a primeira leitura, sem voltar a enviar o ficheiro.</p>",
        "Repor",
        async () => {
          await request("confirm", {
            hash: file.hash,
            version: file.version,
            records: null,
          });
          dirty = false;
          await navigate(route, true);
          notify("Leitura inicial reposta.");
        },
      );
  }
}
document.addEventListener("click", (e) => {
  const button = (e.target as Element).closest("button");
  if (
    !button ||
    button.closest("arquivo-reader") ||
    (button.type === "submit" && button.form)
  )
    return;
  if (busy || (!data && button.dataset.act !== "retry")) return;
  if (button.id === "settings")
    return void navigate({ ...list(), settings: !route.settings });
  if (button.id === "import") {
    if (canLeave()) upload();
    return;
  }
  if (button.id === "review")
    return void navigate(
      route.mode === "review" && !route.settings
        ? collection(route.month)
        : { ...collection(route.month), mode: "review" },
    );
  void action(button);
});
$(".brand").onclick = (e) => {
  e.preventDefault();
  if (!busy && data) void navigate(collection(data.today.slice(0, 7)));
};
$("#search").onsubmit = (e) => {
  e.preventDefault();
  if (!data || busy) return;
  const term = search.value.trim();
  void navigate({
    ...collection(route.month),
    term,
    mode: term ? "search" : "month",
  });
};
search.addEventListener("search", () => {
  if (!search.value && route.mode === "search")
    void navigate(collection(route.month));
});
main.addEventListener("input", (e) => {
  if ((e.target as Element).closest("#edit")) dirty = true;
});
main.addEventListener("submit", (e) => {
  e.preventDefault();
  void confirmRecords();
});
rail.onchange = (e) => {
  if (!busy)
    void navigate(
      collection((e.target as HTMLSelectElement).value + route.month.slice(4)),
    );
};
dialog.oncancel = (e) => {
  if (busy) e.preventDefault();
};
window.addEventListener("beforeunload", (e) => {
  if (dirty) {
    e.preventDefault();
    e.returnValue = true;
  }
});
window.addEventListener("popstate", (e) => {
  if (busy || !canLeave()) {
    history.pushState({ ...route, session: sessionTag }, "", "#" + route.month);
    return;
  }
  dirty = false;
  void navigate(
    e.state?.session === sessionTag ? e.state : collection(""),
    true,
  );
});
document.addEventListener("keydown", (e) => {
  if (dialog.open || busy || !data) return;
  if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && route.id) {
    e.preventDefault();
    $<HTMLFormElement>("#edit").requestSubmit();
    return;
  }
  if (e.key === "Escape" && route.settings) return void navigate(list());
  if (e.key === "Escape" && route.id) void navigate(list(), true, true);
  if (
    e.key === "/" &&
    !(e.target as Element).matches("input,select,textarea")
  ) {
    e.preventDefault();
    search.focus();
  }
});
const initial = /^#\d{4}-(0[1-9]|1[0-2])$/.test(location.hash)
  ? location.hash.slice(1)
  : "";
void navigate(
  history.state?.session === sessionTag
    ? history.state
    : { ...collection(initial), settings: location.hash === "#conta" },
  true,
);
