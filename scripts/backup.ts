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
import { isDeepStrictEqual, parseEnv } from "node:util";
import { inspectArchive, outsideProject, snapshot } from "./snapshot.ts";

let stage = "configuração";
const tag = ["--host", "mailtobills", "--tag", "arquivo"];
const validId = /^[a-f0-9]{64}$/;
const r2EU =
  /^s3:https:\/\/[a-f0-9]{32}\.eu\.r2\.cloudflarestorage\.com\/[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;
function privateFile(path: string | undefined) {
  if (!path) throw Error("Falta o ficheiro de credenciais.");
  outsideProject(path);
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.mode & 0o077 || !stat.size)
    throw Error("Ficheiro de credenciais inválido.");
  return path;
}

function destination() {
  const {
    RESTIC_REPOSITORY: repo,
    RESTIC_PASSWORD_FILE,
    MTB_R2_CREDENTIALS_FILE,
  } = process.env;
  const password = privateFile(RESTIC_PASSWORD_FILE);
  if (
    !repo ||
    process.env.RESTIC_PASSWORD ||
    process.env.RESTIC_PASSWORD_COMMAND ||
    process.env.RESTIC_REPOSITORY_FILE
  )
    throw Error("Configuração ambígua.");
  if (repo.startsWith("sftp:") && !MTB_R2_CREDENTIALS_FILE)
    return { flags: [], env: process.env };
  if (!r2EU.test(repo)) throw Error("Destino R2 europeu inválido.");
  const credentials = privateFile(MTB_R2_CREDENTIALS_FILE);
  if (resolve(credentials) === resolve(password))
    throw Error("Separa a palavra-passe do Restic das credenciais do R2.");
  const { AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY } = parseEnv(
    readFileSync(credentials, "utf8"),
  );
  if (!AWS_ACCESS_KEY_ID?.trim() || !AWS_SECRET_ACCESS_KEY?.trim())
    throw Error("Faltam credenciais do R2.");
  // Only the Restic process receives the bucket token. Never use ambient cloud credentials.
  return {
    flags: ["-o", "s3.region=auto", "-o", "s3.bucket-lookup=path"],
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      RESTIC_REPOSITORY: repo,
      RESTIC_PASSWORD_FILE: password,
      AWS_ACCESS_KEY_ID,
      AWS_SECRET_ACCESS_KEY,
    },
  };
}
let backend: ReturnType<typeof destination>;
function restic(args: string[], cwd?: string) {
  return execFileSync("restic", ["--no-cache", ...backend.flags, ...args], {
    cwd,
    env: backend.env,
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
  const { MTB_HOME: home, MTB_BACKUP_STATE: state } = process.env;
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
  backend = destination();
  if (action === "init" && !id) {
    stage = "inicialização do repositório";
    restic(["init"]);
    console.log("Repositório criado.");
    return;
  }
  if (action === "list" && !id) {
    stage = "consulta das cópias";
    for (const row of JSON.parse(restic(["snapshots", "--json", ...tag])))
      console.log(row.time, row.id);
    return;
  }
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
