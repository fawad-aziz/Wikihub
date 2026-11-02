import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** Reads a fixture page from packages/impact/test/fixtures (UTF-8, CRLF kept). */
export function readFixture(name: string): string {
  return readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)), "utf8");
}
