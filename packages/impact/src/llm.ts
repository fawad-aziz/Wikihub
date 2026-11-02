/**
 * Minimal hosted-model client interface (M28, IA-08). Only the chunks the
 * judge needs are sent - never whole repos.
 */

/** One chat-style message for the model. */
export interface LlmMessage {
  role: "system" | "user";
  content: string;
}

/** One hosted-model call; resolves with the raw response text. */
export interface LlmClient {
  complete(messages: LlmMessage[]): Promise<string>;
}
