// oxlint-disable effecttsgo/node-builtin-import -- Runs the catalog check against isolated generator fixtures.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeProcess from "node:process";
import { expect, it } from "vite-plus/test";

it.each([false, true])(
  "rejects a partial catalog when GT reports a parse error: %s",
  (parseError) => {
    const root = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "elysia-i18n-check-"));
    const write = (file: string, text: string) => {
      const path = NodePath.join(root, file);
      NodeFS.mkdirSync(NodePath.dirname(path), { recursive: true });
      NodeFS.writeFileSync(path, text);
    };
    const catalog = JSON.stringify({ kept: "Hello" });
    const generator = `
import * as fs from "node:fs";
const config = JSON.parse(fs.readFileSync("gt.config.json", "utf8"));
fs.writeFileSync(config.files.gt.output.replace("[locale]", "en"), ${JSON.stringify(catalog)});
${parseError ? 'console.error("ERROR: Error parsing file src/App.tsx: Identifier already declared");' : ""}
`;
    try {
      write("package.json", JSON.stringify({ type: "module" }));
      NodeFS.symlinkSync(
        NodePath.join(import.meta.dirname, "../apps/server/node_modules"),
        NodePath.join(root, "node_modules"),
        NodeProcess.platform === "win32" ? "junction" : "dir",
      );
      write(
        "scripts/i18n-check.ts",
        NodeFS.readFileSync(NodePath.join(import.meta.dirname, "i18n-check.ts"), "utf8"),
      );
      for (const app of ["web", "mobile", "desktop"]) {
        write(
          `apps/${app}/gt.config.json`,
          JSON.stringify({
            defaultLocale: "en",
            locales: ["fr"],
            files: { gt: { output: "translations/[locale].json" } },
          }),
        );
        write(`apps/${app}/translations/en.json`, catalog);
        write(`apps/${app}/translations/fr.json`, catalog);
        write(`apps/${app}/node_modules/gt/bin/main.js`, generator);
      }
      const result = NodeChildProcess.spawnSync(
        NodeProcess.execPath,
        [NodePath.join(root, "scripts/i18n-check.ts")],
        { encoding: "utf8" },
      );
      expect(result.status).toBe(parseError ? 1 : 0);
      if (parseError) {
        expect(result.stderr).toContain("Error parsing file src/App.tsx");
        expect(result.stdout).not.toContain("i18n catalogs match");
      } else {
        expect(result.stdout).toContain("i18n catalogs match");
      }
    } finally {
      NodeFS.rmSync(root, { recursive: true, force: true });
    }
  },
);
