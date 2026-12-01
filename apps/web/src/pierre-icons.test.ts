import { assert, describe, it } from "vite-plus/test";
import {
  ELYSIA_PIERRE_ICONS,
  hasSpecificPierreIconForFileName,
  resolvePierreIconForEntry,
  syntheticFileNameForLanguageId,
} from "./pierre-icons";

describe("Pierre file icons", () => {
  it.each(["constructor", "__proto__"])("names %s fences as an ordinary file extension", (id) => {
    const fileName = syntheticFileNameForLanguageId(id);
    assert.equal(fileName, `file.${id}`);
    assert.equal(resolvePierreIconForEntry(fileName, "file")?.name, "elysia-file-icon-file");
    assert.isFalse(hasSpecificPierreIconForFileName(fileName));
  });
  it.each(["photo.heic", "photo.heif", "PHOTO.HEIC", "folder/photo.HEIF"])(
    "uses the image icon for %s",
    (name) => {
      assert.equal(resolvePierreIconForEntry(name, "file")?.token, "image");
      assert.isTrue(hasSpecificPierreIconForFileName(name));
    },
  );
  it("uses detected types for extensionless files while keeping known filename icons", () => {
    assert.equal(
      resolvePierreIconForEntry("custom-script", "file", "text/x-python")?.token,
      "python",
    );
    assert.equal(resolvePierreIconForEntry("image", "file", "image/png")?.token, "image");
    assert.equal(
      resolvePierreIconForEntry("Dockerfile", "file", "text/x-shellscript")?.token,
      "docker",
    );
    assert.isNull(resolvePierreIconForEntry("folder.png", "directory", "image/png"));
    assert.equal(
      resolvePierreIconForEntry("unknown", "file", "application/octet-stream")?.name,
      "elysia-file-icon-file",
    );
  });

  it("uses built-in Pierre icons where available", () => {
    assert.equal(resolvePierreIconForEntry("package.json", "file")?.name, "file-tree-builtin-npm");
    assert.equal(
      resolvePierreIconForEntry("config/tsconfig.json", "file")?.name,
      "file-tree-builtin-typescript",
    );
    assert.equal(resolvePierreIconForEntry("CLAUDE.md", "file")?.name, "file-tree-builtin-claude");
    assert.equal(
      resolvePierreIconForEntry("README.md", "file")?.name,
      "file-tree-builtin-markdown",
    );
  });

  it("extends Pierre with Elysia-specific exact filename icons", () => {
    assert.equal(resolvePierreIconForEntry("AGENTS.md", "file")?.name, "elysia-file-icon-agents");
    assert.equal(
      resolvePierreIconForEntry("pnpm-lock.yaml", "file")?.name,
      "elysia-file-icon-pnpm",
    );
    assert.equal(
      resolvePierreIconForEntry("pnpm-workspace.yaml", "file")?.name,
      "elysia-file-icon-pnpm",
    );
  });

  it("ships every custom icon referenced by the extended resolver", () => {
    const customIconNames = new Set(
      [
        ...Object.values(ELYSIA_PIERRE_ICONS.byFileName),
        ...Object.values(ELYSIA_PIERRE_ICONS.byFileExtension),
      ].filter((name) => name.startsWith("elysia-")),
    );
    assert.isAbove(customIconNames.size, 0);
    for (const iconName of customIconNames) {
      assert.include(ELYSIA_PIERRE_ICONS.spriteSheet, `id="${iconName}"`);
    }
  });

  it("uses the house file icon for unknown file types", () => {
    assert.equal(
      resolvePierreIconForEntry("artifact.unknown-ext", "file")?.name,
      "elysia-file-icon-file",
    );
    assert.isFalse(hasSpecificPierreIconForFileName("artifact.unknown-ext"));
  });

  it("leaves directory rendering to the shared folder fallback", () => {
    assert.isNull(resolvePierreIconForEntry("packages/client-runtime", "directory"));
  });

  it("normalizes common markdown fence language aliases", () => {
    assert.equal(syntheticFileNameForLanguageId("typescript"), "file.ts");
    assert.equal(syntheticFileNameForLanguageId("dockerfile"), "Dockerfile");
    assert.equal(syntheticFileNameForLanguageId("shellscript"), "file.sh");
    assert.equal(syntheticFileNameForLanguageId("python"), "file.py");
  });

  it("gives a dockerfile fence the Docker icon", () => {
    assert.isTrue(hasSpecificPierreIconForFileName(syntheticFileNameForLanguageId("dockerfile")));
  });

  it.each([
    "csharp",
    "dart",
    "diff",
    "elixir",
    "haskell",
    "java",
    "kotlin",
    "lua",
    "php",
    "powershell",
    "r",
    "scala",
    "toml",
    "xml",
  ])("gives a %s fence a language icon", (language) => {
    assert.isTrue(hasSpecificPierreIconForFileName(syntheticFileNameForLanguageId(language)));
  });

  it.each([
    ["src/app.test.ts", "elysia-file-icon-typescript-test"],
    ["src/App.spec.tsx", "elysia-file-icon-typescript-test"],
    ["src/app.test.js", "elysia-file-icon-javascript-test"],
    ["vitest.config.ts", "elysia-file-icon-vitest"],
    [".oxfmtrc.json", "file-tree-builtin-oxc"],
  ])("uses the Pierre VS Code icon for %s", (path, iconName) => {
    assert.equal(resolvePierreIconForEntry(path, "file")?.name, iconName);
  });

  it.each([
    ["luau", "lua"],
    ["xsd", "xml"],
    ["xsl", "xml"],
    ["xslt", "xml"],
  ])("gives %s files and fences the %s icon", (dialect, base) => {
    const baseIcon = resolvePierreIconForEntry(`file.${base}`, "file")?.name;
    assert.equal(baseIcon, `elysia-file-icon-${base}`);
    for (const path of [`src/init.${dialect}`, `src/INIT.${dialect.toUpperCase()}`]) {
      assert.equal(resolvePierreIconForEntry(path, "file")?.name, baseIcon);
      assert.isTrue(hasSpecificPierreIconForFileName(path));
    }
    assert.equal(
      resolvePierreIconForEntry(syntheticFileNameForLanguageId(dialect), "file")?.name,
      baseIcon,
    );
  });
});
