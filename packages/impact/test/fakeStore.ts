/** In-memory WikiStore for index tests: only the read side is used. */
import type {
  Author,
  LogEntry,
  ReadResult,
  WikiStore,
  WriteChange,
  WriteResult,
} from "@wikihub/storage";

export class FakeStore implements WikiStore {
  readonly capabilities = { pr: false };
  files = new Map<string, string>();

  set(path: string, content: string): void {
    this.files.set(path, content);
  }

  delete(path: string): void {
    this.files.delete(path);
  }

  async head(): Promise<string> {
    return "fake-head";
  }

  async listFiles(): Promise<string[]> {
    return [...this.files.keys()].sort();
  }

  async readFile(path: string): Promise<ReadResult> {
    const content = this.files.get(path);
    if (content === undefined) throw new Error(`not_found: ${path}`);
    return { content, sha: "fake-sha" };
  }

  async readBinary(): Promise<Uint8Array | null> {
    return null;
  }

  async readFileAt(): Promise<string | null> {
    return null;
  }

  async writeFiles(_change: WriteChange): Promise<WriteResult> {
    throw new Error("writeFiles is not used by index tests");
  }

  async deleteFiles(
    _paths: string[],
    _opts: { baseSha: string; message: string; author: Author },
  ): Promise<WriteResult> {
    throw new Error("deleteFiles is not used by index tests");
  }

  async log(_opts?: { path?: string; limit?: number }): Promise<LogEntry[]> {
    return [];
  }
}
