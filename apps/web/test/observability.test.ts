// @vitest-environment node
// M22: structured JSON logs with request IDs and counters (NF-10).
import { beforeEach, describe, expect, it } from "vitest";
import {
  bumpCounter,
  getCounters,
  logEvent,
  newRequestId,
  resetLog,
  setLogSink,
  setRateLimitRemaining,
} from "../src/lib/log";

/** A log sink that captures emitted lines for assertions. */
function capture() {
  const lines: string[] = [];
  const json = () => lines.map((line) => JSON.parse(line) as Record<string, unknown>);
  return { lines, json, set: (line: string) => lines.push(line) };
}

describe("log.ts", () => {
  beforeEach(() => {
    // resetLog restores the stdout sink, so the capture sink is set after it.
    resetLog();
  });

  it("newRequestId returns a fresh RFC 4122 v4 UUID", () => {
    const id = newRequestId();
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(newRequestId()).not.toBe(id);
  });

  it("logEvent emits exactly one JSON line with ts, level, event, requestId and counters", () => {
    const sink = capture();
    setLogSink(sink.set);
    logEvent("save", { path: "Home" }, "req-1");
    expect(sink.lines).toHaveLength(1);
    expect(sink.lines[0]!).not.toContain("\n");
    const line = sink.json()[0]!;
    expect(line.level).toBe("info");
    expect(line.event).toBe("save");
    expect(line.requestId).toBe("req-1");
    expect(line.path).toBe("Home");
    expect(typeof line.ts).toBe("string");
    expect(new Date(line.ts as string).getTime()).not.toBeNaN();
    expect(line.counters).toEqual({
      saves: 0,
      conflicts: 0,
      apiCalls: 0,
      rateLimitRemaining: null,
    });
  });

  it("counters appear in the test logger after bumps", () => {
    const sink = capture();
    setLogSink(sink.set);
    bumpCounter("saves");
    bumpCounter("saves");
    bumpCounter("conflicts");
    setRateLimitRemaining(4821);
    logEvent("api.call");
    const line = sink.json()[0]!;
    expect(line.counters).toEqual({
      saves: 2,
      conflicts: 1,
      apiCalls: 0,
      rateLimitRemaining: 4821,
    });
    expect(getCounters()).toEqual({
      saves: 2,
      conflicts: 1,
      apiCalls: 0,
      rateLimitRemaining: 4821,
    });
  });

  it("logs null requestId and a zeroed counter snapshot when nothing was given", () => {
    const sink = capture();
    setLogSink(sink.set);
    logEvent("ping");
    const line = sink.json()[0]!;
    expect(line.requestId).toBeNull();
    expect(line.counters).toEqual({
      saves: 0,
      conflicts: 0,
      apiCalls: 0,
      rateLimitRemaining: null,
    });
  });
});
