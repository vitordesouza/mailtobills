import { policies } from "../src/public-pages.ts";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

// A local review copy with the same files as /exemplo. No mailbox, API keys or running service.
const dir = "output/MailToBills";
for (const part of ["assets", "fonts", "exemplo"])
  mkdirSync(dir + "/" + part, { recursive: true });
for (const file of [
  "lucide-LICENSE.txt",
  "postmark.svg",
  "dossier.png",
  "icon-arrow-right.svg",
  "icon-download.svg",
  "icon-plus.svg",
  "icon-minus.svg",
  "icon-chevron-left.svg",
  "icon-chevron-right.svg",
  "icon-x.svg",
])
  copyFileSync("design/resources/assets/" + file, dir + "/assets/" + file);
for (const file of [
  "inter-400",
  "inter-500",
  "inter-600",
  "inter-700",
  "ibm-plex-mono-500",
])
  copyFileSync(
    "design/resources/fonts/" + file + ".woff2",
    dir + "/fonts/" + file + ".woff2",
  );
for (const file of ["inter-OFL.txt", "ibm-plex-mono-OFL.txt"])
  copyFileSync("design/resources/fonts/" + file, dir + "/fonts/" + file);
for (const file of [
  "tour.js",
  "fatura.jpg",
  "recibo.jpg",
  "folheto.jpg",
  "2026-01.zip",
  "2026-01-001.pdf",
  "2026-01-002.pdf",
  "folheto.pdf",
])
  copyFileSync("dist/example/" + file, dir + "/exemplo/" + file);
const css = readFileSync("dist/app.css", "utf8").replace(
  /url\((["']?)\/(assets|fonts)\//g,
  "url($1$2/",
);
writeFileSync(dir + "/app.css", css);
for (const [source, target] of [
  ["dist/example/index.html", "index.html"],
  ...Array.from(policies.keys(), (path) => [
    "dist" + path + ".html",
    path.slice(1) + ".html",
  ]),
]) {
  let page = readFileSync(source, "utf8");
  for (const path of policies.keys())
    page = page.replaceAll('href="' + path, 'href="' + path.slice(1) + ".html");
  page = page
    .replace('type="module"', "defer")
    .replaceAll('href="/"', 'href="https://app.mailtobills.com/"')
    .replace(/href="\/exemplo(?=["#])/g, 'href="index.html')
    .replace(/(src|href)="\//g, '$1="');
  writeFileSync(dir + "/" + target, page);
}
