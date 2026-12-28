import { perAccount, perDay } from "../reading-limits.ts";
import { header, footer } from "./site.ts";

const arrow = `<img src="/assets/icon-arrow-right.svg" width="19" height="19" alt="">`;
const step = (n: number) =>
  `<div class="phase">0${n} / 03 &nbsp; Oficina Norte</div>`;

// @elyx design/blocks/demonstracao.elyx#arquivo
export function arquivo() {
  return `<section id="escolha">
    ${step(1)}
    <h3 tabindex="-1">Janeiro de 2026</h3>
    <p>A Nuvem Azul enviou dois anexos. Escolhe o PDF principal para a entrega.</p>
    <div class="file-list">
      <button data-step="conferencia"><strong>Fatura.pdf</strong><span>Escolher ${arrow}</span></button>
      <button id="brochure"><strong>Folheto.pdf</strong><span>Escolher ${arrow}</span></button>
      <p hidden id="hint" role="status">O <button class="policy-link" data-reader="folheto" aria-haspopup="dialog">folheto</button> só anuncia novidades. Escolhe a fatura para a incluir no ZIP.</p>
      <button data-reader="recibo" aria-haspopup="dialog"><strong class="policy-link">Recibo.pdf</strong><span>8,00 € · Só original</span></button>
    </div>
    <small>O recibo da Papelaria do Cais já está incluído, sem registos.</small>
    </section>`;
}

// @elyx design/blocks/demonstracao.elyx#conferencia
export function conferencia() {
  return `<section hidden id="conferencia">
    ${step(2)}
    <h3 tabindex="-1">Confere os dados da fatura</h3>
    <form id="check" autocomplete="off">
      <div class="compare">
        <button type="button" data-reader="fatura" aria-haspopup="dialog">
          <img alt="Abrir fatura FT 26/001 da Nuvem Azul, de 12 de janeiro de 2026, no valor de 24,90 euros" width="400" height="440" src="/exemplo/fatura.jpg">
        </button>
        <div>
          <label>Fornecedor<input id="supplier" required maxlength="40" value="Nuvem Azul"></label>
          <label>Emissão<input type="date" id="issued" required value="2026-01-12"></label>
          <label>Total em euros<input inputmode="decimal" id="amount" required maxlength="8" value="24,90"></label>
        </div>
      </div>
      <p id="mismatch" role="alert" hidden>Confere os três campos junto ao original. Neste exemplo, os dados têm de coincidir com a fatura.</p>
      <div class="tour-actions"><button type="button" data-step="escolha">Voltar</button>
      <button class="btn priority" type="submit">Confirmar dados ${arrow}</button></div>
    </form>
  </section>`;
}

// @elyx design/blocks/demonstracao.elyx#entrega
export function entrega() {
  return `<section hidden id="entrega">
    ${step(3)}
    <h3 tabindex="-1">2026-01.zip</h3>
    <p>O folheto ficou no Arquivo. A fatura e o recibo vão no ZIP. Envia-o pelo canal que já usas com o contabilista.</p>
    <div class="file-list">
      <div><strong>Originais</strong><span>2 PDFs</span></div>
      <div><strong>manifest.csv</strong><span>2 documentos</span></div>
      <div><strong>registos.csv</strong><span>1 registo</span></div>
    </div>
    <p>Abre o original pelo nome que aparece na folha de registos.</p>
    <button class="sample-record" data-reader="fatura" aria-haspopup="dialog"><span class="policy-link">2026-01-002.pdf</span> <span>Nuvem Azul</span> <strong>24,90 €</strong></button>
    <div class="tour-actions">
      <button data-step="escolha">Recomeçar</button>
      <a class="btn dark" href="/exemplo/2026-01.zip" download>Descarregar ZIP <img src="/assets/icon-download.svg" width="17" height="17" alt=""></a>
    </div>
  </section>`;
}

// @elyx design/blocks/demonstracao.elyx#leitor
export function leitor() {
  const documents = [
    [
      "recibo",
      "Recibo.pdf",
      "2026-01-001",
      "8",
      "Recibo RC 26/002 da Papelaria do Cais, de 8 de janeiro de 2026, no valor de 8 euros",
    ],
    [
      "fatura",
      "Fatura.pdf",
      "2026-01-002",
      "13",
      "Fatura FT 26/001 da Nuvem Azul, de 12 de janeiro de 2026, no valor de 24,90 euros",
    ],
    [
      "folheto",
      "Folheto.pdf",
      "folheto",
      "13",
      "Nuvem Azul · Novidades de janeiro",
    ],
  ];
  return `<dialog class="sample-reader" aria-labelledby="reader-name"></dialog>
    ${documents
      .map(
        ([id, name, file, day, alt]) => `<template id="reader-${id}">
      <div>
        <div class="bar">
          <strong id="reader-name">${name}</strong>
          <a class="btn dark" href="/exemplo/${file}.pdf" download="${name}" aria-label="Descarregar ${name}">PDF <img src="/assets/icon-download.svg" width="17" height="17" alt=""></a>
          <button type="button" autofocus aria-label="Fechar"><img src="/assets/icon-x.svg" width="20" height="20" alt=""></button>
        </div>
        <arquivo-reader data-src="/exemplo/${id}.jpg" data-alt="${alt}"></arquivo-reader>
        <div class="meta">Por email · Recebido a ${day} de janeiro de 2026</div>
      </div>
    </template>`,
      )
      .join("")}`;
}

// @elyx design/blocks/precos.elyx#precos
export function precos(openSignup: boolean) {
  return `<section class="public-columns wrap prices" id="precos" aria-labelledby="prices-title">
    <div>
      <h2 id="prices-title">Preços</h2>
      <p class="availability">${openSignup ? "Podes criar uma conta gratuita." : "O acesso ao Arquivo é por convite."} Ainda não aceitamos pagamentos.</p>
    </div>
    <div class="plans">
      <section>
        <h3>Gratuito <span>0 €</span></h3>
        <p>Recebe os PDFs por email, organiza-os por mês e preenche os dados à mão. Descarrega o ZIP com os originais, o índice e os registos confirmados.</p>
      </section>
      <section>
        <h3>Premium <span>5,99 € <small>/ mês</small></span></h3>
        <p>Inclui o plano gratuito e a leitura assistida. Só enviamos o PDF completo à Google com a tua autorização para esse ficheiro. O Gemini sugere o fornecedor, a data e o total. Tu conferes e confirmas.</p>
        <p class="limits">Até ${perAccount} tentativas por conta e por dia, sujeitas ao limite diário de ${perDay} para o conjunto das contas. <a class="policy-link" href="/termos#limites">Como são contadas</a></p>
        <p class="billing-terms">IVA incluído. Renovação mensal automática. Podes <a class="policy-link" href="/reembolsos#cancelar">cancelar no Paddle</a>.</p>
      </section>
    </div>
  </section>`;
}

// @elyx design/screens/apresentacao.elyx#desktop
export function apresentacao(openSignup = false) {
  return `<!doctype html>
<html lang="pt-PT">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>MailToBills · As tuas despesas, prontas para o contabilista.</title>
  <meta name="description" content="O MailToBills organiza por mês as faturas e os recibos que reencaminhas por email. Descarrega os PDFs e os dados confirmados num ZIP para o contabilista.">
  <link rel="icon" href="/assets/postmark.svg">
  <link rel="stylesheet" href="/app.css">
  <script type="module" src="/exemplo/tour.js"></script>
</head>
<body class="public">
${header()}
<main>
  <section class="pitch">
    <div class="pitch-copy">
      <span class="phase">${openSignup ? "Arquivo" : "Acesso por convite"} &nbsp;/&nbsp; Portugal</span>
      <h1>As tuas despesas,<br>prontas para o<br>contabilista.</h1>
      <p>Reencaminha as faturas e os recibos à medida que chegam. No fim do mês, descarrega um único ZIP com os PDFs e os dados que confirmaste.</p>
      ${openSignup ? `<div class="launch-actions"><a href="/" class="btn priority">Criar conta gratuita ${arrow}</a><a href="#exemplo" class="policy-link">Ver um exemplo</a></div>` : `<div class="launch-actions"><a href="#exemplo" class="btn priority">Ver um exemplo ${arrow}</a><a href="#precos" class="policy-link">Ver preços</a></div>`}
    </div>
    <img class="dossier" src="/assets/dossier.png" alt="" fetchpriority="high" width="755" height="704">
  </section>
  <section class="example" id="exemplo" aria-labelledby="question">
    <div class="public-columns wrap">
      <div class="story">
        <span class="phase">Como funciona &nbsp;/&nbsp; Exemplo fictício</span>
        <h2 id="question">Onde está a fatura de 24,90&nbsp;€ do mês passado?</h2>
        <p>A Oficina Norte reencaminhou os emails para o seu endereço privado. Os PDFs ficaram juntos no Arquivo, no mês em que chegaram. Prepara a entrega de janeiro.</p>
      </div>
      <div class="tour-paper">
        <noscript><a class="btn dark" href="/exemplo/2026-01.zip" download>Descarregar ZIP de exemplo</a></noscript>
        <div id="tour" hidden>${arquivo()}${conferencia()}${entrega()}</div>
      </div>
    </div>
  </section>
  ${precos(openSignup)}
  <section class="public-columns wrap questions" id="perguntas">
    <h2>Perguntas frequentes</h2>
    <div>
      <details><summary>E se a fatura for de dezembro?</summary><div><p>Se a reencaminhares em janeiro, fica na pasta de janeiro. Usamos a data de receção em Lisboa. A data de emissão mantém-se no documento.</p></div></details>
      <details><summary>Tenho de preencher os dados dos PDFs?</summary><div><p>Podes entregar só os originais. Se preencheres os dados à mão, só os registos confirmados entram na folha. Guardar um PDF não o envia à Google. <a class="policy-link" href="/privacidade">Como tratamos os documentos</a></p></div></details>
      <details><summary>O contabilista precisa de uma conta?</summary><div><p>Não. Tu descarregas o ZIP e envias pelo canal habitual. O contabilista pode abrir os PDFs e consultar o índice e a folha de registos em formato CSV.</p></div></details>
      <details><summary>O que acontece se cancelar o Premium?</summary><div><p>Manténs o Premium até ao fim do período pago. Depois, continuas a ter acesso aos PDFs, ao preenchimento manual e ao ZIP no plano gratuito. Se recebeste o Premium de oferta, não tens de cancelar nada. A oferta termina sem cobranças. <a class="policy-link" href="/reembolsos">Cancelamento e reembolsos</a></p></div></details>
    </div>
  </section>
</main>
${leitor()}
${footer()}
</body></html>`;
}
