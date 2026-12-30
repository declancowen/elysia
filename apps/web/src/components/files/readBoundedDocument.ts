import {
  downloadError,
  downloadWithRetry,
  filePreviewResponseSize,
  readFilePreviewBytes,
} from "@elysiatools/client-runtime/file-preview";
import { PreviewError, isPreviewError } from "./previewFailure";

interface ReadOptions {
  cache?: RequestCache;
  sizeBytes?: number | undefined;
}

export function readBoundedDocument(
  src: string,
  signal: AbortSignal,
  limit: number,
  options: ReadOptions = {},
) {
  return downloadWithRetry(
    (_, isRetry) =>
      readOnce(src, signal, limit, isRetry ? { ...options, cache: "reload" } : options),
    {
      signal,
      canRetry: (cause) =>
        !src.startsWith("blob:") &&
        (!isPreviewError(cause) || cause.code === "document-unavailable"),
    },
  );
}

async function readOnce(src: string, signal: AbortSignal, limit: number, options: ReadOptions) {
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
  if (!response.ok || !response.body) {
    void response.body?.cancel().catch(() => undefined);
    throw downloadError(response, new PreviewError({ code: "document-unavailable" }));
  }
  if (limit === Infinity) return response.arrayBuffer();
  const bytes = await readFilePreviewBytes(response, signal, limit);
  if (bytes.length > limit)
    throw new PreviewError({ code: "document-too-large", sizeBytes: bytes.length });
  return bytes.buffer;
}
