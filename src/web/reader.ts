// Both the private viewer and the public example display pages rendered by preview().
customElements.define(
  "arquivo-reader",
  class extends HTMLElement {
    connectedCallback() {
      if (this.childElementCount) return;
      const pages = Number(this.dataset.pages ?? 1);
      const icon = (name: string) =>
        `<img src="assets/icon-${name}.svg" alt="" width="17" height="17">`;
      this.innerHTML = `<div class="controls">
        <button type="button" data-act="previous" aria-label="Página anterior">${icon("chevron-left")}</button>
        <span aria-live="polite"></span>
        <button type="button" data-act="next" aria-label="Página seguinte">${icon("chevron-right")}</button>
        <button type="button" data-act="less" aria-label="Reduzir">${icon("minus")}</button>
        <button type="button" data-act="fit" aria-label="Ajustar à largura" title="Ajustar à largura">100%</button>
        <button type="button" data-act="more" aria-label="Ampliar">${icon("plus")}</button>
      </div>
      <div class="sheet"><img alt=""><p role="alert" hidden>Não foi possível mostrar esta página. Podes descarregar o PDF para consultar o original.</p></div>`;
      const button = (action: string) =>
        this.querySelector<HTMLButtonElement>(`[data-act="${action}"]`)!;
      const sheet = this.querySelector<HTMLElement>(".sheet")!;
      const image = sheet.querySelector("img")!;
      const error = sheet.querySelector("p")!;
      const counter = this.querySelector("span")!;
      let page = 1,
        zoom = 100;
      const display = (number: number) => {
        page = number;
        image.hidden = false;
        error.hidden = true;
        image.alt = this.dataset.alt ?? `Página ${page} do PDF`;
        image.src = this.dataset.src!.replace("{page}", String(page));
        sheet.scrollTo(0, 0);
        counter.textContent = `${page} / ${pages}`;
        button("previous").disabled = page === 1;
        button("next").disabled = page === pages;
      };
      const resize = (percent: number) => {
        zoom = percent;
        image.style.width = zoom + "%";
        button("fit").textContent = zoom + "%";
        button("less").disabled = zoom === 50;
        button("more").disabled = zoom === 250;
      };
      image.onerror = () => {
        image.hidden = true;
        error.hidden = false;
      };
      button("previous").onclick = () => display(page - 1);
      button("next").onclick = () => display(page + 1);
      button("less").onclick = () => resize(zoom - 25);
      button("more").onclick = () => resize(zoom + 25);
      button("fit").onclick = () => resize(100);
      display(1);
    }
  },
);
