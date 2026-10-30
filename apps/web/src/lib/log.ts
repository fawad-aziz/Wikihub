// M22: structured JSON logging with request IDs and process-level counters
// (NF-10). Each event is one JSON line; the sink is pluggable so tests can
// capture output and the container ships the lines to stdout, where the
// Application Insights auto-instrumentation picks them up.
import { randomUUID } from "node:crypto";

/** Process-level counters reported on every log line (NF-10). */
export interface Counters {
  saves: number;
  conflicts: number;
  apiCalls: number;
  rateLimitRemaining: number | null;
}

/** Receives one already-serialized log line. */
export type LogSink = (line: string) => void;

const DEFAULT_SINK: LogSink = (line) => {
  process.stdout.write(line + "\n");
};

let sink: LogSink = DEFAULT_SINK;
let counters: Counters = { saves: 0, conflicts: 0, apiCalls: 0, rateLimitRemaining: null };

/** A fresh request ID (RFC 4122 v4 UUID). */
export function newRequestId(): string {
  return randomUUID();
}

/** Replaces the log sink (tests capture lines; default writes to stdout). */
export function setLogSink(next: LogSink): void {
  sink = next;
}

/** Restores the default stdout sink and zeroes all counters. */
export function resetLog(): void {
  sink = DEFAULT_SINK;
  counters = { saves: 0, conflicts: 0, apiCalls: 0, rateLimitRemaining: null };
}

/** Increments a process-level counter (NF-10). */
export function bumpCounter(name: "saves" | "conflicts" | "apiCalls"): void {
  counters[name] += 1;
}

/** Records the GitHub API rate-limit remaining from the last call. */
export function setRateLimitRemaining(value: number | null): void {
  counters.rateLimitRemaining = value;
}

/** A copy of the current counters (safe to embed in a log line). */
export function getCounters(): Counters {
  return { ...counters };
}

/** Emits one JSON line: {ts, level, event, requestId, ...fields, counters}. */
export function logEvent(
  event: string,
  fields: Record<string, unknown> = {},
  requestId: string | null = null,
): void {
  const line = JSON.stringify({
    ts: new Date().toISOString(),
    level: "info",
    event,
    requestId: requestId ?? null,
    ...fields,
    counters: { ...counters },
  });
  sink(line);
}
