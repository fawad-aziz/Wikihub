import { WikiError } from "@wikihub/core";

/** CLI exit codes (PRD section 6 contract). */
export const EXIT = {
  ok: 0,
  not_found: 1,
  conflict: 2,
  invalid_title: 3,
  forbidden: 4,
  rate_limited: 5,
  usage: 6,
  lint_errors: 7,
  internal: 9,
} as const;

export type ExitCode = (typeof EXIT)[keyof typeof EXIT];

/** I/O sinks so tests can capture output instead of writing to the console. */
export interface Io {
  stdout(s: string): void;
  stderr(s: string): void;
}

export const defaultIo: Io = {
  stdout: (s) => {
    process.stdout.write(s.endsWith("\n") ? s : s + "\n");
  },
  stderr: (s) => {
    process.stderr.write(s.endsWith("\n") ? s : s + "\n");
  },
};

/** In-memory I/O for tests and the web app's action layer. */
export function captureIo(): { io: Io; out: string[]; err: string[] } {
  const out: string[] = [];
  const err: string[] = [];
  return {
    io: { stdout: (s) => out.push(s), stderr: (s) => err.push(s) },
    out,
    err,
  };
}

/** Maps any thrown value to its stable exit code. */
export function exitCodeFor(err: unknown): ExitCode {
  if (err instanceof WikiError) {
    switch (err.code) {
      case "not_found":
        return EXIT.not_found;
      case "conflict":
        return EXIT.conflict;
      case "invalid_title":
        return EXIT.invalid_title;
      case "forbidden":
        return EXIT.forbidden;
      case "rate_limited":
        return EXIT.rate_limited;
    }
  }
  return EXIT.internal;
}

/** The single JSON error object printed in --json mode. */
export function errorJson(err: unknown): Record<string, unknown> {
  if (err instanceof WikiError) {
    const details = Object.keys(err.details).length > 0 ? { details: err.details } : {};
    return { error: err.code, message: err.message, ...details };
  }
  const message = err instanceof Error ? err.message : String(err);
  return { error: "internal", message };
}
