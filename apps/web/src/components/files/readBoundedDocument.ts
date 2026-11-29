import { readFilePreviewBytes } from "@elysiatools/client-runtime/file-preview";
import { PreviewError } from "./previewFailure";

export async function readBoundedDocument(
  src: string,
  signal: AbortSignal,
  limit: number,
  cache: RequestCache = "default",
) {
  const response = await fetch(src, { signal, cache });
  if (response.ok === false || Number(response.headers.get("content-length")) > limit) {
    void response.body?.cancel().catch(() => undefined);
    throw new PreviewError({ code: "document-unavailable-or-too-large" });
  }
  const bytes = await readFilePreviewBytes(response, signal, limit);
  if (bytes.byteLength > limit) throw new PreviewError({ code: "document-too-large" });
  return bytes.buffer;
}
