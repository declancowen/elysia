import { filePreviewResponseSize } from "@elysiatools/client-runtime/file-preview";
import { readFilePreviewBytes } from "@elysiatools/client-runtime/file-preview";
import { PreviewError } from "./previewFailure";

export async function readBoundedDocument(
  src: string,
  signal: AbortSignal,
  limit: number,
  options: { cache?: RequestCache; sizeBytes?: number | undefined } = {},
) {
  if (options.sizeBytes !== undefined && options.sizeBytes > limit)
    throw new PreviewError({ code: "document-too-large", sizeBytes: options.sizeBytes });
  const response = await fetch(src, { signal, cache: options.cache ?? "default" }).catch(() => {
    signal.throwIfAborted();
    throw new PreviewError({ code: "document-unavailable" });
  });
  const sizeBytes = filePreviewResponseSize(response) ?? options.sizeBytes;
  if (response.status === 413 || (sizeBytes ?? 0) > limit) {
    void response.body?.cancel().catch(() => undefined);
    throw new PreviewError({ code: "document-too-large", sizeBytes });
  }
  if (!response.ok || !response.body) throw new PreviewError({ code: "document-unavailable" });
  if (limit === Infinity) return response.arrayBuffer();
  const bytes = await readFilePreviewBytes(response, signal, limit);
  if (bytes.length > limit)
    throw new PreviewError({ code: "document-too-large", sizeBytes: bytes.length });
  return bytes.buffer;
}
