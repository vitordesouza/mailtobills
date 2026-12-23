import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  lstatSync,
  readFileSync,
  rmSync,
  writeFileSync,
  renameSync,
} from "node:fs";
import { resolve, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { inspectArchive, outsideProject, snapshot } from "./snapshot.ts";

let stage = "configuração";
const tag = ["--host", "mailtobills", "--tag", "arquivo"];
const validId = /^[a-f0-9]{64}$/;
function restic(args: string[], cwd?: string) {
  return execFileSync("restic", ["--no-cache", ...args], {
    cwd,
    stdio: ["ignore", "pipe", "pipe"],
    encoding: "utf8",
    timeout: 45 * 60_000,
  });
}

function restore(id: string, target: string) {
  if (!validId.test(id))
    throw Error("Indica o identificador completo da cópia.");
  outsideProject(target);
  mkdirSync(target, { mode: 0o700 });
  try {
    stage = "restauro";
    restic(["restore", id, "--target", target, "--verify"]);
    stage = "integridade do restauro";
    const expected = JSON.parse(
      readFileSync(join(target, "summary.json"), "utf8"),
    );
    const actual = inspectArchive(join(target, "data"));
    if (actual.sessions || !isDeepStrictEqual(expected, actual))
      throw Error("A recuperação não corresponde ao resumo.");
    return actual;
  } catch (e) {
    rmSync(target, { recursive: true, force: true });
    throw e;
  }
}

async function run() {
  process.umask(0o077);
  const [action, id, target] = process.argv.slice(2);
  const {
    RESTIC_PASSWORD_FILE: password,
    RESTIC_REPOSITORY: repo,
    MTB_HOME: home,
    MTB_BACKUP_STATE: state,
  } = process.env;
  if (!state) throw Error("Falta a pasta privada.");
  outsideProject(join(state, "last-success"));
  const dir = lstatSync(state);
  if (!dir.isDirectory() || dir.mode & 0o077)
    throw Error("Pasta desprotegida.");
  const marker = join(state, "last-success");
  const pending = join(state, "unverified");
  if (action === "status") {
    const age = Date.now() - lstatSync(marker).mtimeMs;
    if (existsSync(pending) || age < 0 || age > 30 * 3600_000)
      throw Error("Cópia em atraso.");
    console.log("Última cópia verificada há menos de 30 horas.");
    return;
  }
  if (action === "backup") writeFileSync(pending, "");
  if (
    !repo?.startsWith("sftp:") ||
    !password ||
    !lstatSync(password).isFile() ||
    lstatSync(password).mode & 0o077 ||
    process.env.RESTIC_PASSWORD ||
    process.env.RESTIC_PASSWORD_COMMAND
  )
    throw Error("Verifica o destino SFTP e o ficheiro de chave.");
  if (action === "restore" && id && target) {
    console.log(JSON.stringify(restore(id, resolve(target))));
    return;
  }
  if (action !== "backup" || !home)
    throw Error("Define MTB_HOME e indica backup ou restore.");
  const scratch = process.env.RUNTIME_DIRECTORY || state;
  outsideProject(join(scratch, "run-"));
  const work = mkdtempSync(join(scratch, "run-"));
  try {
    const source = join(work, "source");
    mkdirSync(source);
    stage = "cópia de SQLite e dos originais";
    const summary = await snapshot(home, join(source, "data"));
    writeFileSync(join(source, "summary.json"), JSON.stringify(summary));
    stage = "envio cifrado";
    const lines = restic(["backup", "--json", ...tag, "."], source)
      .trim()
      .split("\n");
    const result = JSON.parse(lines.at(-1)!);
    if (result.message_type !== "summary" || !validId.test(result.snapshot_id))
      throw Error("A cópia não foi confirmada.");
    const saved = restore(result.snapshot_id, join(work, "verify"));
    if (!isDeepStrictEqual(summary, saved)) throw Error("Cópia divergente.");
    stage = "verificação do repositório";
    restic(["check", "--read-data"]);
    // Only prune this dedicated repository after a full read and recovery.
    stage = "retenção";
    restic([
      "forget",
      ...tag,
      "--group-by",
      "host",
      "--keep-last",
      "14",
      "--prune",
    ]);
    stage = "registo do resultado";
    writeFileSync(join(state, "success.tmp"), result.snapshot_id + "\n");
    renameSync(join(state, "success.tmp"), marker);
    rmSync(pending);
    console.log("Cópia e restauro verificados.");
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  run().catch((error) => {
    // Don't log names, private paths, repository URLs or command output.
    const action = process.argv[2];
    console.error(
      action === "status"
        ? "Cópia ausente ou em atraso."
        : "Falha na etapa de " +
            stage +
            ". Verifica o acesso, o espaço e a integridade." +
            (error?.status ? " Código do restic " + error.status + "." : ""),
    );
    process.exitCode = 1;
  });
}
