import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { parseArgs, parseEnv } from "node:util";
import {
  extractPDF,
  ExtractionError,
  model,
  revision,
  validDocuments,
  type ResponseData,
} from "../src/gemini.ts";
import { type Baseline, rows } from "./gemini.ts";
import { digest } from "./holdout.ts";
import { corpus, readPDF } from "./pdf.ts";

export const output = (root: string) => join(root, "gemini-v2", revision);
type File = Baseline & { pages: number; qrCount: number };
type Member = { sha256: string; split: "dev" | "test" };

// An existing seal limits even an explicit --send to the original 200.
export function cohort(root: string) {
  const split = join(root, "split.jsonl");
  const seal = JSON.parse(
    readFileSync(join(root, "holdout-v1/seal.json"), "utf8"),
  );
  const members = rows<Member>(split);
  const all = rows<File>(join(root, "baseline.jsonl"));
  const byId = new Map(all.map((d) => [d.sha256, d]));
  if (
    digest(split) !== seal.split ||
    members.length !== 200 ||
    new Set(members.map((d) => d.sha256)).size !== 200 ||
    members.filter((d) => d.split === "test").length !== 50 ||
    members.filter((d) => d.split === "dev").length !== 150 ||
    byId.size !== 200 ||
    all.length !== 200
  )
    throw new ExtractionError("A divisão da amostra mudou.");
  return members
    .map((m) => {
      const d = byId.get(m.sha256);
      if (!d || !Array.isArray(d.fiscal) || !/^[a-f0-9]{64}$/.test(m.sha256))
        throw new ExtractionError("Lote inválido.");
      readPDF(root, m.sha256 + ".pdf");
      return { ...d, split: m.split };
    })
    .sort((a, b) =>
      a.split === b.split
        ? a.fiscal.length - b.fiscal.length
        : a.split === "test"
          ? -1
          : 1,
    );
}

export function cached(root: string, id: string): ResponseData | undefined {
  const path = join(output(root), id + ".json");
  if (!existsSync(path)) return;
  const data = JSON.parse(readFileSync(path, "utf8"));
  if (data.model !== model || !validDocuments(data.documents))
    throw new ExtractionError("Resposta local inválida.");
  return data;
}

async function send(pdf: Buffer, key: string) {
  for (let i = 0; ; i++) {
    try {
      return await extractPDF(pdf, key);
    } catch (e) {
      const seconds =
        e instanceof ExtractionError
          ? e.retrySeconds
          : e instanceof Error && e.name === "TimeoutError" && !i
            ? 10
            : undefined;
      if (!seconds || seconds > 120 || i >= 3) throw e;
      console.log(
        "Limite ou falha temporária. Nova tentativa em",
        seconds + 2,
        "s.",
      );
      await wait((seconds + 2) * 1000);
    }
  }
}

async function run() {
  const { values } = parseArgs({
    options: { send: { type: "boolean", default: false } },
  });
  const root = corpus();
  const batch = cohort(root);
  const pending = batch.filter((d) => !cached(root, d.sha256));
  console.log({
    model,
    revision,
    selected: batch.length,
    pending: pending.length,
    send: values.send,
  });
  if (!values.send || !pending.length) return;
  const config = join(homedir(), ".config/mailtobills-rebuild/gemini.env");
  const key =
    process.env.GEMINI_API_KEY?.trim() ||
    (existsSync(config) &&
      parseEnv(readFileSync(config, "utf8")).GEMINI_API_KEY?.trim());
  if (!key) throw new ExtractionError("Falta a chave GEMINI_API_KEY.");
  mkdirSync(output(root), { recursive: true, mode: 0o700 });
  for (const [i, d] of pending.entries()) {
    const data = await send(readPDF(root, d.sha256 + ".pdf"), key);
    writeFileSync(
      join(output(root), d.sha256 + ".json"),
      JSON.stringify(data) + "\n",
      { flag: "wx", mode: 0o600 },
    );
    if ((i + 1) % 10 === 0 || i + 1 === pending.length)
      console.log({ completed: i + 1, pending: pending.length - i - 1 });
  }
}

if (import.meta.main) {
  try {
    await run();
  } catch (e) {
    console.error(
      e instanceof ExtractionError
        ? e.message
        : "Falha na leitura local ou na ligação ao Gemini. As respostas válidas foram preservadas.",
    );
    process.exitCode = 1;
  }
}
