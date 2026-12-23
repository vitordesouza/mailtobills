const brand = `<a class="brand" href="/exemplo"><img src="/assets/postmark.svg" width="24" height="24" alt="">MailToBills</a>`;
const arrow = `<img src="/assets/icon-arrow-right.svg" width="19" height="19" alt="">`;
const open = (file: string, label: string) =>
  `<a class="policy-link" href="/exemplo/${file}.pdf" target="_blank" rel="noopener">${label}</a>`;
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
      <p hidden id="hint" role="status">O ${open("folheto", "folheto")} só anuncia novidades. Escolhe a fatura para a incluir no ZIP.</p>
      <div>${open("2026-01-001", "Recibo.pdf")}<span>8,00 € · Só original</span></div>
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
        <a href="/exemplo/2026-01-002.pdf" target="_blank" rel="noopener">
          <img alt="Abrir fatura FT 26/001 da Nuvem Azul, de 12 de janeiro de 2026, no valor de 24,90 euros" width="400" height="440" src="/exemplo/fatura.jpg">
        </a>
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
    <div class="sample-record">${open("2026-01-002", "2026-01-002.pdf")} <span>Nuvem Azul</span> <strong>24,90 €</strong></div>
    <div class="tour-actions">
      <button data-step="escolha">Recomeçar</button>
      <a class="btn dark" href="/exemplo/2026-01.zip" download>Descarregar ZIP <img src="/assets/icon-download.svg" width="17" height="17" alt=""></a>
    </div>
  </section>`;
}

// @elyx design/screens/apresentacao.elyx#desktop
export function apresentacao() {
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
<header><nav class="wrap navigation" aria-label="Principal">
  ${brand}
  <div><a href="#exemplo">Como funciona</a><a href="#perguntas">Perguntas frequentes</a><a href="/privacidade">Privacidade</a></div>
  <a class="btn dark" href="/">Entrar no Arquivo</a>
</nav></header>
<main>
  <section class="pitch">
    <div class="pitch-copy">
      <span class="phase">Beta privada &nbsp;/&nbsp; Portugal</span>
      <h1>As tuas despesas,<br>prontas para o<br>contabilista.</h1>
      <p>Reencaminha as faturas e os recibos à medida que chegam. No fim do mês, descarrega um único ZIP com os PDFs e os dados que confirmaste.</p>
      <a href="#exemplo" class="btn priority">Ver um exemplo ${arrow}</a>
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
  <section class="public-columns wrap questions" id="perguntas">
    <h2>Perguntas frequentes</h2>
    <div>
      <details><summary>E se a fatura for de dezembro?</summary><p>Se a reencaminhares em janeiro, fica na pasta de janeiro. Usamos a data de receção em Lisboa. A data de emissão mantém-se no documento.</p></details>
      <details><summary>Tenho de preencher os dados dos PDFs?</summary><p>Podes entregar só os originais. Se preencheres os dados à mão, só os registos confirmados entram na folha. Guardar um PDF não o envia à Google. <a class="policy-link" href="/privacidade">Como tratamos os documentos</a></p></details>
      <details><summary>O contabilista precisa de uma conta?</summary><p>Não. Tu descarregas o ZIP e envias pelo canal habitual. O contabilista pode abrir os PDFs e consultar o índice e a folha de registos em formato CSV.</p></details>
    </div>
  </section>
</main>
<footer>${brand}<a href="/privacidade">Privacidade e contactos</a></footer>
</body></html>`;
}
