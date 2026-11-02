/**
 * Deterministic fake LlmClient for tests (M28): queued responses, recorded
 * calls.
 */
import type { LlmClient, LlmMessage } from "../src/llm.js";

export class FakeLlmClient implements LlmClient {
  /** One entry per complete() call: the message contents in order. */
  calls: string[][] = [];
  private queue: string[] = [];

  enqueue(response: string): void {
    this.queue.push(response);
  }

  async complete(messages: LlmMessage[]): Promise<string> {
    this.calls.push(messages.map((m) => m.content));
    const next = this.queue.shift();
    if (next === undefined) throw new Error("FakeLlmClient: no queued response");
    return next;
  }
}
