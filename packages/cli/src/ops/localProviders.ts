/**
 * Local, deterministic impact providers (M29). When Azure OpenAI is
 * configured (AZURE_OPENAI_* environment variables) the pipeline uses the
 * hosted model; otherwise a word-hash embedder and an entity-overlap
 * heuristic stand in, so the feature works - and is testable - offline.
 */
import {
  AzureOpenAiEmbedder,
  extractEntities,
  type Embedder,
  type LlmClient,
  type LlmMessage,
} from "@wikihub/impact";

const STOP = new Set([
  "the",
  "a",
  "an",
  "and",
  "or",
  "of",
  "to",
  "in",
  "on",
  "for",
  "is",
  "are",
  "it",
  "this",
  "that",
  "with",
  "before",
  "after",
  "page",
  "pages",
  "see",
  "run",
  "calls",
  "call",
  "set",
  "use",
  "uses",
  "now",
  "too",
  "only",
  "not",
  "be",
  "at",
  "by",
]);

function vectorize(text: string): number[] {
  const dims = 65536;
  const vector = new Array<number>(dims).fill(0);
  for (const word of text.toLowerCase().match(/[a-z0-9_$]+/g) ?? []) {
    if (STOP.has(word)) continue;
    let hash = 2166136261;
    for (let i = 0; i < word.length; i++) {
      hash ^= word.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    vector[Math.abs(hash) % dims]! += 1;
  }
  const norm = Math.sqrt(vector.reduce((sum, x) => sum + x * x, 0));
  return norm === 0 ? vector : vector.map((x) => x / norm);
}

/** Deterministic local embedder: word-hash bag-of-words, no network. */
export class WordHashEmbedder implements Embedder {
  async embed(texts: string[]): Promise<number[][]> {
    return texts.map(vectorize);
  }
}

/** The strict JSON shape the judge sends as its user message (M28). */
interface JudgePayload {
  changedPage: { path: string; before: string; after: string };
  candidate: {
    path: string;
    title: string;
    sections: { heading: string; text: string }[];
  };
}

/**
 * Heuristic judge for local mode: a candidate is affected when an entity of
 * the changed page appears verbatim in the candidate. The quote is the
 * matched entity value, so the judge's verbatim-evidence rule holds.
 */
export class HeuristicLlmClient implements LlmClient {
  async complete(messages: LlmMessage[]): Promise<string> {
    const user = messages.find((message) => message.role === "user");
    const payload = JSON.parse(user?.content ?? "{}") as JudgePayload;
    const haystack = payload.candidate.sections.map((section) => section.text).join("\n");
    const hits: string[] = [];
    for (const entity of extractEntities(payload.changedPage.after, payload.changedPage.path)) {
      if (haystack.includes(entity.value)) hits.push(entity.value);
    }
    if (hits.length === 0) {
      return JSON.stringify({
        affected: false,
        reason: "No entity of the changed page appears on this page",
        quote: "",
        confidence: 0,
      });
    }
    const quote = hits[0]!;
    return JSON.stringify({
      affected: true,
      reason: `The changed page references ${quote}, which this page documents`,
      quote,
      confidence: Math.min(0.5 + hits.length * 0.1, 0.9),
    });
  }
}

export interface AzureChatConfig {
  /** e.g. https://<resource>.openai.azure.com (no trailing slash). */
  endpoint: string;
  /** Chat deployment name, e.g. "gpt-4o-mini". */
  deployment: string;
  apiKey: string;
  apiVersion?: string;
}

/** An Azure OpenAI chat deployment behind the LlmClient interface. */
export class AzureChatLlmClient implements LlmClient {
  constructor(private readonly config: AzureChatConfig) {}

  async complete(messages: LlmMessage[]): Promise<string> {
    const url =
      `${this.config.endpoint.replace(/\/$/, "")}/openai/deployments/` +
      `${this.config.deployment}/chat/completions?api-version=${this.config.apiVersion ?? "2024-10-21"}`;
    const response = await fetch(url, {
      method: "POST",
      headers: { "api-key": this.config.apiKey, "content-type": "application/json" },
      body: JSON.stringify({ messages, response_format: { type: "json_object" } }),
    });
    if (!response.ok) throw new Error(`Azure chat failed with HTTP ${response.status}`);
    const data = (await response.json()) as {
      choices: { message: { content?: string } }[];
    };
    return data.choices[0]?.message.content ?? "";
  }
}

/** The model pair the pipeline runs with for one invocation. */
export interface ImpactProviders {
  embedder: Embedder;
  llm: LlmClient;
}

/**
 * Hosted Azure providers when AZURE_OPENAI_ENDPOINT,
 * AZURE_OPENAI_EMBED_DEPLOYMENT and AZURE_OPENAI_API_KEY are all set; the
 * deterministic local providers otherwise (assumption noted in progress.md).
 */
export function makeImpactProviders(env: NodeJS.ProcessEnv): ImpactProviders {
  const endpoint = env.AZURE_OPENAI_ENDPOINT;
  const apiKey = env.AZURE_OPENAI_API_KEY;
  const embedDeployment = env.AZURE_OPENAI_EMBED_DEPLOYMENT;
  if (endpoint !== undefined && apiKey !== undefined && embedDeployment !== undefined) {
    const apiVersion = env.AZURE_OPENAI_API_VERSION;
    return {
      embedder: new AzureOpenAiEmbedder({
        endpoint,
        deployment: embedDeployment,
        apiKey,
        apiVersion,
      }),
      llm: new AzureChatLlmClient({
        endpoint,
        deployment: env.AZURE_OPENAI_CHAT_DEPLOYMENT ?? "gpt-4o-mini",
        apiKey,
        apiVersion,
      }),
    };
  }
  return { embedder: new WordHashEmbedder(), llm: new HeuristicLlmClient() };
}
