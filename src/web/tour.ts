const tour = document.querySelector<HTMLElement>("#tour")!;
const form = document.querySelector<HTMLFormElement>("#check")!;
const hint = document.getElementById("hint")!;
const mismatch = document.getElementById("mismatch")!;
const reader = document.querySelector<HTMLDialogElement>(".sample-reader")!;
const motion = matchMedia("(prefers-reduced-motion: no-preference)");
const timing = { duration: 250, easing: "cubic-bezier(.22,.75,.22,1)" };

tour.querySelectorAll<HTMLButtonElement>("[data-reader]").forEach((button) => {
  button.onclick = () => {
    const template = document.querySelector<HTMLTemplateElement>(
      "#reader-" + button.dataset.reader,
    )!;
    reader.replaceChildren(template.content.cloneNode(true));
    reader.showModal();
  };
});
reader.onclick = (event) => {
  if (
    event.target === reader ||
    (event.target as Element).closest(".bar button")
  )
    reader.close();
};

// Keep the surrounding page in place as the example changes height.
function update(change: () => void) {
  const from = tour.getBoundingClientRect().height;
  tour.getAnimations().forEach((animation) => animation.cancel());
  change();
  const to = tour.offsetHeight;
  if (motion.matches && from !== to)
    tour.animate(
      { height: [from + "px", to + "px"], overflow: ["clip", "clip"] },
      timing,
    );
}

function show(step: string) {
  const section = document.getElementById(step)!;
  update(() => {
    for (const item of tour.querySelectorAll("section"))
      item.hidden = item !== section;
    hint.hidden = mismatch.hidden = true;
    if (step === "escolha") form.reset();
  });
  if (motion.matches)
    section.animate(
      {
        opacity: [0, 1],
        transform: [`translateX(${step === "escolha" ? -12 : 12}px)`, "none"],
      },
      timing,
    );
  section.querySelector("h3")!.focus({ preventScroll: true });
  section.scrollIntoView({
    block: section.offsetHeight + 56 > innerHeight ? "start" : "nearest",
  });
}
tour.querySelectorAll<HTMLButtonElement>("[data-step]").forEach((button) => {
  button.onclick = () => show(button.dataset.step!);
});
document.getElementById("brochure")!.onclick = () => {
  if (hint.hidden)
    update(() => {
      hint.hidden = false;
    });
  else hint.querySelector("button")!.click();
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
    update(() => {
      mismatch.hidden = false;
    });
    return;
  }
  show("entrega");
};
tour.hidden = false;

// Keep native details semantics and let another click reverse an in-flight transition.
document
  .querySelectorAll<HTMLDetailsElement>(".questions details")
  .forEach((item) => {
    const answer = item.querySelector("div")!;
    let animation: Animation | undefined;
    item.querySelector("summary")!.onclick = (event) => {
      if (!motion.matches && !animation) return;
      event.preventDefault();
      item.toggleAttribute(
        "data-closing",
        animation ? !item.hasAttribute("data-closing") : item.open,
      );
      if (animation) {
        animation.reverse();
        return;
      }
      const closing = item.open;
      item.open = true;
      animation = answer.animate(
        { height: ["0px", answer.scrollHeight + "px"], opacity: [0, 1] },
        timing,
      );
      if (closing) animation.reverse();
      animation.onfinish = () => {
        item.open = !item.hasAttribute("data-closing");
        item.removeAttribute("data-closing");
        animation = undefined;
      };
    };
  });
