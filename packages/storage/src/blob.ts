import { createHash } from "node:crypto";

/** Computes the Git blob SHA-1 for a value (`blob <n>\0` + bytes). */
export function gitBlobSha(data: Uint8Array | string): string {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
  const hash = createHash("sha1");
  hash.update(`blob ${bytes.length}\0`, "binary");
  hash.update(bytes);
  return hash.digest("hex");
}
