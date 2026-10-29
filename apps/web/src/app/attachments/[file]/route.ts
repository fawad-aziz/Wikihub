import { NextResponse } from "next/server";
import { getStore } from "../../../lib/store";

const MIME: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".pdf": "application/pdf",
  ".zip": "application/zip",
};

/**
 * Serves a wiki attachment (read half of M14, pulled forward so M9 pages
 * render images). The type allowlist, size limits and upload route land in
 * M14; the auth gate lands with M11.
 */
export async function GET(_req: Request, { params }: { params: { file: string } }) {
  const file = params.file;
  if (file.includes("/") || file.includes("\\") || file.startsWith(".")) {
    return new NextResponse("Not found", { status: 404 });
  }
  const store = await getStore();
  const data = await store.readBinary(`.attachments/${file}`);
  if (data === null) return new NextResponse("Not found", { status: 404 });
  const dot = file.lastIndexOf(".");
  const ext = dot === -1 ? "" : file.slice(dot).toLowerCase();
  return new NextResponse(Buffer.from(data), {
    headers: {
      "content-type": MIME[ext] ?? "application/octet-stream",
      "cache-control": "public, max-age=300",
    },
  });
}
