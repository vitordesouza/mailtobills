import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import ts from "typescript";
import { buildExample } from "./example.ts";
import { policies } from "../src/public-pages.ts";
import { policyPage } from "../src/web/site.ts";
import { apresentacao } from "../src/web/example.ts";

function tokens() {
  const rules = ["colors", "layout", "typography"]
    .flatMap((file) => {
      const out = execFileSync(
        "elyx",
        ["tokens", "design/tokens/" + file + ".elyx"],
        { encoding: "utf8" },
      );
      return JSON.parse(out).tokens as {
        scope: string[];
        name: string;
        value: string | number;
      }[];
    })
    .filter((t) => ["size", "color", "layout"].includes(t.scope[0]))
    .map(
      (t) =>
        "--" +
        t.scope[0] +
        "-" +
        t.name +
        ":" +
        t.value +
        (typeof t.value === "number" ? "px" : "") +
        ";",
    );
  return (
    ":root{" + rules.join("") + "}" + readFileSync("src/web/app.css", "utf8")
  );
}

const css = tokens() + readFileSync("src/web/public.css", "utf8");
const compile = (name: string) =>
  ts.transpileModule(readFileSync("src/web/" + name + ".ts", "utf8"), {
    compilerOptions: {
      target: ts.ScriptTarget.ES2024,
      module: ts.ModuleKind.ESNext,
    },
  }).outputText;
const reader = compile("reader");
const script = reader + compile("app"),
  login = compile("login");

mkdirSync("dist", { recursive: true });
writeFileSync("dist/app.css", css);
writeFileSync("dist/app.js", script);
writeFileSync("dist/login.js", login);

await buildExample();
writeFileSync("dist/example/index.html", apresentacao());
writeFileSync("dist/example/launch.html", apresentacao(true));
writeFileSync("dist/example/tour.js", reader + compile("tour"));
for (const [path, { title, source }] of policies) {
  const content = readFileSync("src/web/" + source + ".html", "utf8");
  writeFileSync("dist" + path + ".html", policyPage(path, title, content));
}
