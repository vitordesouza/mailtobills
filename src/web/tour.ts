const tour = document.querySelector<HTMLElement>("#tour")!;
const form = document.querySelector<HTMLFormElement>("#check")!;
const hint = document.getElementById("hint")!;
const mismatch = document.getElementById("mismatch")!;
function show(step: string) {
  const section = document.getElementById(step)!;
  for (const item of tour.querySelectorAll("section"))
    item.hidden = item !== section;
  hint.hidden = mismatch.hidden = true;
  if (step === "escolha") form.reset();
  section.querySelector("h3")!.focus({ preventScroll: true });
  tour.scrollIntoView({ block: "nearest" });
}
tour.querySelectorAll<HTMLButtonElement>("[data-step]").forEach((button) => {
  button.onclick = () => show(button.dataset.step!);
});
document.getElementById("brochure")!.onclick = () => {
  hint.hidden = false;
};
form.onsubmit = (event) => {
  event.preventDefault();
  const value = (id: string) =>
    form.querySelector<HTMLInputElement>("#" + id)!.value.trim();
  if (
    value("supplier").toLowerCase() !== "nuvem azul" ||
    value("issued") !== "2026-01-12" ||
    !/^24[,.]90?$/.test(value("amount"))
  ) {
    mismatch.hidden = false;
    return;
  }
  show("entrega");
};
tour.hidden = false;
