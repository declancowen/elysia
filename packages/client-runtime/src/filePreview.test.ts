import { describe, expect, it } from "vite-plus/test";
import { FILE_TEXT_PREVIEW_MAX_BYTES } from "@elysiatools/shared/filePreview";
import { readFilePreviewBytes, readFilePreviewResponse } from "./filePreview.ts";

describe("readFilePreviewResponse", () => {
  it("cancels a pending read when its preview closes", async () => {
    const controller = new AbortController();
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      cancel() {
        cancelled = true;
      },
    });
    const result = readFilePreviewResponse(new Response(body), controller.signal);
    controller.abort();
    await expect(result).rejects.toThrow();
    expect(cancelled).toBe(true);
  });
  it("supports native AbortSignal implementations without throwIfAborted", async () => {
    const signal = new AbortController().signal;
    Object.defineProperty(signal, "throwIfAborted", { value: undefined });
    await expect(readFilePreviewResponse(new Response("native text"), signal)).resolves.toEqual({
      text: "native text",
      truncated: false,
    });
  });

  it("stops consuming an unbounded response and cancels its stream", async () => {
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(new Uint8Array(FILE_TEXT_PREVIEW_MAX_BYTES).fill(97));
      },
      cancel() {
        cancelled = true;
      },
    });
    const result = await readFilePreviewResponse(new Response(body), new AbortController().signal);
    expect(result.text.length).toBe(FILE_TEXT_PREVIEW_MAX_BYTES);
    expect(result.truncated).toBe(true);
    expect(cancelled).toBe(true);
  });
});

it.each([4, FILE_TEXT_PREVIEW_MAX_BYTES + 16])(
  "preserves binary bytes and the oversize sentinel with a %i-byte limit",
  async (maxBytes) => {
    const signal = new AbortController().signal;
    const bytes = new Uint8Array(maxBytes + 2);
    bytes.set([0, 255, 128, 1, 2, 3]);
    await expect(readFilePreviewBytes(new Response(bytes), signal, maxBytes)).resolves.toEqual(
      bytes.slice(0, maxBytes + 1),
    );
  },
);
