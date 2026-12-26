import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { application } from "../src/server.ts";
import { openArchive } from "../src/store.ts";
import type { PaddleSandbox } from "../src/billing.ts";

// Explicit, isolated sandbox run. Never read correio.env, gemini.env or an existing archive.
function required(name: string) {
  const value = process.env["MTB_PADDLE_SANDBOX_" + name]?.trim();
  if (!value) throw Error("Falta MTB_PADDLE_SANDBOX_" + name);
  return value;
}
const config: PaddleSandbox = {
  key: required("KEY"),
  webhookSecret: required("WEBHOOK_SECRET"),
  priceId: required("PRICE_ID"),
  priceCents: Number(required("PRICE_CENTS")),
  checkoutURL: required("CHECKOUT_URL"),
  portalURL: required("PORTAL_URL"),
};
const root = mkdtempSync(join(tmpdir(), "mailtobills-sandbox-"));
const home = openArchive(root);
const owner = "titular@example.test",
  guest = "ana@example.test";
const server = application(
  home,
  { owner, guests: [guest], domain: "example.test", paidGemini: true },
  {
    async sendCode(to, code) {
      if (to !== owner && to !== guest)
        throw Error("Conta de teste desconhecida.");
      console.log("Código local para " + to + " — " + code);
    },
    async *list() {},
    async message(): Promise<never> {
      throw Error("Sem correio.");
    },
    async attachment(): Promise<never> {
      throw Error("Sem anexos.");
    },
  },
  undefined,
  async () => ({
    model: "simulação",
    inputTokens: 0,
    outputTokens: 0,
    documents: [],
  }),
  config,
);
server.on("close", () => {
  home.db.close();
  rmSync(root, { recursive: true, force: true });
});
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.once(signal, () => server.close());
server.listen(4318, "127.0.0.1", () => {
  console.log(
    "Paddle Sandbox em http://127.0.0.1:4318/#conta — usa " +
      guest +
      " ou " +
      owner +
      ".",
  );
  console.log(
    "Apenas dados fictícios. Códigos no terminal e Gemini simulado. O pagamento usa a API de teste do Paddle.",
  );
});
