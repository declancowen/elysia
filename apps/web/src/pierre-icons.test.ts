import { assert, describe, expect, it } from "vite-plus/test";

import {
  hasSpecificPierreIconForFileName,
  syntheticFileNameForLanguageId,
  basenameOfPath,
  resolvePierreIconForEntry,
  ELYSIA_PIERRE_ICONS,
} from "./pierre-icons";

const iconEntryName = (entry: string | { readonly name: string }) =>
  typeof entry === "string" ? entry : entry.name;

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
      ]
        .map(iconEntryName)
        .filter((name) => name.startsWith("elysia-")),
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
    ["C:\\repo\\.gitignore", "/repo/.gitignore", "file-tree-builtin-git"],
    ["C:\\repo\\package.json", "/repo/package.json", "file-tree-builtin-npm"],
    ["\\\\server\\share\\Dockerfile", "/repo/Dockerfile", "file-tree-builtin-docker"],
    ["src\\config\\.prettierrc.json", "src/config/.prettierrc.json", "file-tree-builtin-prettier"],
  ])(
    "resolves Windows path %s to the same icon as POSIX path %s",
    (windowsPath, posixPath, expectedIcon) => {
      expect(resolvePierreIconForEntry(windowsPath, "file")).toEqual(
        resolvePierreIconForEntry(posixPath, "file"),
      );
      expect(resolvePierreIconForEntry(windowsPath, "file")?.name).toBe(expectedIcon);
    },
  );

  it("preserves literal backslashes in POSIX paths", () => {
    expect(basenameOfPath("src/a\\package.json")).toBe("a\\package.json");
    expect(resolvePierreIconForEntry("/tmp/dir/a\\package.json", "file")?.name).toBe(
      "file-tree-builtin-json",
    );
  });
});
