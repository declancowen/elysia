const assert = require("node:assert/strict");
const test = require("node:test");
const { runInNewContext } = require("node:vm");
const {
  existsSync,
  readFileSync,
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  rmSync,
} = require("node:fs");
const { tmpdir } = require("node:os");
const { execFileSync } = require("node:child_process");
const { resolve } = require("node:path");
const { resolveElysiaReleaseVersion, resolveElysiaRelease } = require("./check-elysia-release.cjs");

test("release workflow test filters resolve to existing test owners", () => {
  const root = resolve(__dirname, "../..");
  const workflow = readFileSync(resolve(root, ".github/workflows/release-elysia.yml"), "utf8");
  let checked = 0;
  for (const step of workflow.split(/(?=^      - (?:name|uses):)/m)) {
    const cwd = /^        working-directory: (.+)$/m.exec(step)?.[1] ?? ".";
    const paths = [
      ...step.matchAll(
        /(?:apps|packages|scripts|src)\/[\w./-]+(?:\.browser)?\.test\.[cm]?[jt]sx?/g,
      ),
    ];
    for (const [path] of paths) {
      assert.ok(existsSync(resolve(root, cwd, path)), `Missing release test: ${cwd}/${path}`);
      checked += 1;
    }
  }
  assert.ok(checked > 0);
});

test("web release guards use the app compiler and the matching test project", () => {
  const root = resolve(__dirname, "../..");
  const workflow = readFileSync(resolve(root, ".github/workflows/release-elysia.yml"), "utf8");
  let checked = 0;
  for (const step of workflow.split(/(?=^      - (?:name|uses):)/m)) {
    const cwd = /^        working-directory: (.+)$/m.exec(step)?.[1] ?? ".";
    const paths = [
      ...step.matchAll(
        /(?:^|\s)((?:apps\/web\/src|src)\/[\w./-]+(?:\.browser)?\.test\.[cm]?[jt]sx?)/g,
      ),
    ];
    if (paths.length === 0) continue;
    assert.equal(cwd, "apps/web", "Web tests must load apps/web/vite.config.ts");
    assert.ok(
      !step.includes("--config vite.config.ts"),
      "Root config skips the web React compiler",
    );
    for (const [, path] of paths) {
      const project = path.includes(".browser.test.") ? "browser" : "unit";
      assert.match(step, new RegExp(`--project ${project}\\b`));
      checked += 1;
    }
  }
  assert.ok(checked > 0);
});

test("builds the resource monitor with the host-appropriate Rust compiler", () => {
  const source = readFileSync(resolve(__dirname, "../workflows/release-desktop.yml"), "utf8");
  const step = source
    .split(/(?=^      - (?:name|uses):)/m)
    .find((block) => block.startsWith("      - name: Build resource monitor\n"));
  assert.ok(step);
  const expression = /run: cargo \$\{\{ (.+?) \}\}/.exec(step)?.[1];
  assert.ok(expression);
  for (const [os, platform, expected] of [
    ["Windows", "win", "build"],
    ["Linux", "win", "xwin build"],
    ["Linux", "linux", "build"],
    ["macOS", "mac", "build"],
  ]) {
    assert.equal(
      runInNewContext(expression, { runner: { os }, inputs: { platform } }),
      expected,
      `${os} host for ${platform}`,
    );
  }
});

test("retains the immutable web asset manifest across the release artifact handoff", (t) => {
  const root = resolve(__dirname, "../..");
  const fixture = mkdtempSync(resolve(tmpdir(), "elysia-manifest-"));
  t.after(() => rmSync(fixture, { recursive: true, force: true }));
  const runStep = (workflow, name) => {
    const source = readFileSync(resolve(root, workflow), "utf8");
    const step = source
      .split(/(?=^      - (?:name|uses):)/m)
      .find((block) => block.startsWith(`      - name: ${name}\n`));
    assert.ok(step, `Missing artifact step: ${name}`);
    const script = /^        run: \|\n((?: {10}.*\n?)*)/m.exec(step)?.[1];
    assert.ok(script);
    execFileSync(
      "bash",
      [
        "-eu",
        "-c",
        script
          .split("\n")
          .map((line) => line.slice(10))
          .join("\n"),
      ],
      { cwd: fixture },
    );
  };
  const client = resolve(fixture, "apps/server/dist/client");
  mkdirSync(resolve(client, ".vite"), { recursive: true });
  const manifest = '{"index.html":{"file":"assets/index-hash.js"}}';
  writeFileSync(resolve(client, ".vite/manifest.json"), manifest);
  runStep(".github/workflows/release-elysia.yml", "Stage web asset manifest");
  const visible = readFileSync(resolve(client, "vite-manifest.release.json"));
  rmSync(resolve(client, ".vite"), { recursive: true });
  writeFileSync(resolve(client, "vite-manifest.release.json"), visible);
  runStep(".github/workflows/release-desktop.yml", "Restore web asset manifest");
  assert.equal(readFileSync(resolve(client, ".vite/manifest.json"), "utf8"), manifest);
});

test("accepts the first Elysia stable release without inheriting upstream versions", () => {
  assert.equal(resolveElysiaReleaseVersion("v0.0.1", []), "0.0.1");
  assert.equal(resolveElysiaReleaseVersion("0.0.1", []), "0.0.1");
});

test("requires a newer stable version so installed apps receive an update", () => {
  const releases = [{ tag_name: "v0.0.44" }, { tag_name: "v0.1.0", draft: true }];
  assert.equal(resolveElysiaReleaseVersion("v0.0.45", releases), "0.0.45");
  assert.equal(resolveElysiaReleaseVersion("0.0.100", releases), "0.0.100");
  assert.equal(resolveElysiaReleaseVersion("1.0.0", releases), "1.0.0");
  for (const version of ["0.0.44", "0.0.43", "0.0.45-nightly.1", "01.0.0", "1.2.3+build"]) {
    assert.throws(() => resolveElysiaReleaseVersion(version, releases));
  }
});

test("compares every published stable release and ignores prereleases", () => {
  assert.throws(() => resolveElysiaReleaseVersion("0.9.9", [{ tag_name: "v1.0.0" }]));
  assert.throws(() =>
    resolveElysiaReleaseVersion("1.1.0", [{ tag_name: "v1.2.0" }, { tag_name: "v1.0.0" }]),
  );
  assert.equal(
    resolveElysiaReleaseVersion("0.0.45", [{ tag_name: "v1.0.0-preview.1", prerelease: true }]),
    "0.0.45",
  );
});

test("rejects a conflicting tag and accepts an untagged main commit", async () => {
  const context = {
    eventName: "workflow_dispatch",
    ref: "refs/heads/main",
    sha: "candidate",
    repo: { owner: "declancowen", repo: "elysia" },
    payload: { repository: { default_branch: "main" } },
  };
  const github = {
    paginate: async () => [],
    rest: {
      repos: {
        listReleases() {},
        compareCommitsWithBasehead: async () => ({ data: { status: "identical" } }),
        getCommit: async () => ({ data: { sha: "older-commit" } }),
      },
    },
  };
  await assert.rejects(
    resolveElysiaRelease({ github, context, raw: "0.0.45" }),
    /not release commit/,
  );
  github.rest.repos.getCommit = async () => {
    throw Object.assign(new Error("Not found"), { status: 404 });
  };
  assert.deepEqual(await resolveElysiaRelease({ github, context, raw: "0.0.45" }), {
    version: "0.0.45",
    tag: "v0.0.45",
  });
  github.rest.repos.getCommit = async () => {
    throw Object.assign(new Error("No commit found for SHA: v0.0.45"), {
      status: 422,
      response: { data: { message: "No commit found for SHA: v0.0.45" } },
    });
  };
  assert.deepEqual(await resolveElysiaRelease({ github, context, raw: "0.0.45" }), {
    version: "0.0.45",
    tag: "v0.0.45",
  });
  github.rest.repos.getCommit = async () => {
    throw Object.assign(new Error("Validation failed"), { status: 422 });
  };
  await assert.rejects(
    resolveElysiaRelease({ github, context, raw: "0.0.45" }),
    /Validation failed/,
  );
  github.rest.repos.getCommit = async () => ({ data: { sha: "candidate" } });
  assert.deepEqual(
    await resolveElysiaRelease({
      github,
      context: { ...context, eventName: "push", ref: "refs/tags/v0.0.45" },
      raw: "v0.0.45",
    }),
    { version: "0.0.45", tag: "v0.0.45" },
  );
  await assert.rejects(
    resolveElysiaRelease({
      github,
      context: { ...context, ref: "refs/heads/feature" },
      raw: "0.0.45",
    }),
    /must be dispatched from main/,
  );
});

test("allows unpublished branch installers while preserving the main-only publication gate", async () => {
  const context = {
    eventName: "workflow_dispatch",
    ref: "refs/heads/codex/icon-trial",
    sha: "candidate",
    repo: { owner: "declancowen", repo: "elysia" },
    payload: { repository: { default_branch: "main" } },
  };
  const github = {
    paginate: async () => [{ tag_name: "v0.0.8" }],
    rest: {
      repos: {
        listReleases() {},
        getCommit: async () => {
          throw Object.assign(new Error("Not found"), { status: 404 });
        },
      },
    },
  };
  assert.deepEqual(await resolveElysiaRelease({ github, context, raw: "0.0.9", publish: false }), {
    version: "0.0.9",
    tag: "v0.0.9",
  });
  await assert.rejects(
    resolveElysiaRelease({ github, context, raw: "0.0.9", publish: true }),
    /must be dispatched from main/,
  );
  await assert.rejects(
    resolveElysiaRelease({
      github,
      context: { ...context, eventName: "push" },
      raw: "0.0.9",
      publish: false,
    }),
  );
});
