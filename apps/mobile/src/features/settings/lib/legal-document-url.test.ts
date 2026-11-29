import { describe, expect, it } from "vite-plus/test";

import { isLegalDocumentUrl, LEGAL_URL } from "./legal-document-url";

describe("isLegalDocumentUrl", () => {
  it.each([LEGAL_URL, `${LEGAL_URL}#privacy`, `${LEGAL_URL}?plain=1`])(
    "accepts the Elysia privacy guide: %s",
    (url) => {
      expect(isLegalDocumentUrl(url)).toBe(true);
    },
  );
  it.each([
    "https://example.com/legal",
    "javascript:alert(1)",
    "https://t3.codes/legal",
    "https://t3.codes/privacy-policy",
    "https://t3.codes/terms-of-service",
  ])("rejects a URL outside the legal-document allowlist: %s", (url) => {
    expect(isLegalDocumentUrl(url)).toBe(false);
  });
});
