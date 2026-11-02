/**
 * Azure OpenAI embeddings via global fetch (M27). Texts are sent in
 * fixed-size batches; one HTTP request per batch.
 */
import type { Embedder } from "./embedding.js";

export interface AzureEmbeddingConfig {
  /** e.g. https://<resource>.openai.azure.com (no trailing slash). */
  endpoint: string;
  /** Embedding deployment name, e.g. "text-embedding-3-small". */
  deployment: string;
  apiKey: string;
  apiVersion?: string;
  /** Max texts per request (Azure accepts up to 2048; pilot default 16). */
  batchSize?: number;
}

interface EmbeddingResponseItem {
  index: number;
  embedding: number[];
}

export class AzureOpenAiEmbedder implements Embedder {
  constructor(private readonly config: AzureEmbeddingConfig) {}

  private get batchLimit(): number {
    return this.config.batchSize ?? 16;
  }

  private async requestBatch(texts: string[]): Promise<number[][]> {
    const url = `${this.config.endpoint.replace(/\/$/, "")}/openai/deployments/${this.config.deployment}/embeddings?api-version=${this.config.apiVersion ?? "2024-06-01"}`;
    const response = await fetch(url, {
      method: "POST",
      headers: { "api-key": this.config.apiKey, "content-type": "application/json" },
      body: JSON.stringify({ input: texts }),
    });
    if (!response.ok) {
      throw new Error(`Azure embeddings failed with HTTP ${response.status}`);
    }
    const data = (await response.json()) as { data: EmbeddingResponseItem[] };
    const ordered = [...data.data].sort((a, b) => a.index - b.index);
    return ordered.map((item) => item.embedding);
  }

  /** Embeds all texts, issuing one request per batch of batchLimit texts. */
  async embed(texts: string[]): Promise<number[][]> {
    const out: number[][] = [];
    for (let i = 0; i < texts.length; i += this.batchLimit) {
      out.push(...(await this.requestBatch(texts.slice(i, i + this.batchLimit))));
    }
    return out;
  }
}
