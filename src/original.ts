import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

export function readPDF(root: string, file: string): Buffer {
  if (!/^[a-f0-9]{64}\.pdf$/.test(file)) throw Error("Invalid PDF reference");
  const input = readFileSync(join(root, "pdf", file));
  if (createHash("sha256").update(input).digest("hex") + ".pdf" !== file)
    throw Error("Content mismatch");
  return input;
}
