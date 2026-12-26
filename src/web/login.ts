const form = document.querySelector<HTMLFormElement>("#access")!;
const pick = <T extends HTMLElement = HTMLElement>(q: string) =>
  form.querySelector<T>(q)!;
const email = pick<HTMLInputElement>("[name=email]");
const code = pick<HTMLInputElement>("[name=code]");
const submit = pick<HTMLButtonElement>("[type=submit]");
const resend = pick<HTMLButtonElement>("#resend");
const change = pick<HTMLButtonElement>("#change");
const status = pick("output");
const openSignup = document.body.dataset.signup === "open";
if (openSignup) {
  document.querySelector(".access small")!.textContent = "Conta gratuita";
  document.querySelector("h1")!.textContent = "Entrar ou criar conta";
  pick("#instructions").textContent =
    "Recebe um código por email. Se é a primeira vez, criamos o teu Arquivo quando confirmares o código.";
}
const heading = document.querySelector("h1")!.textContent!;
const instructions = pick("#instructions").textContent!;
let id = "",
  timer = 0,
  sending = false;
function stage(check: boolean) {
  email.disabled = pick("#email-label").hidden = check;
  code.disabled =
    pick("#code-label").hidden =
    pick(".login-options").hidden =
      !check;
  code.value = "";
  document.querySelector("h1")!.textContent = check
    ? "Confere o teu email"
    : heading;
  pick("#instructions").textContent = check
    ? openSignup
      ? "Introduz o código de 8 dígitos enviado para " +
        email.value +
        ". É válido durante 10 minutos."
      : "Se " +
        email.value +
        " estiver associado a uma conta, receberás um código de 8 dígitos válido durante 10 minutos."
    : instructions;
  pick("[type=submit] span").textContent = check ? "Entrar" : "Receber código";
  status.textContent = "";
  clearInterval(timer);
  if (check) {
    const until = Date.now() + 60000;
    const countdown = () => {
      const remaining = Math.ceil((until - Date.now()) / 1000);
      resend.disabled = remaining > 0;
      resend.textContent =
        remaining > 0
          ? "Novo código em " + remaining + " s"
          : "Pedir novo código";
      if (remaining <= 0) clearInterval(timer);
    };
    timer = window.setInterval(countdown, 1000);
    countdown();
  }
  (check ? code : email).focus();
}
async function send(verify: boolean) {
  if (sending) return;
  sending = submit.disabled = change.disabled = true;
  status.textContent = verify ? "A confirmar…" : "A pedir o código…";
  try {
    const response = await fetch(verify ? "/auth/verify" : "/auth/start", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Arquivo": "1" },
      body: JSON.stringify({ email: email.value, id, code: code.value }),
    });
    const data = await response.json();
    if (!response.ok) {
      status.textContent = data.error;
      if (verify) code.select();
    } else if (verify) {
      new BroadcastChannel("arquivo").postMessage("session");
      location.reload();
    } else {
      id = data.id;
      stage(true);
    }
  } catch {
    status.textContent =
      "Não foi possível contactar o Arquivo. Tenta novamente.";
  } finally {
    sending = submit.disabled = change.disabled = false;
  }
}
form.onsubmit = (e) => {
  e.preventDefault();
  void send(!code.disabled);
};
resend.onclick = () => void send(false);
change.onclick = () => stage(false);
window.addEventListener("pageshow", (e) => {
  if (e.persisted) location.replace("/");
});
export {};
