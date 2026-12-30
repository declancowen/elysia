// oxlint-disable effecttsgo/node-builtin-import -- Tests exercise the Node filesystem build boundary.
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";
import { generateThirdPartyLicenseManifest } from "./third-party-licenses.js";
import * as NodeURL from "node:url";
import * as NodeChildProcess from "node:child_process";

const REPOSITORY_ROOT = NodePath.resolve(
  NodePath.dirname(NodeURL.fileURLToPath(import.meta.url)),
  "../..",
);
const DEVICE_TOOL_VERSIONS = JSON.parse(
  await NodeFSP.readFile(
    NodePath.join(REPOSITORY_ROOT, "apps/server/src/device/deviceToolVersions.json"),
    "utf8",
  ),
) as {
  readonly "agent-device": string;
  readonly "expo-device-hub": string;
};

const tempDirectories: string[] = [];

async function writeJson(path: string, value: unknown): Promise<void> {
  await NodeFSP.mkdir(NodePath.dirname(path), { recursive: true });
  await NodeFSP.writeFile(path, `${JSON.stringify(value)}\n`, "utf8");
}

async function createFixture(): Promise<{
  readonly appManifest: string;
  readonly configFile: string;
  readonly dependencyRoot: string;
  readonly root: string;
}> {
  const root = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "elysia-licenses-"));
  tempDirectories.push(root);
  const appManifest = NodePath.join(root, "package.json");
  const dependencyRoot = NodePath.join(root, "node_modules", "demo-dependency");
  const configFile = NodePath.join(root, "third-party-licenses.config.json");

  await writeJson(appManifest, {
    name: "fixture-app",
    dependencies: { "demo-dependency": "1.2.3" },
  });
  await writeJson(NodePath.join(dependencyRoot, "package.json"), {
    name: "demo-dependency",
    version: "1.2.3",
    license: "MIT",
    main: "index.js",
    repository: "example/demo-dependency",
  });
  await NodeFSP.writeFile(NodePath.join(dependencyRoot, "index.js"), "export {};\n", "utf8");
  await NodeFSP.writeFile(
    NodePath.join(dependencyRoot, "LICENSE"),
    "Demo MIT license text\n",
    "utf8",
  );
  await NodeFSP.writeFile(NodePath.join(root, "asset-notice.txt"), "Asset notice text\n", "utf8");
  await writeJson(configFile, {
    customNotices: [
      {
        name: "demo-asset",
        license: "CC-BY-4.0",
        noticeFile: "asset-notice.txt",
        bundles: ["assets", "web"],
      },
    ],
    packageOverrides: [],
  });
  return { appManifest, configFile, dependencyRoot, root };
}

afterEach(async () => {
  await Promise.all(
    tempDirectories
      .splice(0)
      .map((directory) => NodeFSP.rm(directory, { force: true, recursive: true })),
  );
});

describe("third-party license generation", () => {
  it.each(["desktop", "mobile", "web"])(
    "ships the upstream application and avatar notices in the %s manifest",
    async (bundle) => {
      const fixture = await createFixture();
      const config = JSON.parse(
        await NodeFSP.readFile(
          NodePath.join(REPOSITORY_ROOT, "third-party-licenses.config.json"),
          "utf8",
        ),
      ) as {
        customNotices: ReadonlyArray<{ name: string; noticeFile?: string }>;
      };
      const names = ["T3 Code", "Akeru Bot avatar geometry"];
      const notices = config.customNotices
        .filter((notice) => names.includes(notice.name))
        .map((notice) => {
          if (!notice.noticeFile) throw new Error(`Missing notice file for ${notice.name}.`);
          return { ...notice, noticeFile: notice.noticeFile };
        });
      expect(notices.map((notice) => notice.name).sort()).toEqual([...names].sort());

      for (const notice of notices) {
        const path = notice.noticeFile;
        await NodeFSP.mkdir(NodePath.dirname(NodePath.join(fixture.root, path)), {
          recursive: true,
        });
        await NodeFSP.copyFile(
          NodePath.join(REPOSITORY_ROOT, path),
          NodePath.join(fixture.root, path),
        );
      }
      await writeJson(fixture.configFile, { customNotices: notices });

      const manifest = await generateThirdPartyLicenseManifest({
        configFile: fixture.configFile,
        packageManifests: [{ bundle, path: fixture.appManifest }],
      });

      for (const notice of notices) {
        const expectedNotice = await NodeFSP.readFile(
          NodePath.join(REPOSITORY_ROOT, notice.noticeFile),
          "utf8",
        );
        expect(manifest.entries.find((entry) => entry.name === notice.name)).toMatchObject({
          license: "MIT",
          noticeText: expectedNotice.trim(),
        });
      }
    },
  );

  it("generates mobile notices without scripts workspace dependency links", async () => {
    const fixture = await createFixture();
    const generatorPath = NodePath.join(fixture.root, "scripts/lib/third-party-licenses.ts");
    const versionsPath = NodePath.join(
      fixture.root,
      "apps/server/src/device/deviceToolVersions.json",
    );
    await Promise.all([
      NodeFSP.mkdir(NodePath.dirname(generatorPath), { recursive: true }),
      NodeFSP.mkdir(NodePath.dirname(versionsPath), { recursive: true }),
    ]);
    await Promise.all([
      writeJson(NodePath.join(fixture.root, "scripts/package.json"), { type: "module" }),
      NodeFSP.copyFile(
        NodePath.join(REPOSITORY_ROOT, "scripts/lib/third-party-licenses.ts"),
        generatorPath,
      ),
      NodeFSP.copyFile(
        NodePath.join(REPOSITORY_ROOT, "apps/server/src/device/deviceToolVersions.json"),
        versionsPath,
      ),
      writeJson(fixture.configFile, {
        customNotices: Object.keys(DEVICE_TOOL_VERSIONS).map((name) => ({
          name,
          license: "MIT",
          noticeFile: "asset-notice.txt",
          bundles: ["device-tools"],
          includeInBundles: ["mobile", "web"],
        })),
      }),
    ]);

    const output = NodeChildProcess.execFileSync(
      process.execPath,
      [
        "--input-type=module",
        "--eval",
        `
          import { pathToFileURL } from "node:url";
          const { generateThirdPartyLicenseManifest } = await import(
            pathToFileURL(process.argv[1]).href + "?version=1"
          );
          const manifest = await generateThirdPartyLicenseManifest({
            configFile: process.argv[2],
            packageManifests: [{ bundle: "mobile", path: process.argv[3] }],
          });
          process.stdout.write(JSON.stringify(manifest));
        `,
        generatorPath,
        fixture.configFile,
        fixture.appManifest,
      ],
      { cwd: fixture.root, encoding: "utf8" },
    );
    const manifest = JSON.parse(output) as {
      entries: ReadonlyArray<{ name: string; version: string }>;
    };
    expect(manifest.entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: "agent-device",
          version: DEVICE_TOOL_VERSIONS["agent-device"],
        }),
        expect.objectContaining({
          name: "expo-device-hub",
          version: DEVICE_TOOL_VERSIONS["expo-device-hub"],
        }),
      ]),
    );
  });

  it("collects production packages and custom asset notices", async () => {
    const fixture = await createFixture();
    const manifest = await generateThirdPartyLicenseManifest({
      configFile: fixture.configFile,
      packageManifests: [{ bundle: "web", path: fixture.appManifest }],
    });

    expect(manifest).toEqual({
      schemaVersion: 1,
      entries: [
        {
          bundles: ["assets", "web"],
          kind: "custom",
          license: "CC-BY-4.0",
          name: "demo-asset",
          noticeText: "Asset notice text",
          sourceUrl: null,
          version: null,
        },
        {
          bundles: ["web"],
          kind: "package",
          license: "MIT",
          name: "demo-dependency",
          noticeText: "Demo MIT license text",
          sourceUrl: "https://github.com/example/demo-dependency",
          version: "1.2.3",
        },
      ],
    });
  });

  it("lists every package behind sibling symlinked bundled modules", async () => {
    const { dependencyRoot, root } = await createFixture();
    const otherRoot = NodePath.join(root, "node_modules", "other-dependency");
    await writeJson(NodePath.join(otherRoot, "package.json"), {
      name: "other-dependency",
      version: "2.0.0",
      license: "MIT",
    });
    await NodeFSP.writeFile(NodePath.join(otherRoot, "LICENSE"), "Other license\n", "utf8");
    await NodeFSP.writeFile(NodePath.join(otherRoot, "index.js"), "export {};\n", "utf8");
    const links = NodePath.join(root, "node_modules", ".links");
    await NodeFSP.mkdir(links);
    await NodeFSP.symlink(NodePath.join(dependencyRoot, "index.js"), NodePath.join(links, "a.js"));
    await NodeFSP.symlink(NodePath.join(otherRoot, "index.js"), NodePath.join(links, "b.js"));

    const manifest = await generateThirdPartyLicenseManifest({
      packageManifests: [],
      bundleName: "web",
      bundledModuleIds: [NodePath.join(links, "a.js"), NodePath.join(links, "b.js")],
    });

    expect(manifest.entries.map((entry) => entry.name)).toEqual([
      "demo-dependency",
      "other-dependency",
    ]);
  });

  it("fails when a production package has no distributable notice text", async () => {
    const fixture = await createFixture();
    await NodeFSP.rm(NodePath.join(fixture.dependencyRoot, "LICENSE"));

    await expect(
      generateThirdPartyLicenseManifest({
        configFile: fixture.configFile,
        packageManifests: [{ bundle: "web", path: fixture.appManifest }],
      }),
    ).rejects.toThrow("does not include a license or notice file");
  });
});
