import { execFileSync } from "node:child_process";
import { readFileSync, globSync } from "node:fs";
import { strict as assert } from "node:assert";
import { relative } from "node:path";

type Layer = {
  symbol: string;
  children: Layer[];
  meta?: { code?: string };
  target?: { overridePath: string; sourceRef: string };
  instanceOf?: { file: string; symbol: string };
  resolvedSize: { width: number; height: number };
  text?: { content: string };
};
const links = new Map<string, string>();
const back = new Map<string, string>();
const origins = new Map<string, string>();
function visit(file: string, n: Layer): void {
  if (n.meta?.code && n.target && !n.target.overridePath) {
    const key = file + "#" + n.target.sourceRef;
    links.set(key, n.meta.code);
    if (n.instanceOf)
      origins.set(
        key,
        relative(".", n.instanceOf.file) + "#" + n.instanceOf.symbol,
      );
  }
  n.children.forEach((child) => visit(file, child));
}
for (const file of globSync(
  "design/{screens,controls,blocks,flows}/**/*.elyx",
)) {
  const tree: Layer = JSON.parse(
    execFileSync("elyx", ["tree", file, "--depth", "0"], {
      encoding: "utf8",
      maxBuffer: 24 * 1024 * 1024,
    }),
  ).tree;
  visit(file, tree);
}
for (const [key, source] of origins)
  if (links.get(key) === links.get(source)) links.delete(key);
for (const file of globSync("{poc,src}/**/*.ts")) {
  for (const match of readFileSync(file, "utf8").matchAll(
    /^\/\/ @elyx (\S+)\s+export function (\w+)/gm,
  )) {
    assert(!back.has(match[1]), "Duplicate design backlink");
    back.set(match[1], file + "#" + match[2]);
  }
}
assert(links.size > 0);
assert.deepEqual(links, back);
console.log("Verified", links.size, "two-way design links");
