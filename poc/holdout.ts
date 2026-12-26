import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import {
  issuerSample,
  runBatch,
  rows,
  model,
  type Baseline,
} from "./gemini.ts";
import { corpus, readPDF } from "./pdf.ts";

export const version = "790eb1fcef97e32b4be8afc6503b16a26c57cdce";
export const digest = (file: string) =>
  createHash("sha256").update(readFileSync(file)).digest("hex");
type Split = { sha256: string; split: string };

export function checkSet(split: Split[], baseline: Baseline[], size = 50) {
  const ids = new Set(
    split.filter((r) => r.split === "test").map((r) => r.sha256),
  );
  const received = new Set(baseline.map((r) => r.sha256));
  if (
    new Set(split.map((r) => r.sha256)).size !== split.length ||
    split.some((r) => !["test", "dev"].includes(r.split)) ||
    ids.size !== size ||
    baseline.length !== size ||
    received.size !== size ||
    baseline.some(
      (r) =>
        !ids.has(r.sha256) ||
        !/^[a-f0-9]{64}$/.test(r.sha256) ||
        !Array.isArray(r.fiscal),
    )
  )
    throw Error(
      "Divisão inválida, repetição, erro de leitura ou PDF fora da avaliação.",
    );
}

export function checkedBatch() {
  const parent = corpus(),
    root = join(parent, "holdout-v1");
  const split = join(parent, "split.jsonl");
  const seal = JSON.parse(readFileSync(join(root, "seal.json"), "utf8"));
  if (
    seal.version !== version ||
    digest(split) !== seal.split ||
    digest(join(root, "reference.jsonl")) !== seal.reference ||
    existsSync(join(root, "split.jsonl"))
  )
    throw Error("O lote ou a referência mudou.");
  execFileSync("git", [
    "diff",
    "--quiet",
    version,
    "--",
    "poc/analyze.ts",
    "poc/fields.ts",
    "poc/gemini.ts",
    "poc/pdf.ts",
    "poc/archive.ts",
    "pnpm-lock.yaml",
  ]);
  const data = rows<Baseline>(join(root, "baseline.jsonl"));
  checkSet(rows<Split>(split), data);
  const responses = join(root, model);
  const plan = [
    ...data.filter((r) => !r.fiscal.length),
    ...issuerSample(data, () => false),
  ];
  const targets = new Set(plan.map((r) => r.sha256 + ".json"));
  for (const row of data) {
    readPDF(root, row.sha256 + ".pdf");
    if (
      existsSync(join(parent, model, row.sha256 + ".json")) ||
      existsSync(join(parent, model + "-text", row.sha256 + ".json"))
    )
      throw Error("Sobreposição com o piloto.");
  }
  if (
    existsSync(responses) &&
    readdirSync(responses).some((name) => !targets.has(name))
  )
    throw Error("Resposta fora do plano fixado.");
  const receipt = join(root, "run.json");
  if (existsSync(receipt)) {
    const run = JSON.parse(readFileSync(receipt, "utf8"));
    if (
      run.inputs !== digest(join(root, "baseline.jsonl")) ||
      run.responses.length !== plan.length ||
      plan.some(
        (r, i) =>
          digest(join(responses, r.sha256 + ".json")) !== run.responses[i],
      )
    )
      throw Error(
        "A execução foi fechada. As respostas e o lote devem permanecer intactos.",
      );
  }
  return { root, plan, seal };
}
if (import.meta.main) {
  const {
    values: { send },
  } = parseArgs({ options: { send: { type: "boolean", default: false } } });
  const { root, plan } = checkedBatch();
  try {
    await runBatch(root, plan, send);
  } catch (e) {
    console.error(
      e instanceof Error &&
        /^(Gemini HTTP |Falta |Resposta do Gemini)/.test(e.message)
        ? e.message
        : "Erro de leitura ou ligação. As respostas válidas foram preservadas.",
    );
    process.exitCode = 1;
  }
}
