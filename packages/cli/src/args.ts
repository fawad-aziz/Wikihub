/**
 * Minimal argument parser for the wikihub CLI (no external deps). Supports
 * `--name value`, `--name=value`, `-name value`, `-name=value` and bare
 * booleans (`--json`, `--pr`). The first bare token is the command, the rest
 * are positionals. A `--` separator sends everything after it to the
 * positionals.
 */

export class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UsageError";
  }
}

export interface ParsedArgs {
  command: string | null;
  positional: string[];
  flags: Map<string, string | boolean>;
}

const FLAG_NAME = /^[A-Za-z][A-Za-z0-9_-]*$/;

export function parseArgs(argv: string[]): ParsedArgs {
  const flags = new Map<string, string | boolean>();
  const positional: string[] = [];
  let command: string | null = null;
  let afterSeparator = false;
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i]!;
    if (afterSeparator || !(token.startsWith("-") && token.length > 1)) {
      if (command === null) command = token;
      else positional.push(token);
      continue;
    }
    if (token === "--") {
      afterSeparator = true;
      continue;
    }
    let name = token.startsWith("--") ? token.slice(2) : token.slice(1);
    let value: string | boolean = true;
    const eq = name.indexOf("=");
    if (eq !== -1) {
      value = name.slice(eq + 1);
      name = name.slice(0, eq);
    }
    if (name === "" || !FLAG_NAME.test(name)) throw new UsageError(`Invalid flag "${token}"`);
    if (value === true && i + 1 < argv.length) {
      const next = argv[i + 1]!;
      if (!next.startsWith("-")) {
        value = next;
        i++;
      }
    }
    flags.set(name, value);
  }
  return { command, positional, flags };
}

/** Reads a required string flag; throws UsageError when missing or boolean. */
export function flagString(flags: Map<string, string | boolean>, name: string): string {
  const value = flags.get(name);
  if (typeof value !== "string") throw new UsageError(`Missing required flag --${name}`);
  return value;
}

/** Reads an optional string flag. */
export function flagStringOpt(
  flags: Map<string, string | boolean>,
  name: string,
): string | undefined {
  const value = flags.get(name);
  return typeof value === "string" ? value : undefined;
}

/** Reads a boolean flag. */
export function flagBool(flags: Map<string, string | boolean>, name: string): boolean {
  return flags.get(name) === true;
}

/** Reads an optional positive-integer flag. */
export function flagInt(flags: Map<string, string | boolean>, name: string): number | undefined {
  const value = flags.get(name);
  if (typeof value !== "string") return undefined;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1)
    throw new UsageError(`Flag --${name} expects a positive integer, got "${value}"`);
  return n;
}
