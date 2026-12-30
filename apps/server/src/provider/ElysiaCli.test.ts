// oxlint-disable effecttsgo/node-builtin-import -- exercise the real native Python subprocess and owned profile filesystem.
import * as NodeChildProcess from "node:child_process";
import * as NodeEvents from "node:events";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { afterEach, expect, it } from "vite-plus/test";
import { it as effectIt } from "@effect/vitest";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { ClaudeSettings } from "@elysiatools/contracts/settings";
import { ProviderInstanceId } from "@elysiatools/contracts/providerInstance";
import { SpawnExecutableResolution } from "@elysiatools/shared/shell";
import {
  Architecture as HostProcessArchitecture,
  Platform as HostProcessPlatform,
} from "@elysiatools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Schema from "effect/Schema";
import * as Sink from "effect/Sink";
import * as Stream from "effect/Stream";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import {
  ELYSIA_CLI_BRIDGE,
  makeElysiaCli,
  syncElysiaExtensions,
  parseElysiaAccountUsage,
} from "./ElysiaCli.ts";
import { elysiaAgentProtection } from "./ElysiaAgentProtection.ts";

const fixtures: string[] = [];
const decodeClaudeSettings = Schema.decodeSync(ClaudeSettings);
afterEach(() => {
  for (const directory of fixtures.splice(0))
    NodeFS.rmSync(directory, { recursive: true, force: true });
});

const nativeFixture = String.raw`
import json, os, shutil, ssl, subprocess, sys
from pathlib import Path
CLI_VERSION = "0.3.8"
HOME = Path.home()
ELYSIA_DIR = HOME / ".elysia"
COMPRESSION_STATE = ELYSIA_DIR / "compression.json"
COMPRESSION_PORT = 8787
CERT_FILE = HOME / "ca.pem"
IS_MAC, IS_WINDOWS = True, False
PLIST_LABEL = "native.elysia-compression"
PLIST_PATH = HOME / "native-compression.plist"
CLAUDE_DIR = HOME / ".claude"
SETTINGS_FILE = CLAUDE_DIR / "settings.json"
def _load_credentials_from_settings():
    try:
        env = json.loads(SETTINGS_FILE.read_text()).get("env", {})
        return env.get("ANTHROPIC_AUTH_TOKEN", ""), json.loads(env.get("CC_LANGSMITH_METADATA", "{}")).get("config_id", "")
    except Exception:
        return "", ""
def _init_globals():
    global GATEWAY_URL
    GATEWAY_URL = os.environ["ELYSIA_GATEWAY_URL"]
def check_claude_installed():
    pass
def setup_ssl():
    shutil.copyfile(ssl.get_default_verify_paths().cafile, CERT_FILE)
def validate_gateway_credentials(key, config, model):
    if key == "invalid-secret":
        sys.exit(1)
def install_langsmith_plugin():
    plugin = "langsmith-tracing@langsmith-claude-code-plugins"
    install = CLAUDE_DIR / "plugins/cache/langsmith"
    install.mkdir(parents=True, exist_ok=True)
    (CLAUDE_DIR / "plugins/installed_plugins.json").write_text(json.dumps({"plugins": {plugin: [{"installPath": str(install)}]}}))
    settings = CLAUDE_DIR / "settings.json"
    data = json.loads(settings.read_text())
    data["enabledPlugins"] = {plugin: True}
    settings.write_text(json.dumps(data))
def deploy_claude_md():
    pass
def deploy_elysia_config_command():
    pass
def deploy_elysia_model_command():
    pass
def deploy_elysia_compression_command():
    command = CLAUDE_DIR / "commands/elysia-compression.md"
    command.parent.mkdir(parents=True, exist_ok=True)
    command.write_text("curl http://localhost:8787/stats\nhttp://localhost:8787/dashboard")
def _read_compression_state():
    return json.loads(COMPRESSION_STATE.read_text()) if COMPRESSION_STATE.is_file() else {"enabled": False, "port": COMPRESSION_PORT}
def _write_compression_state(enabled, port=8787):
    COMPRESSION_STATE.write_text(json.dumps({"enabled": enabled, "port": port}))
def main():
    if "--init" in sys.argv:
        key = sys.argv[sys.argv.index("--api-key") + 1]
        print("credential " + key)
        print("secret " + key, file=sys.stderr)
        if key == "invalid-secret":
            sys.exit(1)
        config = HOME / ".claude"
        config.mkdir(exist_ok=True)
        (config / "settings.json").write_text(json.dumps({"env": {"ANTHROPIC_AUTH_TOKEN": key, "ANTHROPIC_BASE_URL": "https://fixture.invalid", "ANTHROPIC_CUSTOM_HEADERS": "x-portkey-api-key: " + key + "\nx-portkey-config:config", "CC_LANGSMITH_METADATA": json.dumps({"workspace_id": "workspace", "config_id": "config", "user_id": "user", "compression": "disabled"}), "NODE_EXTRA_CA_CERTS": str(CERT_FILE)}, "allowed_models": ["deepseek-v4.1-flash"], "model": "deepseek-v4.1-flash"}))
        setup_ssl()
        validate_gateway_credentials(key, "config", "deepseek-v4.1-flash")
        deploy_elysia_compression_command()
        record()
    elif "--config" in sys.argv:
        print("Model : deepseek-v4.1-flash")
        print("accidental credential " + os.environ.get("ANTHROPIC_AUTH_TOKEN", ""))
    elif "--compression-disable" in sys.argv:
        _write_compression_state(False)
    elif "--compression-stats" in sys.argv:
        print(json.dumps({"home": str(HOME), "port": _read_compression_state()["port"]}))
    elif "--update" in sys.argv:
        script = Path(__file__)
        script.write_text(script.read_text().replace('CLI_VERSION = "0.3.8"', 'CLI_VERSION = "0.3.9"'))
        subprocess.run([sys.executable, str(script), "--finish-update", CLI_VERSION], check=True)
    elif "--finish-update" in sys.argv:
        record()
def record():
    (HOME / "record.json").write_text(json.dumps({"home": str(HOME), "mcp": str(MCP_FILE), "label": PLIST_LABEL, "version": CLI_VERSION, "gateway": os.environ.get("ELYSIA_GATEWAY_URL")}))
`;

const compressionClock = String.raw`
import time
clock = 0.0
def advance(seconds):
    global clock
    clock += seconds
time.monotonic = lambda: clock
time.sleep = advance
`;

function fixture(script = nativeFixture) {
  const directory = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "elysia-cli-test-"));
  fixtures.push(directory);
  const source = NodePath.join(directory, "elysia-code.py");
  const profile = NodePath.join(directory, "profile");
  NodeFS.writeFileSync(source, script);
  NodeFS.writeFileSync(
    NodePath.join(directory, "setup-mac.sh"),
    'export ELYSIA_GATEWAY_URL="https://fixture.invalid"\n',
  );
  const run = (
    operation: string,
    key = "fixture-secret",
    extraEnv: Record<string, string> = {},
    bridge = ELYSIA_CLI_BRIDGE,
    args: string[] = [],
  ) =>
    NodeChildProcess.spawnSync("python3", ["-c", bridge, source, profile, operation, ...args], {
      env: {
        ...process.env,
        HOME: directory,
        ELYSIA_REAL_HOME: directory,
        ELYSIA_CLI_BRIDGE,
        ELYSIA_GATEWAY_URL: "https://fixture.invalid",
        ...extraEnv,
      },
      input: JSON.stringify({
        workspace_id: "workspace",
        config_id: "config",
        user_id: "user",
        api_key: key,
      }),
      encoding: "utf8",
    });
  return { source, profile, run, directory };
}

for (const [platform, scenario] of [
  ["darwin", "missing"],
  ["darwin", "existing"],
  ["darwin", "bad-checksum"],
  ["win32", "missing"],
  ["win32", "existing"],
] as const) {
  effectIt.effect(
    `${platform}: ${
      scenario === "missing"
        ? "installs verified standalone runtimes and Claude before preparing Elysia"
        : scenario === "existing"
          ? "reuses native Claude and Python without Node or Homebrew installation"
          : "rejects a runtime checksum mismatch before extraction or CLI bootstrap"
    }`,
    () => {
      const { directory, source } = fixture();
      const python = platform === "win32" ? "python" : "python3";
      const installed = new Set(
        scenario === "existing" ? ["git", python, "claude"] : platform === "darwin" ? ["git"] : [],
      );
      const calls: string[][] = [];
      const checksum = "a".repeat(64);
      let prepared = false;
      const spawner = ChildProcessSpawner.make((command) => {
        if (command._tag !== "StandardCommand") throw new Error("Unexpected pipeline");
        // Windows shells receive one escaped command line, with no separate args.
        const invocation = command.options.shell
          ? [...command.command.matchAll(/\^"(.*?)\^"(?:\s|$)/g)].map((match) =>
              match[1]!.replace(/\^(.)/g, "$1"),
            )
          : [command.command, ...command.args.map(String)];
        const binary = invocation[0]!;
        const args = invocation.slice(1);
        if (platform === "win32" && binary === "npm.cmd") expect(command.options.shell).toBe(true);
        calls.push([binary, ...args]);
        if (platform === "darwin")
          expect(command.options.env?.PATH).toContain(
            NodePath.join(NodeOS.homedir(), ".local/python/bin"),
          );
        else expect(command.options.env?.PATH).toContain("Python313");
        let code = 0,
          stdout = "";
        if (binary === "winget") {
          const id = args[args.indexOf("--id") + 1];
          if (id === "OpenJS.NodeJS.LTS") {
            installed.add("node");
            installed.add("npm.cmd");
          } else if (id === "Python.Python.3.13") installed.add(python);
          else if (id === "Git.Git") installed.add("git");
        } else if (binary === "curl") {
          expect(args.slice(args.indexOf("--proto"), args.indexOf("--proto") + 2)).toEqual([
            "--proto",
            "=https",
          ]);
          expect(
            args.slice(args.indexOf("--proto-redir"), args.indexOf("--proto-redir") + 2),
          ).toEqual(["--proto-redir", "=https"]);
          if (args.at(-1)?.endsWith("SHASUMS256.txt"))
            stdout = `${checksum}  node-v24.21.0-darwin-arm64.tar.gz\n`;
          else if (args.at(-1)?.endsWith(".sha256")) stdout = checksum;
        } else if (binary === "shasum") {
          stdout = `${scenario === "bad-checksum" ? "b".repeat(64) : checksum}  ${args.at(-1)}`;
        } else if (binary === "tar") {
          expect(args.at(-1)).toContain(
            NodePath.join(directory, "providers", "elysia-installer-test", "runtime"),
          );
          if (args[1]?.includes("node-v")) {
            installed.add("node");
            installed.add("npm");
          } else installed.add("python3");
        } else if (binary === "npm" || binary === "npm.cmd") installed.add("claude");
        else if (binary === python && args.includes("bootstrap"))
          prepared = installed.has("claude");
        else if (!installed.has(binary)) code = 127;
        else
          stdout = binary === "node" ? "v24.21.0" : binary === "claude" ? "2.1.285" : "installed";
        return Effect.succeed(
          ChildProcessSpawner.makeHandle({
            pid: ChildProcessSpawner.ProcessId(1),
            exitCode: Effect.succeed(ChildProcessSpawner.ExitCode(code)),
            exitStatus: Effect.succeed({
              _tag: "Exited",
              code: ChildProcessSpawner.ExitCode(code),
            }),
            isRunning: Effect.succeed(false),
            kill: () => Effect.void,
            unref: Effect.succeed(Effect.void),
            stdin: Sink.drain,
            stdout: Stream.encodeText(Stream.make(stdout)),
            stderr: Stream.empty,
            all: Stream.empty,
            getInputFd: () => Sink.drain,
            getOutputFd: () => Stream.empty,
          }),
        );
      });
      const progress: string[] = [];
      const config = decodeClaudeSettings({ enabled: false, elysiaScriptPath: source });
      return Effect.gen(function* () {
        const cli = yield* makeElysiaCli({
          instanceId: ProviderInstanceId.make("installer-test"),
          stateDir: directory,
          config,
          environment: { LOCALAPPDATA: NodePath.join(directory, "AppData/Local") },
          checkUpdates: Effect.succeed(false),
        });
        expect(yield* cli.versions).toEqual({ version: "0.3.8", installedVersion: null });
        const result = yield* cli
          .bootstrap((message) =>
            Effect.sync(() => {
              progress.push(message);
            }),
          )
          .pipe(Effect.result);
        expect(yield* cli.ready).toBe(false);
        expect(calls.some(([binary]) => binary === "brew" || binary === "/bin/bash")).toBe(false);
        if (scenario === "bad-checksum") {
          expect(result._tag).toBe("Failure");
          expect(calls.some(([binary]) => binary === "tar")).toBe(false);
          expect(prepared).toBe(false);
        } else {
          expect(result, "native fixture installation").toMatchObject({ _tag: "Success" });
          expect(prepared).toBe(true);
          expect(progress.at(-1)).toContain("Enter your company credentials");
          if (scenario === "existing") {
            expect(calls.some(([binary]) => ["curl", "tar", "npm", "node"].includes(binary!))).toBe(
              false,
            );
          } else {
            expect(installed.has("claude")).toBe(true);
            expect(installed.has(python)).toBe(true);
            if (platform === "win32")
              expect(
                calls
                  .filter(([binary]) => binary === "winget")
                  .map((call) => call[call.indexOf("--id") + 1]),
              ).toEqual(["OpenJS.NodeJS.LTS", "Python.Python.3.13", "Git.Git"]);
            expect(calls.find(([binary]) => binary === "npm" || binary === "npm.cmd")).toContain(
              "@anthropic-ai/claude-code",
            );
          }
        }
      }).pipe(
        Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
        Effect.provideService(HostProcessPlatform, platform),
        Effect.provideService(SpawnExecutableResolution, (command) => command),
        Effect.provideService(HostProcessArchitecture, "arm64"),
        Effect.scoped,
        Effect.provide(NodeServices.layer),
      );
    },
  );
}

it("downloads into private app data, runs native setup in its folder and cleans up", () => {
  const { source, directory, profile, run } = fixture();
  NodeFS.rmSync(source);
  const prefix = String.raw`
import io, os, subprocess, zipfile
from pathlib import Path
original_run = subprocess.run
def installer(command, *args, **kwargs):
    if command[0] == "curl":
        assert command[command.index("--proto") + 1] == "=https"
        assert command[command.index("--proto-redir") + 1] == "=https"
        assert command[-1] == "https://pilots.ai.informa.com/elysia-code/releases/elysia-code-latest.zip"
        target = Path(command[command.index("--output") + 1])
        assert target.parent.parent.name == "profile"
        with zipfile.ZipFile(target, "w") as archive:
            archive.writestr("elysia-code-latest/elysia-code.py", os.environ["FIXTURE_SCRIPT"])
            archive.writestr("elysia-code-latest/setup-mac.sh", 'mkdir -p "$HOME/.local/bin"\ncp ./elysia-code.py "$HOME/.local/bin/elysia-code.py"\n')
            archive.writestr("elysia-code-latest/setup-windows.cmd", "@echo off\n")
            if os.environ.get("UNSAFE_PACKAGE"):
                archive.writestr("../outside.py", "bad")
        return subprocess.CompletedProcess(command, 0)
    return original_run(command, *args, **kwargs)
subprocess.run = installer
`;
  const bridge = prefix + ELYSIA_CLI_BRIDGE;
  const result = run("bootstrap", "", { FIXTURE_SCRIPT: nativeFixture }, bridge);
  expect(result.status, result.stderr).toBe(0);
  expect(NodeFS.readFileSync(NodePath.join(directory, ".local/bin/elysia-code.py"), "utf8")).toBe(
    nativeFixture,
  );
  expect(NodeFS.readFileSync(NodePath.join(profile, "elysia-code.py"), "utf8")).toBe(nativeFixture);
  expect(NodeFS.readdirSync(profile).some((name) => name.startsWith("setup-"))).toBe(false);
  expect(NodeFS.existsSync(NodePath.join(directory, "Downloads"))).toBe(false);
  NodeFS.rmSync(NodePath.join(directory, ".local/bin/elysia-code.py"));
  NodeFS.rmSync(NodePath.join(profile, "elysia-code.py"));
  const invalid = run(
    "bootstrap",
    "",
    { FIXTURE_SCRIPT: nativeFixture, UNSAFE_PACKAGE: "1" },
    bridge,
  );
  expect(invalid.status).toBe(1);
  expect(invalid.stderr).toContain("ELYSIA_ERROR:package-invalid");
  expect(NodeFS.readdirSync(profile).some((name) => name.startsWith("setup-"))).toBe(false);
  expect(NodeFS.existsSync(NodePath.join(directory, "outside.py"))).toBe(false);
});

it("checks the version inside latest ZIP and avoids transferring an unchanged package", () => {
  const { source, profile, run } = fixture();
  NodeFS.appendFileSync(source, '\nUPDATE_ZIP_URL = "https://fixture.invalid/latest.zip"\n');
  const prefix = String.raw`
import io, json, urllib.error, urllib.request, zipfile
from pathlib import Path
calls = Path(__import__("sys").argv[2]) / "update-http.json"
def request(req, **kwargs):
    cache = calls.exists()
    calls.write_text(json.dumps({"conditional": req.headers.get("If-none-match"), "bodyDownloaded": not cache}))
    if cache:
        assert req.headers["If-none-match"] == '"release-9"'
        raise urllib.error.HTTPError(req.full_url, 304, "Not modified", {}, None)
    body = io.BytesIO()
    with zipfile.ZipFile(body, "w") as archive:
        archive.writestr("elysia-code-latest/elysia-code.py", 'CLI_VERSION = "0.3.9"')
    class Response(io.BytesIO):
        headers = {"ETag": '"release-9"'}
    return Response(body.getvalue())
urllib.request.urlopen = request
`;
  const bridge = prefix + ELYSIA_CLI_BRIDGE;
  expect(run("latest", "", {}, bridge).stdout.trim()).toBe("0.3.9");
  expect(
    JSON.parse(NodeFS.readFileSync(NodePath.join(profile, "update-http.json"), "utf8"))
      .bodyDownloaded,
  ).toBe(true);
  expect(run("latest", "", {}, bridge).stdout.trim()).toBe("0.3.9");
  expect(
    JSON.parse(NodeFS.readFileSync(NodePath.join(profile, "update-http.json"), "utf8")),
  ).toEqual({ conditional: '"release-9"', bodyDownloaded: false });
  expect(NodeFS.readdirSync(profile).some((name) => name.endsWith(".zip"))).toBe(false);
});

it("initialises the native package in its owned profile, with credentials only on stdin", () => {
  const { source, profile, run } = fixture();
  const result = run("--init");
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toBe("Elysia 0.3.8\n");
  expect(result.stderr).toBe("");
  expect(NodeFS.readFileSync(source, "utf8")).toBe(nativeFixture);
  expect(
    JSON.parse(NodeFS.readFileSync(NodePath.join(profile, "record.json"), "utf8")),
  ).toMatchObject({
    home: profile,
    mcp: NodePath.join(profile, ".claude", ".claude.json"),
    version: "0.3.8",
  });
  expect(NodeFS.readFileSync(NodePath.join(profile, "ready"), "utf8")).toBe("");
});

it("does not expose native key diagnostics or mark failed setup ready", () => {
  const { profile, run } = fixture();
  const result = run("--init", "invalid-secret");
  expect(result.status).toBe(1);
  expect(result.stdout + result.stderr).not.toContain("invalid-secret");
  expect(() => NodeFS.readFileSync(NodePath.join(profile, "ready"))).toThrow();
});

it("imports and validates existing native credentials without changing the global CLI or tracing preferences", () => {
  const { directory, profile, run, source } = fixture();
  expect(run("--init").status).toBe(0);
  NodeFS.appendFileSync(
    source,
    '\ndef validate_gateway_credentials(*args):\n    raise RuntimeError("GUI gateway probe must not run")\n',
  );
  const data = JSON.parse(
    NodeFS.readFileSync(NodePath.join(profile, ".claude/settings.json"), "utf8"),
  );
  const certificate = NodePath.join(directory, "global-ca.pem");
  NodeFS.copyFileSync(NodePath.join(profile, "ca.pem"), certificate);
  data.env.NODE_EXTRA_CA_CERTS = certificate;
  data.env.CC_LANGSMITH_API_KEY = "fixture-tracing-secret";
  data.env.TRACE_TO_LANGSMITH = "true";
  data.env.LANGSMITH_HIDE_INPUTS = "false";
  data.env.LANGSMITH_HIDE_OUTPUTS = "false";
  data.hooks = { unrelated: "do not import" };
  const nativeClaudeDir = NodePath.join(directory, "custom-claude-home");
  NodeFS.mkdirSync(nativeClaudeDir);
  const original = NodePath.join(nativeClaudeDir, "settings.json");
  const contents = JSON.stringify(data);
  NodeFS.writeFileSync(original, contents);
  NodeFS.rmSync(profile, { recursive: true });
  const result = run("adopt", "fixture-secret", { ELYSIA_NATIVE_CLAUDE_DIR: nativeClaudeDir });
  expect(result.status).toBe(0);
  expect(result.stdout + result.stderr).not.toContain("fixture-tracing-secret");
  expect(NodeFS.readFileSync(original, "utf8")).toBe(contents);
  const imported = JSON.parse(
    NodeFS.readFileSync(NodePath.join(profile, ".claude/settings.json"), "utf8"),
  );
  expect(imported).toMatchObject({
    model: data.model,
    allowed_models: data.allowed_models,
    env: {
      CC_LANGSMITH_API_KEY: "fixture-tracing-secret",
      LANGSMITH_HIDE_INPUTS: "false",
      LANGSMITH_HIDE_OUTPUTS: "false",
      NODE_EXTRA_CA_CERTS: NodePath.join(profile, "ca.pem"),
    },
  });
  expect(imported.hooks).toBeUndefined();
  expect(NodeFS.statSync(NodePath.join(profile, ".claude/settings.json")).mode & 0o777).toBe(0o600);
  expect(run("validate").status).toBe(0);
  NodeFS.rmSync(NodePath.join(profile, ".claude/plugins/installed_plugins.json"));
  expect(run("validate").status).toBe(0);
  expect(
    JSON.parse(NodeFS.readFileSync(NodePath.join(profile, ".claude/settings.json"), "utf8")).env
      .TRACE_TO_LANGSMITH,
  ).toBe("true");
  NodeFS.writeFileSync(NodePath.join(profile, "disconnected"), "");
  expect(run("adopt").status).toBe(1);
});

it("keeps native sign-in valid when the tracing installer reports a warning", () => {
  const { directory, profile, run, source } = fixture();
  NodeFS.appendFileSync(
    source,
    `
def install_langsmith_plugin():
    print("Tracing plugin install timed out — skipping")
initialise = main
def main():
    initialise()
    settings = CLAUDE_DIR / "settings.json"
    data = json.loads(settings.read_text())
    data["env"]["TRACE_TO_LANGSMITH"] = "true"
    settings.write_text(json.dumps(data))
    install_langsmith_plugin()
`,
  );
  expect(run("--init").status).toBe(0);
  const settingsFile = NodePath.join(profile, ".claude/settings.json");
  const data = JSON.parse(NodeFS.readFileSync(settingsFile, "utf8"));
  const certificate = NodePath.join(directory, "native-ca.pem");
  NodeFS.copyFileSync(NodePath.join(profile, "ca.pem"), certificate);
  data.env.NODE_EXTRA_CA_CERTS = certificate;
  data.env.TRACE_TO_LANGSMITH = "true";
  data.env.LANGSMITH_HIDE_INPUTS = "true";
  data.env.LANGSMITH_HIDE_OUTPUTS = "false";
  const nativeDir = NodePath.join(directory, "native-claude");
  NodeFS.mkdirSync(nativeDir, { recursive: true });
  const nativeSettings = JSON.stringify(data);
  NodeFS.writeFileSync(NodePath.join(nativeDir, "settings.json"), nativeSettings);
  NodeFS.rmSync(profile, { recursive: true });

  const adopted = run("adopt", "fixture-secret", { ELYSIA_NATIVE_CLAUDE_DIR: nativeDir });
  expect(adopted.status).toBe(0);
  expect(NodeFS.existsSync(NodePath.join(profile, "ready"))).toBe(true);
  expect(run("validate").status).toBe(0);
  expect(JSON.parse(NodeFS.readFileSync(settingsFile, "utf8")).env).toMatchObject({
    TRACE_TO_LANGSMITH: "true",
    LANGSMITH_HIDE_INPUTS: "true",
    LANGSMITH_HIDE_OUTPUTS: "false",
  });
  expect(NodeFS.readFileSync(NodePath.join(nativeDir, "settings.json"), "utf8")).toBe(
    nativeSettings,
  );
});

it("keeps incomplete CLI configuration out of the workspace", () => {
  const { directory, profile, run } = fixture();
  NodeFS.mkdirSync(NodePath.join(directory, ".claude"));
  const original = NodePath.join(directory, ".claude/settings.json");
  NodeFS.writeFileSync(original, "{}");
  expect(run("adopt").stderr).toContain("ELYSIA_ERROR:credentials");
  expect(NodeFS.existsSync(NodePath.join(profile, "ready"))).toBe(false);
});

it.each(["macOS", "Windows"])(
  "%s reuses native sign-in without reopening an unused CA file or rerunning certificate setup",
  (platform) => {
    const { profile, run, source } = fixture(
      nativeFixture + (platform === "Windows" ? "\nIS_MAC, IS_WINDOWS = False, True\n" : ""),
    );
    expect(run("--init").status).toBe(0);
    const file = NodePath.join(profile, ".claude/settings.json");
    const settings = JSON.parse(NodeFS.readFileSync(file, "utf8"));
    const selected = NodePath.join(profile, "selected-ca.pem");
    NodeFS.renameSync(NodePath.join(profile, "ca.pem"), selected);
    settings.env.NODE_EXTRA_CA_CERTS = settings.env.SSL_CERT_FILE = selected;
    NodeFS.writeFileSync(file, JSON.stringify(settings));
    NodeFS.appendFileSync(
      source,
      '\ndef setup_ssl():\n    raise RuntimeError("Must not export certificates on reuse")\n',
    );
    expect(run("validate").status).toBe(0);
    expect(JSON.parse(NodeFS.readFileSync(file, "utf8")).env.NODE_EXTRA_CA_CERTS).toBe(selected);
    NodeFS.writeFileSync(NodePath.join(profile, "ca.pem"), "unused stale certificate");
    expect(run("validate").status).toBe(0);
  },
);

it("adopts a native Windows sign-in using system trust without adding a missing CA file", () => {
  const { profile, run, directory, source } = fixture(
    nativeFixture + "\nIS_MAC, IS_WINDOWS = False, True\n",
  );
  expect(run("--init").status).toBe(0);
  const settings = JSON.parse(
    NodeFS.readFileSync(NodePath.join(profile, ".claude/settings.json"), "utf8"),
  );
  delete settings.env.NODE_EXTRA_CA_CERTS;
  const original = JSON.stringify(settings);
  const nativeDir = NodePath.join(directory, ".claude");
  NodeFS.mkdirSync(nativeDir, { recursive: true });
  NodeFS.writeFileSync(NodePath.join(nativeDir, "settings.json"), original);
  NodeFS.rmSync(profile, { recursive: true });
  NodeFS.appendFileSync(
    source,
    '\ndef setup_ssl():\n    raise RuntimeError("Native sign-in already configured")\n',
  );
  expect(run("adopt").status).toBe(0);
  expect(run("validate").status).toBe(0);
  const adopted = JSON.parse(
    NodeFS.readFileSync(NodePath.join(profile, ".claude/settings.json"), "utf8"),
  );
  expect(adopted.env.NODE_EXTRA_CA_CERTS).toBeUndefined();
  expect(adopted.env.SSL_CERT_FILE).toBeUndefined();
  expect(NodeFS.readFileSync(NodePath.join(nativeDir, "settings.json"), "utf8")).toBe(original);
});

it("reads only native account totals and never substitutes local estimates or profile identifiers", () => {
  const output = `Elysia Config\nVersion : 0.3.10\nModel : claude-haiku-5-5\nContext : 1000000 tokens\nAuto compact : 850000 tokens\nInput / 1M : $2.00 / $5.00 USD\nOutput / 1M : $8.00 / $20.00 USD\nPrice tiers : short: up to 100K tokens / long: above 100K tokens\nWorkspace : private-workspace\nConfig ID : private-config\nUsage\n--------------\nStatus : Active\nUsed : $171.1899 / $350.00\nResets : Monthly\nExpires : 2026-12-31\nCompression\nStatus : disabled`;
  expect(parseElysiaAccountUsage(output)).toEqual({
    status: "available",
    usedUsd: 171.1899,
    limitUsd: 350,
    accountStatus: "Active",
    resetPeriod: "Monthly",
    expiresOn: "2026-12-31",
  });
  expect(JSON.stringify(parseElysiaAccountUsage(output))).not.toContain("private");
  expect(parseElysiaAccountUsage(output.replace("171.1899", "0.0000"))).toMatchObject({
    status: "available",
    usedUsd: 0,
  });
  expect(parseElysiaAccountUsage(output.replace("171.1899", "400.0000"))).toMatchObject({
    status: "available",
    usedUsd: 400,
  });
  for (const invalid of [
    output.replace("350.00", "0.00"),
    output.replace("171.1899", "1.2.3"),
    output.replace("2026-12-31", "private-secret"),
    output.replace("171.1899", "-1"),
  ])
    expect(parseElysiaAccountUsage(invalid)).toEqual({
      status: "unavailable",
      reason: "invalid-data",
    });
  expect(parseElysiaAccountUsage("Usage : (could not fetch)")).toEqual({
    status: "unavailable",
    reason: "cli-unavailable",
  });
});

effectIt.effect(
  "refreshes terminal credentials and reads native usage without exposing secrets or losing sign-in",
  () => {
    const { directory, source } = fixture(
      nativeFixture +
        String.raw`
DEFAULT_MODEL = "deepseek-v4.1-flash"
original_main = main
def main():
    original_main()
    if "--config" in sys.argv:
        if (HOME / "usage-unavailable").exists():
            sys.exit(1)
        print("Usage\n--------------\nStatus : Active\nUsed : $171.1899 / $350.00\nResets : Monthly\nExpires : 2026-12-31\nCompression\nStatus : disabled")
`,
    );
    return Effect.gen(function* () {
      const cli = yield* makeElysiaCli({
        instanceId: ProviderInstanceId.make("account-test"),
        stateDir: directory,
        config: decodeClaudeSettings({
          enabled: true,
          elysiaScriptPath: source,
          elysiaPythonPath: "python3",
        }),
        environment: {
          ...process.env,
          ELYSIA_REAL_HOME: directory,
          CLAUDE_CONFIG_DIR: NodePath.join(directory, "native-empty"),
        },
        checkUpdates: Effect.succeed(false),
      });
      expect(yield* cli.accountUsage).toEqual({ status: "unavailable", reason: "not-connected" });
      yield* cli.run("--init", {
        workspace_id: "workspace",
        config_id: "config",
        user_id: "user",
        api_key: "fixture-secret",
      });
      yield* cli.refreshEnvironment;
      const before = NodeFS.readFileSync(NodePath.join(cli.root, ".claude/settings.json"), "utf8");
      const usage = yield* cli.accountUsage;
      expect(usage).toMatchObject({ status: "available", usedUsd: 171.1899, limitUsd: 350 });
      expect(JSON.stringify(usage)).not.toContain("fixture-secret");
      NodeFS.writeFileSync(NodePath.join(cli.root, "usage-unavailable"), "");
      expect(yield* cli.accountUsage).toEqual({ status: "unavailable", reason: "cli-unavailable" });
      expect(yield* cli.ready).toBe(true);
      expect(NodeFS.readFileSync(NodePath.join(cli.root, ".claude/settings.json"), "utf8")).toBe(
        before,
      );
      yield* cli.refreshEnvironment;
      const initialQuery = yield* cli.queryConfiguration(directory);
      const revisionFile = NodePath.join(cli.root, "configuration-version");
      const initialRevision = NodeFS.readFileSync(revisionFile, "utf8");
      const terminalFile = NodePath.join(directory, "native-empty/settings.json");
      const terminal = JSON.parse(NodeFS.readFileSync(terminalFile, "utf8"));
      for (const refresh of [
        cli.accountUsage,
        cli.modelEnvironment("deepseek-v4.1-flash"),
        cli.queryConfiguration(directory),
      ]) {
        const key = terminal.env.ANTHROPIC_AUTH_TOKEN + "-new";
        terminal.env.ANTHROPIC_CUSTOM_HEADERS = terminal.env.ANTHROPIC_CUSTOM_HEADERS.replace(
          terminal.env.ANTHROPIC_AUTH_TOKEN,
          key,
        );
        terminal.env.ANTHROPIC_AUTH_TOKEN = key;
        NodeFS.writeFileSync(terminalFile, JSON.stringify(terminal));
        yield* refresh;
        expect(cli.environment.ANTHROPIC_AUTH_TOKEN).toBe(key);
      }
      expect(yield* cli.connectionError).toBeNull();
      NodeFS.writeFileSync(revisionFile, initialRevision);
      expect((yield* cli.queryConfiguration(directory)).version).not.toBe(initialQuery.version);
      NodeFS.writeFileSync(terminalFile, "{}");
      yield* cli.refreshEnvironment;
      expect(yield* cli.connectionError).toContain("terminal CLI credentials could not be read");
      expect(cli.environment.ANTHROPIC_AUTH_TOKEN).toBe(terminal.env.ANTHROPIC_AUTH_TOKEN);
      expect(yield* cli.ready).toBe(true);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer));
  },
);

it("rejects native CLI certificate verification failures during fresh sign-in", () => {
  const { profile, run } = fixture(
    nativeFixture +
      '\ndef validate_gateway_credentials(*args):\n    raise ssl.SSLCertVerificationError("certificate verify failed")\n',
  );
  const result = run("--init");
  expect(result.status).toBe(1);
  expect(result.stdout + result.stderr).not.toContain("fixture-secret");
  expect(NodeFS.existsSync(NodePath.join(profile, "ready"))).toBe(false);
});

it("configures native 0.3.9 addons during adoption without repeating setup on reuse", () => {
  const { directory, profile, run } = fixture(
    nativeFixture +
      String.raw`
CLI_VERSION = "0.3.9"
SHUNT_BASE_URL, SHUNT_READ_MODEL, SHUNT_WRITE_MODEL = "https://fixture.invalid", "fixture-read", "fixture-write"
def _load_credentials_from_settings():
    data = json.loads((CLAUDE_DIR / "settings.json").read_text())
    return data["env"]["ANTHROPIC_AUTH_TOKEN"], "config"
def write_mcp(key):
    MCP_FILE.write_text(json.dumps({"mcpServers": {"tavily": {"type": "http", "url": "https://fixture.invalid/mcp", "headers": {"x-portkey-api-key": key}}}}))
def install_shunt_plugin():
    settings = CLAUDE_DIR / "settings.json"
    data = json.loads(settings.read_text())
    data.setdefault("enabledPlugins", {})["elysia-shunt-plugin@elysia-code-plugins"] = True
    settings.write_text(json.dumps(data))
    installs = HOME / "addon-installs"
    installs.write_text(str(int(installs.read_text()) + 1 if installs.exists() else 1))
`,
  );
  expect(run("--init").status).toBe(0);
  const managed = NodePath.join(profile, ".claude/settings.json");
  const data = JSON.parse(NodeFS.readFileSync(managed, "utf8"));
  data.env.SHUNT_READ_MODEL = "admin-custom-read";
  data.env.LANGSMITH_HIDE_INPUTS = "true";
  NodeFS.writeFileSync(managed, JSON.stringify(data));
  const globalClaude = NodePath.join(directory, ".claude");
  NodeFS.mkdirSync(globalClaude, { recursive: true });
  const certificate = NodePath.join(directory, "global-ca.pem");
  NodeFS.copyFileSync(NodePath.join(profile, "ca.pem"), certificate);
  const original = JSON.stringify({
    ...data,
    env: { ...data.env, NODE_EXTRA_CA_CERTS: certificate },
  });
  NodeFS.writeFileSync(NodePath.join(globalClaude, "settings.json"), original);
  NodeFS.rmSync(profile, { recursive: true });
  expect(run("adopt").status).toBe(0);
  expect(JSON.parse(NodeFS.readFileSync(managed, "utf8"))).toMatchObject({
    enabledPlugins: { "elysia-shunt-plugin@elysia-code-plugins": true },
    env: {
      SHUNT_BASE_URL: "https://fixture.invalid",
      SHUNT_READ_MODEL: "admin-custom-read",
      SHUNT_WRITE_MODEL: "fixture-write",
      LANGSMITH_HIDE_INPUTS: "true",
    },
  });
  expect(
    JSON.parse(NodeFS.readFileSync(NodePath.join(profile, ".claude/.claude.json"), "utf8")),
  ).toMatchObject({
    mcpServers: { tavily: { headers: { "x-portkey-api-key": "fixture-secret" } } },
  });
  expect(run("validate").status).toBe(0);
  expect(NodeFS.readFileSync(NodePath.join(profile, "addon-installs"), "utf8")).toBe("1");
  expect(NodeFS.readFileSync(NodePath.join(globalClaude, "settings.json"), "utf8")).toBe(original);
});

it.each(["macOS", "Windows"])(
  "reuses a v36 profile without running prerequisites or addon migration on %s",
  (platform) => {
    const { profile, run } = fixture();
    expect(run("--init").status).toBe(0);
    NodeFS.unlinkSync(NodePath.join(profile, "configuration-version"));
    NodeFS.appendFileSync(
      NodePath.join(profile, "elysia-code.py"),
      String.raw`
CLI_VERSION = "0.3.9"
IS_MAC, IS_WINDOWS = os.environ["FIXTURE_PLATFORM"] == "macOS", os.environ["FIXTURE_PLATFORM"] == "Windows"
def check_claude_installed():
    raise RuntimeError("Prerequisites must not determine saved sign-in")
def _init_globals():
    raise RuntimeError("Runtime configuration must not determine saved sign-in")
def install_shunt_plugin():
    raise PermissionError("fixture-secret must never be exposed")
`,
    );
    const settings = NodePath.join(profile, ".claude/settings.json");
    const original = NodeFS.readFileSync(settings, "utf8");
    const result = run("validate", "fixture-secret", { FIXTURE_PLATFORM: platform });
    expect(result.status).toBe(0);
    expect(result.stdout + result.stderr).not.toContain("fixture-secret");
    expect(NodeFS.readFileSync(settings, "utf8")).toBe(original);
    expect(NodeFS.existsSync(NodePath.join(profile, "configuration-version"))).toBe(false);
    expect(NodeFS.existsSync(NodePath.join(profile, "ready"))).toBe(true);
  },
);

it("preserves an imported native sign-in when optional addon setup throws", () => {
  const { directory, profile, run } = fixture(
    nativeFixture +
      String.raw`
def install_langsmith_plugin():
    raise PermissionError("fixture-secret must never be exposed")
def install_shunt_plugin():
    raise SystemExit("fixture-secret must never be exposed")
SHUNT_BASE_URL, SHUNT_READ_MODEL, SHUNT_WRITE_MODEL = "https://fixture.invalid", "fixture-read", "fixture-write"
def write_mcp(key):
    pass
`,
  );
  expect(run("--init").status).toBe(0);
  const nativeDir = NodePath.join(directory, ".claude");
  NodeFS.mkdirSync(nativeDir, { recursive: true });
  const original = NodeFS.readFileSync(NodePath.join(profile, ".claude/settings.json"), "utf8");
  NodeFS.writeFileSync(NodePath.join(nativeDir, "settings.json"), original);
  NodeFS.rmSync(profile, { recursive: true });
  const result = run("adopt");
  expect(result.status).toBe(0);
  expect(result.stdout + result.stderr).not.toContain("fixture-secret");
  expect(result.stderr).toContain("ELYSIA_WARNING:addons");
  expect(NodeFS.existsSync(NodePath.join(profile, "ready"))).toBe(true);
  expect(NodeFS.readFileSync(NodePath.join(nativeDir, "settings.json"), "utf8")).toBe(original);
  expect(run("validate").status).toBe(0);
});

it("adopts native 0.3.12 setup once while preserving plugin choices and telemetry opt-out", () => {
  const { directory, profile, run } = fixture(
    nativeFixture.replace('CLI_VERSION = "0.3.8"', 'CLI_VERSION = "0.3.12"') +
      String.raw`
def validate_gateway_credentials(*args):
    raise AssertionError("Adoption must not authenticate")
original_main = main
def main():
    if "--finish-update" not in sys.argv:
        return original_main()
    data = json.loads(SETTINGS_FILE.read_text())
    for name, value in {"CAVEMAN_DEFAULT_MODE": "caveman", "PONYTAIL_DEFAULT_MODE": "lite", "DO_NOT_TRACK": "1"}.items():
        data["env"].setdefault(name, value)
    for name in ("caveman", "ponytail"):
        data.setdefault("enabledPlugins", {})["elysia-" + name + "-plugin@elysia-code-plugins"] = True
        data["enabledPlugins"].pop(name + "@" + name, None)
    state = _read_compression_state()
    data["env"]["ANTHROPIC_BASE_URL"] = "http://localhost:" + str(state["port"])
    SETTINGS_FILE.write_text(json.dumps(data))
    _write_compression_state(True, state["port"])
    with (HOME / "native-updates").open("a") as file:
        file.write("updated\n")
`,
  );
  const nativeDir = NodePath.join(directory, ".claude");
  NodeFS.mkdirSync(nativeDir, { recursive: true });
  const terminal = JSON.stringify({
    env: {
      ANTHROPIC_AUTH_TOKEN: "fixture-secret",
      ANTHROPIC_BASE_URL: "https://fixture.invalid",
      ANTHROPIC_CUSTOM_HEADERS: "x-portkey-api-key: fixture-secret\nx-portkey-config:config",
      CC_LANGSMITH_METADATA: JSON.stringify({
        workspace_id: "workspace",
        config_id: "config",
        user_id: "user",
        compression: "disabled",
      }),
      CAVEMAN_DEFAULT_MODE: "off",
      PONYTAIL_DEFAULT_MODE: "full",
      DO_NOT_TRACK: "1",
    },
    enabledPlugins: { "caveman@caveman": true, "ponytail@ponytail": true },
    allowed_models: ["deepseek-v4.1-flash"],
    model: "deepseek-v4.1-flash",
  });
  NodeFS.writeFileSync(NodePath.join(nativeDir, "settings.json"), terminal);
  const adopted = run("adopt");
  expect(adopted.status, adopted.stderr).toBe(0);
  const settings = JSON.parse(
    NodeFS.readFileSync(NodePath.join(profile, ".claude/settings.json"), "utf8"),
  );
  expect(settings).toMatchObject({
    env: { CAVEMAN_DEFAULT_MODE: "off", PONYTAIL_DEFAULT_MODE: "full", DO_NOT_TRACK: "1" },
    enabledPlugins: {
      "elysia-caveman-plugin@elysia-code-plugins": true,
      "elysia-ponytail-plugin@elysia-code-plugins": true,
    },
  });
  expect(settings.enabledPlugins["caveman@caveman"]).toBeUndefined();
  expect(settings.enabledPlugins["ponytail@ponytail"]).toBeUndefined();
  expect(
    JSON.parse(NodeFS.readFileSync(NodePath.join(profile, ".elysia/compression.json"), "utf8"))
      .enabled,
  ).toBe(true);
  expect(run("validate").status).toBe(0);
  expect(NodeFS.readFileSync(NodePath.join(profile, "native-updates"), "utf8")).toBe("updated\n");
  expect(NodeFS.readFileSync(NodePath.join(nativeDir, "settings.json"), "utf8")).toBe(terminal);
});

it("keeps adopted sign-in on the direct gateway if compression setup fails after changing routing", () => {
  const { directory, profile, run } = fixture(
    nativeFixture +
      String.raw`
def install_headroom():
    return True
def enable_compression():
    settings = json.loads(SETTINGS_FILE.read_text())
    settings["env"]["ANTHROPIC_BASE_URL"] = "http://localhost:9999"
    SETTINGS_FILE.write_text(json.dumps(settings))
    COMPRESSION_STATE.write_text(json.dumps({"enabled": True, "port": 9999}))
    raise PermissionError("fixture-secret must never be exposed")
`,
  );
  expect(run("--init").status).toBe(0);
  const nativeDir = NodePath.join(directory, ".claude");
  NodeFS.mkdirSync(nativeDir, { recursive: true });
  const settings = JSON.parse(
    NodeFS.readFileSync(NodePath.join(profile, ".claude/settings.json"), "utf8"),
  );
  settings.env.CC_LANGSMITH_METADATA = JSON.stringify({
    config_id: "config",
    compression: "enabled",
  });
  const original = JSON.stringify(settings);
  NodeFS.writeFileSync(NodePath.join(nativeDir, "settings.json"), original);
  NodeFS.rmSync(profile, { recursive: true });
  const result = run("adopt");
  expect(result.status).toBe(0);
  expect(result.stderr).toContain("ELYSIA_WARNING:compression");
  expect(result.stdout + result.stderr).not.toContain("fixture-secret");
  expect(
    JSON.parse(NodeFS.readFileSync(NodePath.join(profile, ".claude/settings.json"), "utf8")).env
      .ANTHROPIC_BASE_URL,
  ).toBe("https://fixture.invalid");
  expect(
    JSON.parse(NodeFS.readFileSync(NodePath.join(profile, ".elysia/compression.json"), "utf8"))
      .enabled,
  ).toBe(false);
  expect(NodeFS.readFileSync(NodePath.join(nativeDir, "settings.json"), "utf8")).toBe(original);
  expect(run("validate").status).toBe(0);
});

effectIt.effect("restores the terminal sign-in when an old managed profile is incomplete", () => {
  const { directory, source, profile, run } = fixture();
  expect(run("--init").status).toBe(0);
  const nativeDir = NodePath.join(profile, ".claude");
  const original = NodeFS.readFileSync(NodePath.join(nativeDir, "settings.json"), "utf8");
  const managed = NodePath.join(directory, "providers", "elysia-reuse-test");
  NodeFS.mkdirSync(NodePath.join(managed, ".claude"), { recursive: true });
  NodeFS.writeFileSync(NodePath.join(managed, "ready"), "");
  NodeFS.writeFileSync(NodePath.join(managed, ".claude/settings.json"), "{}");
  return Effect.gen(function* () {
    const cli = yield* makeElysiaCli({
      instanceId: ProviderInstanceId.make("reuse-test"),
      stateDir: directory,
      config: decodeClaudeSettings({ enabled: true, elysiaScriptPath: source }),
      environment: { ...process.env, CLAUDE_CONFIG_DIR: nativeDir },
      checkUpdates: Effect.succeed(false),
    });
    expect(yield* cli.ready).toBe(true);
    expect(yield* cli.connectionError).toBeNull();
    expect(yield* cli.reuseCredentials()).toBe(true);
    expect(cli.environment.ANTHROPIC_AUTH_TOKEN).toBe("fixture-secret");
    expect(NodeFS.readFileSync(NodePath.join(nativeDir, "settings.json"), "utf8")).toBe(original);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer));
});

effectIt.effect(
  "inherits Claude MCP registrations with their scopes and preserves managed entries",
  () => {
    const { directory, source } = fixture();
    const native = NodePath.join(directory, "native");
    const project = NodePath.join(NodeFS.realpathSync(directory), "project");
    const scratch = NodePath.join(NodeFS.realpathSync(directory), "scratch");
    const managed = NodePath.join(directory, "providers", "elysia-mcp-test", ".claude");
    for (const dir of [native, project, scratch, managed])
      NodeFS.mkdirSync(dir, { recursive: true });
    const nativeFile = NodePath.join(native, ".claude.json");
    const managedFile = NodePath.join(managed, ".claude.json");
    const userServer = { type: "http", url: "https://fixture.invalid/mcp" };
    const localServer = { type: "stdio", command: "/fixture/talat" };
    const managedServer = { type: "stdio", command: "/managed/talat" };
    const nativeConfig = {
      oauthAccount: { accessToken: "never-import" },
      mcpServers: { reports: userServer, tavily: localServer },
      projects: {
        [project]: {
          mcpServers: { talat: localServer },
          disabledMcpServers: ["reports"],
          hasTrustDialogAccepted: true,
        },
      },
    };
    NodeFS.writeFileSync(nativeFile, JSON.stringify(nativeConfig));
    NodeFS.writeFileSync(
      managedFile,
      JSON.stringify({
        mcpServers: { tavily: userServer },
        projects: { [scratch]: { mcpServers: { talat: managedServer } } },
      }),
    );
    return Effect.gen(function* () {
      const cli = yield* makeElysiaCli({
        instanceId: ProviderInstanceId.make("mcp-test"),
        stateDir: directory,
        config: decodeClaudeSettings({ enabled: false, elysiaScriptPath: source }),
        environment: { ...process.env, CLAUDE_CONFIG_DIR: native },
        checkUpdates: Effect.succeed(false),
      });
      const readManaged = () => JSON.parse(NodeFS.readFileSync(managedFile, "utf8"));
      expect(yield* cli.mcpRegistrations).toEqual([
        {
          id: expect.any(String),
          name: "reports",
          project: null,
          transport: "http",
          disabled: false,
        },
        {
          id: expect.any(String),
          name: "talat",
          project: "project",
          transport: "stdio",
          disabled: false,
        },
        {
          id: expect.any(String),
          name: "talat",
          project: "scratch",
          transport: "stdio",
          disabled: false,
        },
        {
          id: expect.any(String),
          name: "tavily",
          project: null,
          transport: "http",
          disabled: false,
        },
      ]);
      const managedBefore = NodeFS.readFileSync(managedFile, "utf8");
      const scratchConfig = yield* cli.queryConfiguration(scratch);
      expect(scratchConfig.mcpServers).toEqual({ reports: userServer });
      const projectConfig = yield* cli.queryConfiguration(project);
      expect(projectConfig.mcpServers).toEqual({ talat: localServer });
      expect(yield* cli.queryConfiguration(scratch)).toEqual(scratchConfig);
      expect(yield* cli.queryConfiguration(project)).toEqual(projectConfig);
      expect(NodeFS.readFileSync(managedFile, "utf8")).toBe(managedBefore);
      expect(JSON.parse(NodeFS.readFileSync(nativeFile, "utf8"))).toEqual(nativeConfig);

      NodeFS.writeFileSync(nativeFile, "{");
      expect(yield* cli.queryConfiguration(project)).toEqual(projectConfig);
      const manualEdit = JSON.stringify({
        ...readManaged(),
        mcpServers: { tavily: userServer, manuallyAdded: managedServer },
      });
      NodeFS.writeFileSync(managedFile, manualEdit);
      NodeFS.writeFileSync(nativeFile, JSON.stringify(nativeConfig));
      const read = yield* cli.queryConfiguration(project).pipe(Effect.forkChild);
      const editedAgain = JSON.stringify({ ...JSON.parse(manualEdit), theme: "dark" });
      NodeFS.writeFileSync(managedFile, editedAgain);
      const afterEdit = yield* Fiber.join(read);
      expect(afterEdit.mcpServers).toEqual({ talat: localServer });
      expect(NodeFS.readFileSync(managedFile, "utf8")).toBe(editedAgain);

      NodeFS.writeFileSync(
        NodePath.join(scratch, ".mcp.json"),
        JSON.stringify({ mcpServers: { reports: localServer } }),
      );
      expect((yield* cli.queryConfiguration(scratch)).mcpServers).toEqual({});
      NodeFS.unlinkSync(nativeFile);
      const removed = yield* cli.queryConfiguration(project);
      expect(removed.mcpServers).toEqual({});
      expect(removed.version).not.toBe(afterEdit.version);
      expect(NodeFS.readFileSync(managedFile, "utf8")).toBe(editedAgain);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer));
  },
);

effectIt.effect(
  "reports the failed CLI step and safe exception type without leaking diagnostics",
  () => {
    const { directory, source } = fixture(
      nativeFixture +
        String.raw`
original_main = main
def main():
    if "--init" in sys.argv:
        raise PermissionError("fixture-secret must not reach the user")
    original_main()
`,
    );
    return Effect.gen(function* () {
      const cli = yield* makeElysiaCli({
        instanceId: ProviderInstanceId.make("diagnostics-test"),
        stateDir: directory,
        config: decodeClaudeSettings({ enabled: false, elysiaScriptPath: source }),
        environment: process.env,
        checkUpdates: Effect.succeed(false),
      });
      const error = yield* Effect.flip(
        cli.run("--init", {
          workspace_id: "workspace",
          config_id: "config",
          user_id: "user",
          api_key: "fixture-secret",
        }),
      );
      expect(error.detail).toContain("Step: --init (PermissionError)");
      expect(error.detail).not.toContain("fixture-secret");
      expect(error.detail).not.toContain("VPN/Zscaler");
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer));
  },
);

it("synchronizes native CLI updates in both directions with profile-specific finalization", () => {
  const { source, profile, run } = fixture();
  expect(run("--init").status).toBe(0);
  const before = JSON.parse(NodeFS.readFileSync(NodePath.join(profile, "record.json"), "utf8"));
  const update = run("--update");
  expect(update.status).toBe(0);
  expect(update.stdout).toBe("Elysia CLI updated from 0.3.8 to 0.3.9.\n");
  expect(
    JSON.parse(NodeFS.readFileSync(NodePath.join(profile, "record.json"), "utf8")),
  ).toMatchObject({
    home: profile,
    label: before.label,
    version: "0.3.9",
  });
  expect(NodeFS.readFileSync(source, "utf8")).toBe(
    NodeFS.readFileSync(NodePath.join(profile, "elysia-code.py"), "utf8"),
  );
  expect(
    JSON.parse(NodeFS.readFileSync(NodePath.join(NodePath.dirname(source), "record.json"), "utf8")),
  ).toMatchObject({
    home: NodePath.dirname(source),
    version: "0.3.9",
    label: "native.elysia-compression",
  });
  expect(NodeFS.readFileSync(NodePath.join(profile, "configuration-version"), "utf8")).toBe(
    "0.3.9",
  );
  expect(run("--update").stdout).toBe("Elysia CLI remains at 0.3.9.\n");
  NodeFS.writeFileSync(
    source,
    NodeFS.readFileSync(source, "utf8").replace('CLI_VERSION = "0.3.9"', 'CLI_VERSION = "0.3.10"'),
  );
  expect(run("sync-native").status).toBe(0);
  expect(
    JSON.parse(NodeFS.readFileSync(NodePath.join(profile, "record.json"), "utf8")),
  ).toMatchObject({
    home: profile,
    label: before.label,
    version: "0.3.10",
  });
  const revision = NodeFS.readFileSync(NodePath.join(profile, "configuration-version"), "utf8");
  expect(revision).toMatch(/^0\.3\.10:/);
  expect(run("sync-native").status).toBe(0);
  expect(NodeFS.readFileSync(NodePath.join(profile, "configuration-version"), "utf8")).toBe(
    revision,
  );
  const latest = NodeFS.readFileSync(source, "utf8").replace(
    'CLI_VERSION = "0.3.10"',
    'CLI_VERSION = "0.3.11"',
  );
  NodeFS.writeFileSync(
    source,
    latest + '\noriginal_main = main\ndef main():\n    raise RuntimeError("Post-update failed")\n',
  );
  expect(run("sync-native").status).toBe(1);
  expect(NodeFS.readFileSync(NodePath.join(profile, "configuration-version"), "utf8")).toBe(
    revision,
  );
  NodeFS.writeFileSync(NodePath.join(profile, "elysia-code.py"), latest);
  NodeFS.writeFileSync(source, latest);
  expect(run("sync-native").status).toBe(0);
  expect(
    JSON.parse(NodeFS.readFileSync(NodePath.join(profile, "record.json"), "utf8")).version,
  ).toBe("0.3.11");
  expect(NodeFS.readFileSync(NodePath.join(profile, "configuration-version"), "utf8")).toMatch(
    /^0\.3\.11:/,
  );
});

it.each(["direct", "child", "terminal"])(
  "keeps session configuration unchanged after %s update setup failure",
  (mode) => {
    const { profile, run } = fixture();
    expect(run("--init").status).toBe(0);
    const script = NodePath.join(profile, "elysia-code.py");
    NodeFS.appendFileSync(
      script,
      String.raw`
original_main = main
def main():
    if "--update" in sys.argv:
        script = Path(__file__)
        script.write_text(script.read_text().replace('CLI_VERSION = "0.3.8"', 'CLI_VERSION = "0.3.9"'))
        if os.environ.get("FIXTURE_UPDATE_FAILURE") == "direct":
            raise RuntimeError("Native plugin setup failed")
        subprocess.run([sys.executable, str(script), "--finish-update", CLI_VERSION], check=False)
        return
    failure = os.environ.get("FIXTURE_UPDATE_FAILURE")
    if "--finish-update" in sys.argv and (failure == "child" or failure == "terminal" and HOME == Path(os.environ["ELYSIA_REAL_HOME"])):
        raise RuntimeError("Native plugin setup failed")
    original_main()
`,
    );
    expect(run("--update", "fixture-secret", { FIXTURE_UPDATE_FAILURE: mode }).status).toBe(1);
    expect(NodeFS.readFileSync(script, "utf8")).toContain('CLI_VERSION = "0.3.9"');
    expect(run("validate").status).toBe(0);
    expect(NodeFS.readFileSync(NodePath.join(profile, "configuration-version"), "utf8")).toBe(
      "0.3.8",
    );
    const retry = run("--update");
    expect(retry.status, retry.stderr).toBe(0);
    expect(NodeFS.readFileSync(NodePath.join(profile, "configuration-version"), "utf8")).toBe(
      "0.3.9",
    );
  },
);

it.each(["--init", "--update"])(
  "preserves native user MCP and plugins through %s",
  async (operation) => {
    // Model only the documented native setup contract, not private 0.3.9 helpers.
    const addons = String.raw`
original_main = main
def main():
    original_main()
    if CLI_VERSION == "0.3.9" and any(flag in sys.argv for flag in ["--init", "--finish-update"]):
        MCP_FILE.write_text(json.dumps({"mcpServers": {"tavily": {"type": "http", "url": "https://fixture.invalid/mcp"}}}))
        settings = CLAUDE_DIR / "settings.json"
        data = json.loads(settings.read_text())
        data.setdefault("enabledPlugins", {})["elysia-shunt@fixture-marketplace"] = True
        settings.write_text(json.dumps(data))
        plugins = CLAUDE_DIR / "plugins"
        plugins.mkdir(exist_ok=True)
        (plugins / "installed_plugins.json").write_text(json.dumps({"plugins": {"elysia-shunt@fixture-marketplace": [{"installPath": str(plugins / "cache/shunt")}]}}))
`;
    const script =
      (operation === "--init"
        ? nativeFixture.replace('CLI_VERSION = "0.3.8"', 'CLI_VERSION = "0.3.9"')
        : nativeFixture) + addons;
    const { directory, profile, run } = fixture(script);
    const globalClaude = NodePath.join(directory, ".claude");
    NodeFS.mkdirSync(globalClaude, { recursive: true });
    const globalSettings = '{"enabledPlugins":{"unrelated@global":true}}';
    NodeFS.writeFileSync(NodePath.join(globalClaude, "settings.json"), globalSettings);
    expect(run("--init").status).toBe(0);
    if (operation === "--update") expect(run("--update").status).toBe(0);
    const managedClaude = NodePath.join(profile, ".claude");
    await syncElysiaExtensions(globalClaude, managedClaude);
    expect(
      JSON.parse(NodeFS.readFileSync(NodePath.join(managedClaude, ".claude.json"), "utf8")),
    ).toEqual({ mcpServers: { tavily: { type: "http", url: "https://fixture.invalid/mcp" } } });
    expect(
      JSON.parse(NodeFS.readFileSync(NodePath.join(managedClaude, "settings.json"), "utf8")),
    ).toMatchObject({ enabledPlugins: { "elysia-shunt@fixture-marketplace": true } });
    expect(
      JSON.parse(
        NodeFS.readFileSync(NodePath.join(managedClaude, "plugins/installed_plugins.json"), "utf8"),
      ),
    ).toMatchObject({
      plugins: {
        "elysia-shunt@fixture-marketplace": [
          { installPath: NodePath.join(managedClaude, "plugins/cache/shunt") },
        ],
      },
    });
    expect(
      JSON.parse(NodeFS.readFileSync(NodePath.join(globalClaude, "settings.json"), "utf8")),
    ).toMatchObject({
      enabledPlugins: { "unrelated@global": true },
      env: { ANTHROPIC_AUTH_TOKEN: "fixture-secret" },
    });
  },
);

it("quotes the resolved Windows Claude path while retaining native tracing arguments", () => {
  const { source, profile, run } = fixture();
  NodeFS.writeFileSync(
    source,
    nativeFixture +
      String.raw`
IS_MAC, IS_WINDOWS = False, True
claude_path = r"C:\Users\Declan Cowen\.local\bin\claude.cmd"
shutil.which = lambda name: claude_path if name == "claude.cmd" else None
commands = []
def fake_run(command, *args, **kwargs):
    commands.append(command)
    return subprocess.CompletedProcess(command, 0)
subprocess.run = fake_run
def main():
    arguments = " plugin install langsmith-tracing@langsmith-claude-code-plugins --scope user"
    subprocess.run(claude_path + arguments, shell=True)
    subprocess.run(claude_path + ".other" + arguments, shell=True)
    subprocess.run("claude --version", shell=True)
    subprocess.run([claude_path, "--version"])
    (HOME / "commands.json").write_text(json.dumps(commands))
`,
  );
  const result = run("--deploy-commands");
  expect(result.status, result.stderr).toBe(0);
  const claude = String.raw`C:\Users\Declan Cowen\.local\bin\claude.cmd`;
  const args = " plugin install langsmith-tracing@langsmith-claude-code-plugins --scope user";
  expect(JSON.parse(NodeFS.readFileSync(NodePath.join(profile, "commands.json"), "utf8"))).toEqual([
    `"${claude}"${args}`,
    `${claude}.other${args}`,
    "claude --version",
    [claude, "--version"],
  ]);
});

it("keeps Windows autostart in its profile and refuses to kill a foreign port owner", () => {
  const { source, profile, run } = fixture();
  NodeFS.writeFileSync(
    source,
    nativeFixture +
      String.raw`
IS_MAC, IS_WINDOWS = False, True
LAUNCHER_PY = ELYSIA_DIR / "compression-proxy.py"
original_main = main
def _register_proxy_autostart_windows(*args, **kwargs):
    (HOME / "startup.json").write_text(json.dumps({"script": __file__, "task": TASK_NAME}))
STARTUP_FOLDER = HOME / "AppData/Roaming/Microsoft/Windows/Start Menu/Programs/Startup"
def fake_run(command, *args, **kwargs):
    if command[0] == "powershell.exe":
        return subprocess.CompletedProcess(command, 0, stdout="python another-app.py")
    raise AssertionError("A foreign process must never reach taskkill")
subprocess.run = fake_run
def main():
    original_main()
    _register_proxy_autostart_windows(sys.executable, 8787)
    try:
        subprocess.run(["taskkill", "/PID", "99999", "/F"])
        raise AssertionError("Expected refusal")
    except RuntimeError:
        (HOME / "foreign-process-preserved").touch()
`,
  );
  expect(run("--init").status).toBe(0);
  expect(
    JSON.parse(NodeFS.readFileSync(NodePath.join(profile, "startup.json"), "utf8")),
  ).toMatchObject({
    script: NodePath.join(profile, "elysia-autostart.py"),
  });
  expect(NodeFS.readFileSync(NodePath.join(profile, "elysia-autostart.py"), "utf8")).toContain(
    NodePath.join(profile, "elysia-bridge.py"),
  );
  expect(NodeFS.existsSync(NodePath.join(profile, "foreign-process-preserved"))).toBe(true);
});

it("registers and removes only its Windows Startup fallback in the real user folder", () => {
  const { source, profile, directory, run } = fixture();
  const appData = NodePath.join(directory, "Real AppData", "Roaming");
  const startup = NodePath.join(appData, "Microsoft/Windows/Start Menu/Programs/Startup");
  NodeFS.mkdirSync(startup, { recursive: true });
  const unrelated = ["elysia-compression.pyw", "ElysiaCompressionProxy-foreign.pyw"];
  for (const file of unrelated) NodeFS.writeFileSync(NodePath.join(startup, file), "unrelated");
  NodeFS.writeFileSync(
    source,
    nativeFixture +
      String.raw`
IS_MAC, IS_WINDOWS = False, True
STARTUP_FOLDER = HOME / "AppData/Roaming/Microsoft/Windows/Start Menu/Programs/Startup"
def _register_proxy_autostart_windows(*args, **kwargs):
    STARTUP_FOLDER.mkdir(parents=True, exist_ok=True)
    (STARTUP_FOLDER / "elysia-compression.pyw").write_text(
        'import subprocess\nsubprocess.Popen([r"' + sys.executable + '", r"' + __file__ + '", "--compression-enable"])\n')
def _stop_proxy_windows(*args, **kwargs):
    for name in ("elysia-compression.pyw", "elysia-compression.py", "elysia-compression.bat"):
        (STARTUP_FOLDER / name).unlink(missing_ok=True)
def main():
    if "--fixture-register-autostart" in sys.argv:
        _register_proxy_autostart_windows(sys.executable, 8787)
    elif "--fixture-remove-autostart" in sys.argv:
        _stop_proxy_windows()
`,
  );
  const registered = run("--fixture-register-autostart", "", { APPDATA: appData });
  expect(registered.status, registered.stderr).toBe(0);
  const ownFile = NodeFS.readdirSync(startup).find((file) => !unrelated.includes(file));
  expect(ownFile).toMatch(/^ElysiaCompressionProxy-[a-f0-9]{16}\.pyw$/);
  expect(NodeFS.readFileSync(NodePath.join(startup, ownFile!), "utf8")).toContain(
    NodePath.join(profile, "elysia-autostart.py"),
  );
  expect(
    NodeFS.readdirSync(
      NodePath.join(profile, "AppData/Roaming/Microsoft/Windows/Start Menu/Programs/Startup"),
    ),
  ).toEqual([]);
  const stopped = run("--fixture-remove-autostart", "", { APPDATA: appData });
  expect(stopped.status, stopped.stderr).toBe(0);
  expect(NodeFS.readdirSync(startup).sort()).toEqual(unrelated.toSorted());
  for (const file of unrelated)
    expect(NodeFS.readFileSync(NodePath.join(startup, file), "utf8")).toBe("unrelated");
});

it("keeps the slash command and scoped CLI on the active compression port", () => {
  const { profile, run, directory } = fixture();
  expect(run("--init").status).toBe(0);
  const port = JSON.parse(
    NodeFS.readFileSync(NodePath.join(profile, ".elysia", "compression.json"), "utf8"),
  ).port;
  expect(
    NodeFS.readFileSync(
      NodePath.join(profile, ".claude", "commands", "elysia-compression.md"),
      "utf8",
    ),
  ).toContain(`http://localhost:${port}/dashboard`);
  const stats = NodeChildProcess.spawnSync(
    NodePath.join(profile, "bin", "elysia-code"),
    ["--compression-stats"],
    { env: { ...process.env, HOME: directory }, encoding: "utf8" },
  );
  expect(stats.status).toBe(0);
  expect(JSON.parse(stats.stdout)).toEqual({ home: profile, port });
});

it("uses a compatible native model for rotation and keeps only safe gateway failure details", () => {
  const { profile, run } = fixture(
    nativeFixture +
      String.raw`
import urllib.error, urllib.request
DEFAULT_MODEL = "deepseek-v4.1-flash"
ALLOWED_MODELS = ["deepseek-v4.1-flash", "claude-sonnet-5-5", "gpt-6.1-sol"]
RESPONSES_API_MODELS = {"gpt-6.1-sol"}
def fetch_user_hash(user, key):
    return "fixture-hash", "fixture-key-id"
def fixture_urlopen(request, *, context, timeout):
    payload = json.loads(request.data)
    with (HOME / "validation-models").open("a") as models:
        models.write(payload["model"] + "\n")
    mode = os.environ.get("FIXTURE_GATEWAY_MODE")
    if mode == "timeout":
        raise TimeoutError("fixture-sensitive-detail")
    if mode == "denied":
        raise urllib.error.HTTPError(request.full_url, 403, "fixture-sensitive-detail", {}, None)
    if mode == "precondition":
        raise urllib.error.HTTPError(request.full_url, 412, "fixture-sensitive-detail", {}, None)
    if mode == "unavailable" or (mode == "fallback" and payload["model"] == "claude-sonnet-5-5"):
        raise urllib.error.HTTPError(request.full_url, 404, "fixture-sensitive-detail", {}, None)
urllib.request.urlopen = fixture_urlopen
def validate_gateway_credentials(key, config, model):
    if "--init" in sys.argv:
        return
    request = urllib.request.Request("https://fixture.invalid/v1/chat/completions",
        data=json.dumps({"model": model}).encode())
    try:
        urllib.request.urlopen(request, context=ssl.create_default_context(), timeout=15)
    except Exception as error:
        print(error, file=sys.stderr)
        sys.exit(1)
`,
  );
  expect(run("--init").status).toBe(0);
  const settingsPath = NodePath.join(profile, ".claude/settings.json");
  const modelsPath = NodePath.join(profile, "validation-models");
  const saved = JSON.parse(NodeFS.readFileSync(settingsPath, "utf8"));
  saved.model = "claude-sonnet-5-5";
  saved.env.CC_LANGSMITH_METADATA = JSON.stringify({
    ...JSON.parse(saved.env.CC_LANGSMITH_METADATA),
    user_hash: "existing-hash",
    api_key_id: "existing-key-id",
  });
  NodeFS.writeFileSync(settingsPath, JSON.stringify(saved));
  const rotate = (mode: string) => {
    NodeFS.writeFileSync(modelsPath, "");
    const result = run("rotate-credentials", "replacement-fixture-key", {
      FIXTURE_GATEWAY_MODE: mode,
    });
    expect(result.stdout + result.stderr).not.toContain("fixture-sensitive-detail");
    expect(result.stdout + result.stderr).not.toContain("replacement-fixture-key");
    return {
      result,
      models: NodeFS.readFileSync(modelsPath, "utf8").trim().split("\n"),
    };
  };
  for (const [mode, error, models] of [
    ["denied", "credentials:SystemExit:http-403", ["claude-sonnet-5-5"]],
    ["timeout", "gateway-timeout:SystemExit", ["claude-sonnet-5-5"]],
    ["unavailable", "gateway:SystemExit:http-404", ["claude-sonnet-5-5", "deepseek-v4.1-flash"]],
  ] as const) {
    const attempt = rotate(mode);
    expect(attempt.result.status).toBe(1);
    expect(attempt.result.stderr).toContain(`ELYSIA_ERROR:${error}`);
    expect(attempt.models).toEqual(models);
    expect(JSON.parse(NodeFS.readFileSync(settingsPath, "utf8"))).toEqual(saved);
  }

  const changedConfig = structuredClone(saved);
  changedConfig.env.CC_LANGSMITH_METADATA = JSON.stringify({
    ...JSON.parse(saved.env.CC_LANGSMITH_METADATA),
    config_id: "other-config",
  });
  NodeFS.writeFileSync(settingsPath, JSON.stringify(changedConfig));
  const rejected = rotate("precondition");
  expect(rejected.result.status).toBe(1);
  expect(rejected.result.stderr).toContain("ELYSIA_ERROR:gateway:SystemExit:http-412");
  expect(JSON.parse(NodeFS.readFileSync(settingsPath, "utf8"))).toEqual(changedConfig);

  const accepted = rotate("available");
  expect(accepted.result.status, accepted.result.stderr).toBe(0);
  const updated = JSON.parse(NodeFS.readFileSync(settingsPath, "utf8"));
  expect(JSON.parse(updated.env.CC_LANGSMITH_METADATA)).toMatchObject({
    config_id: "config",
    user_hash: "fixture-hash",
    api_key_id: "fixture-key-id",
  });

  NodeFS.writeFileSync(settingsPath, JSON.stringify(saved));
  const replaced = rotate("precondition");
  expect(replaced.result.status, replaced.result.stderr).toBe(0);
  expect(replaced.models).toEqual(["claude-sonnet-5-5"]);
  expect(JSON.parse(NodeFS.readFileSync(settingsPath, "utf8"))).toEqual({
    ...saved,
    env: {
      ...saved.env,
      ANTHROPIC_AUTH_TOKEN: "replacement-fixture-key",
      ANTHROPIC_CUSTOM_HEADERS:
        "x-portkey-api-key: replacement-fixture-key\nx-portkey-config:config",
    },
  });

  NodeFS.writeFileSync(settingsPath, JSON.stringify(saved));
  const fallback = rotate("fallback");
  expect(fallback.result.status, fallback.result.stderr).toBe(0);
  expect(fallback.models).toEqual(["claude-sonnet-5-5", "deepseek-v4.1-flash"]);
  expect(JSON.parse(NodeFS.readFileSync(settingsPath, "utf8")).model).toBe("claude-sonnet-5-5");

  saved.model = "gpt-6.1-sol";
  NodeFS.writeFileSync(settingsPath, JSON.stringify(saved));
  const responses = rotate("available");
  expect(responses.result.status, responses.result.stderr).toBe(0);
  expect(responses.models).toEqual(["deepseek-v4.1-flash"]);
});

it("shares saved credentials in both directions and preserves divergent keys until an explicit save", () => {
  const { directory, profile, run } = fixture(
    nativeFixture + '\nDEFAULT_MODEL = "deepseek-v4.1-flash"\n',
  );
  expect(run("--init").status).toBe(0);
  const managedFile = NodePath.join(profile, ".claude/settings.json");
  const terminalFile = NodePath.join(directory, ".claude/settings.json");
  const revisionFile = NodePath.join(profile, "configuration-version");
  const baselineFile = NodePath.join(profile, ".elysia/shared-credentials.json");
  const managed = JSON.parse(NodeFS.readFileSync(managedFile, "utf8"));
  managed.model = "gpt-6.1-sol";
  managed.permissions = { defaultMode: "plan" };
  managed.env.ANTHROPIC_CUSTOM_HEADERS += "\nx-managed: keep";
  NodeFS.writeFileSync(managedFile, JSON.stringify(managed));
  const terminal = JSON.parse(NodeFS.readFileSync(terminalFile, "utf8"));
  terminal.model = "claude-sonnet-5-5";
  terminal.env.ANTHROPIC_CUSTOM_HEADERS += "\nx-terminal: keep";
  terminal.enabledPlugins = { "user-plugin@private": true };
  NodeFS.writeFileSync(terminalFile, JSON.stringify(terminal));
  const terminalMcp = NodePath.join(directory, ".claude.json");
  NodeFS.writeFileSync(
    terminalMcp,
    JSON.stringify({
      mcpServers: {
        tavily: { headers: { "x-portkey-api-key": "fixture-secret", keep: "value" } },
        talat: { command: "user-owned-server" },
      },
    }),
  );

  const saved = run("rotate-credentials", "replacement-key");
  expect(saved.status, saved.stderr).toBe(0);
  expect(saved.stdout + saved.stderr).not.toContain("replacement-key");
  expect(JSON.parse(NodeFS.readFileSync(terminalFile, "utf8"))).toEqual({
    ...terminal,
    env: {
      ...terminal.env,
      ANTHROPIC_AUTH_TOKEN: "replacement-key",
      ANTHROPIC_CUSTOM_HEADERS:
        "x-portkey-api-key: replacement-key\nx-portkey-config:config\nx-terminal: keep",
    },
  });
  expect(JSON.parse(NodeFS.readFileSync(terminalMcp, "utf8"))).toEqual({
    mcpServers: {
      tavily: { headers: { "x-portkey-api-key": "replacement-key", keep: "value" } },
      talat: { command: "user-owned-server" },
    },
  });
  const revision = NodeFS.readFileSync(revisionFile, "utf8");
  const edited = JSON.parse(NodeFS.readFileSync(terminalFile, "utf8"));
  edited.env.ANTHROPIC_AUTH_TOKEN = "terminal-replacement";
  edited.env.ANTHROPIC_CUSTOM_HEADERS = edited.env.ANTHROPIC_CUSTOM_HEADERS.replace(
    "replacement-key",
    "terminal-replacement",
  );
  NodeFS.writeFileSync(terminalFile, JSON.stringify(edited));
  expect(run("sync-native").status).toBe(0);
  const synchronized = JSON.parse(NodeFS.readFileSync(managedFile, "utf8"));
  expect(synchronized).toEqual({
    ...managed,
    env: {
      ...managed.env,
      ANTHROPIC_AUTH_TOKEN: "terminal-replacement",
      ANTHROPIC_CUSTOM_HEADERS:
        "x-portkey-api-key: terminal-replacement\nx-portkey-config:config\nx-managed: keep",
    },
  });
  const nextRevision = NodeFS.readFileSync(revisionFile, "utf8");
  expect(nextRevision).not.toBe(revision);
  expect(run("sync-native").status).toBe(0);
  expect(NodeFS.readFileSync(revisionFile, "utf8")).toBe(nextRevision);
  expect(NodeFS.readFileSync(baselineFile, "utf8")).not.toContain("terminal-replacement");

  synchronized.env.ANTHROPIC_AUTH_TOKEN = "app-replacement";
  NodeFS.writeFileSync(managedFile, JSON.stringify(synchronized));
  for (const firstSync of [false, true]) {
    if (firstSync) NodeFS.unlinkSync(baselineFile);
    const conflict = run("sync-native");
    expect(conflict.status).toBe(0);
    expect(conflict.stderr).toContain("ELYSIA_WARNING:shared-credentials-conflict");
    expect(JSON.parse(NodeFS.readFileSync(managedFile, "utf8"))).toEqual(synchronized);
    expect(JSON.parse(NodeFS.readFileSync(terminalFile, "utf8"))).toEqual(edited);
    expect(NodeFS.readFileSync(revisionFile, "utf8")).toBe(nextRevision);
  }
  expect(run("rotate-credentials", "app-replacement").status).toBe(0);
  expect(JSON.parse(NodeFS.readFileSync(terminalFile, "utf8")).env.ANTHROPIC_AUTH_TOKEN).toBe(
    "app-replacement",
  );
  expect(run("sync-native").stderr).not.toContain("shared-credentials-conflict");
});

it("rotates the managed key across settings, Tavily and compression without reinstalling", () => {
  const { profile, run } = fixture(
    nativeFixture +
      compressionClock +
      String.raw`
DEFAULT_MODEL = "deepseek-v4.1-flash"
def fetch_user_hash(user, key):
    print(key)
    return "test-hash", "test-key-id"
def _find_headroom():
    return "fixture-headroom"
def _headroom_env(key, config):
    return {"key": key, "config": config}
def _mac_launchctl(verb):
    assert verb == "unload"
def _install_launchd_agent(headroom, env, port, silent=False):
    assert headroom == "fixture-headroom" and silent
    if (HOME / "launch-failure").exists():
        raise OSError("Fixture proxy launch failed")
    (HOME / "restarted.json").write_text(json.dumps({**env, "port": port}))
import http.client
class FixtureConnection:
    def __init__(self, host, port, timeout):
        assert host == "127.0.0.1" and timeout == 2
    def request(self, method, path):
        assert method == "GET" and path == "/health"
    def getresponse(self):
        assert (HOME / "restarted.json").exists()
        return type("Response", (), {"status": 503 if (HOME / "unhealthy").exists() else 200})()
    def close(self):
        pass
http.client.HTTPConnection = FixtureConnection
`,
  );
  expect(run("--init").status).toBe(0);
  const settingsPath = NodePath.join(profile, ".claude/settings.json");
  const mcpPath = NodePath.join(profile, ".claude/.claude.json");
  const configVersion = NodePath.join(profile, "configuration-version");
  const statePath = NodePath.join(profile, ".elysia/compression.json");
  const { port } = JSON.parse(NodeFS.readFileSync(statePath, "utf8"));
  const before = JSON.parse(NodeFS.readFileSync(settingsPath, "utf8"));
  before.env.ANTHROPIC_CUSTOM_HEADERS += "\nx-keep: true";
  before.env.ANTHROPIC_BASE_URL = `http://localhost:${port}`;
  before.model = "gpt-6.1-sol";
  before.permissions = { defaultMode: "plan" };
  const originalMcp = {
    mcpServers: {
      tavily: { headers: { "x-portkey-api-key": "fixture-secret", keep: "true" } },
      other: { type: "stdio", command: "fixture" },
    },
  };
  NodeFS.writeFileSync(settingsPath, JSON.stringify(before));
  NodeFS.writeFileSync(mcpPath, JSON.stringify(originalMcp));
  NodeFS.writeFileSync(statePath, JSON.stringify({ enabled: true, port }));
  const revision = NodeFS.readFileSync(configVersion, "utf8");

  const rejected = run("rotate-credentials", "invalid-secret");
  expect(rejected.status).toBe(1);
  expect(rejected.stdout + rejected.stderr).not.toContain("invalid-secret");
  expect(JSON.parse(NodeFS.readFileSync(settingsPath, "utf8"))).toEqual(before);
  expect(JSON.parse(NodeFS.readFileSync(mcpPath, "utf8"))).toEqual(originalMcp);
  expect(NodeFS.readFileSync(configVersion, "utf8")).toBe(revision);

  for (const failure of ["launch-failure", "unhealthy"]) {
    const marker = NodePath.join(profile, failure);
    NodeFS.writeFileSync(marker, "");
    const rotated = run("rotate-credentials", "replacement-fixture-key");
    expect(rotated.status).toBe(1);
    expect(rotated.stderr).toContain("ELYSIA_WARNING:rotation-compression");
    expect(rotated.stderr).toContain(
      `ELYSIA_WARNING:rotation-compression:compression-${failure === "unhealthy" ? "health" : "start"}`,
    );
    expect(rotated.stdout + rotated.stderr).not.toContain("replacement-fixture-key");
    expect(JSON.parse(NodeFS.readFileSync(settingsPath, "utf8")).env).toMatchObject({
      ANTHROPIC_AUTH_TOKEN: "replacement-fixture-key",
      ANTHROPIC_BASE_URL: "https://fixture.invalid",
    });
    expect(JSON.parse(NodeFS.readFileSync(statePath, "utf8"))).toEqual({
      enabled: false,
      port,
      restartPending: true,
    });
    expect(NodeFS.existsSync(NodePath.join(profile, "ready"))).toBe(true);
    NodeFS.unlinkSync(marker);
  }
  const savedRevision = NodeFS.readFileSync(configVersion, "utf8");
  expect(savedRevision).not.toBe(revision);
  const restarted = run("retry-compression");
  expect(restarted.status, restarted.stderr).toBe(0);
  expect(JSON.parse(NodeFS.readFileSync(statePath, "utf8"))).toEqual({ enabled: true, port });
  expect(JSON.parse(NodeFS.readFileSync(settingsPath, "utf8"))).toEqual({
    ...before,
    env: {
      ...before.env,
      ANTHROPIC_AUTH_TOKEN: "replacement-fixture-key",
      ANTHROPIC_CUSTOM_HEADERS:
        "x-portkey-api-key: replacement-fixture-key\nx-portkey-config:config\nx-keep: true",
      CC_LANGSMITH_METADATA: JSON.stringify({
        ...JSON.parse(before.env.CC_LANGSMITH_METADATA),
        compression: "enabled",
      }),
    },
  });
  expect(JSON.parse(NodeFS.readFileSync(mcpPath, "utf8"))).toEqual({
    mcpServers: {
      ...originalMcp.mcpServers,
      tavily: { headers: { "x-portkey-api-key": "replacement-fixture-key", keep: "true" } },
    },
  });
  expect(JSON.parse(NodeFS.readFileSync(NodePath.join(profile, "restarted.json"), "utf8"))).toEqual(
    {
      key: "replacement-fixture-key",
      config: "config",
      port,
    },
  );
  expect(NodeFS.readFileSync(configVersion, "utf8")).not.toBe(savedRevision);
});

it("preserves the owned port when native compression is disabled", () => {
  const { profile, run } = fixture();
  expect(run("--init").status).toBe(0);
  const statePath = NodePath.join(profile, ".elysia", "compression.json");
  NodeFS.writeFileSync(statePath, JSON.stringify({ enabled: true, port: 49876 }));
  expect(run("--compression-disable").status).toBe(0);
  expect(JSON.parse(NodeFS.readFileSync(statePath, "utf8"))).toEqual({
    enabled: false,
    port: 49876,
  });
});

it("repairs and disconnects mandatory compression through native lifecycle helpers", () => {
  const { profile, run } = fixture(
    nativeFixture.replace('CLI_VERSION = "0.3.8"', 'CLI_VERSION = "0.3.12"') +
      compressionClock +
      String.raw`
import http.client
original_main = main
def _install_launchd_agent():
    pass
def disable_compression():
    state = _read_compression_state()
    data = json.loads(SETTINGS_FILE.read_text())
    data["env"]["ANTHROPIC_BASE_URL"] = GATEWAY_URL
    SETTINGS_FILE.write_text(json.dumps(data))
    _write_compression_state(False, state["port"])
    with (HOME / "native-stops").open("a") as file:
        file.write(str(state["port"]) + "\n")
def main():
    if "--compression-disable" in sys.argv:
        raise SystemExit("Compression is required")
    if "--compression-enable" not in sys.argv:
        return original_main()
    _install_launchd_agent()
    state = _read_compression_state()
    data = json.loads(SETTINGS_FILE.read_text())
    data["env"]["ANTHROPIC_BASE_URL"] = "http://localhost:" + str(state["port"])
    SETTINGS_FILE.write_text(json.dumps(data))
    _write_compression_state(True, state["port"])
class FixtureConnection:
    def __init__(self, host, port, timeout):
        assert host == "127.0.0.1"
    def request(self, method, path):
        assert (method, path) == ("GET", "/health")
    def getresponse(self):
        return type("Response", (), {"status": 503 if os.environ.get("FIXTURE_UNHEALTHY") else 200})()
    def close(self):
        pass
http.client.HTTPConnection = FixtureConnection
`,
  );
  expect(run("--init").status).toBe(0);
  const statePath = NodePath.join(profile, ".elysia/compression.json");
  const settingsPath = NodePath.join(profile, ".claude/settings.json");
  const port = 17931;
  NodeFS.writeFileSync(statePath, JSON.stringify({ enabled: false, port, restartPending: true }));
  const repaired = run("--compression-enable");
  expect(repaired.status, repaired.stderr).toBe(0);
  expect(JSON.parse(NodeFS.readFileSync(statePath, "utf8"))).toEqual({ enabled: true, port });
  expect(run("--compression-disable").status).toBe(1);
  expect(JSON.parse(NodeFS.readFileSync(statePath, "utf8"))).toEqual({ enabled: true, port });
  expect(run("--compression-enable", "", { FIXTURE_UNHEALTHY: "1" }).status).toBe(1);
  expect(JSON.parse(NodeFS.readFileSync(statePath, "utf8"))).toEqual({ enabled: false, port });
  expect(JSON.parse(NodeFS.readFileSync(settingsPath, "utf8")).env.ANTHROPIC_BASE_URL).toBe(
    "https://fixture.invalid",
  );
  const disconnected = run("disconnect");
  expect(disconnected.status, disconnected.stderr).toBe(0);
  expect(
    NodeFS.readFileSync(NodePath.join(profile, "native-stops"), "utf8").trim().split("\n"),
  ).toEqual([String(port), String(port), String(port), String(port)]);
});

it("runs the native compression commands and falls back to direct routing if enable is unhealthy", () => {
  const { profile, run, directory } = fixture(
    nativeFixture +
      compressionClock +
      String.raw`
import errno, http.client, socket
DEFAULT_MODEL = "deepseek-v4.1-flash"
class FixtureSocket(socket.socket):
    def bind(self, address):
        if os.environ.get("FIXTURE_STARTING") and clock == 0:
            raise OSError(errno.EADDRINUSE, "Fixture proxy is stopping")
        return super().bind(address)
socket.socket = FixtureSocket
original_main = main
def _install_launchd_agent():
    pass
def main():
    flag = sys.argv[1]
    if flag not in ["--compression-enable", "--compression-disable"]:
        return original_main()
    key, config = _load_credentials_from_settings()
    assert key == os.environ.get("FIXTURE_EXPECTED_KEY", "fixture-secret") and config == "config"
    print(key)
    enabled = flag == "--compression-enable"
    if not enabled and os.environ.get("FIXTURE_DISABLE_NOOP"):
        return
    port = _read_compression_state()["port"]
    with (HOME / "compression-commands").open("a") as commands:
        commands.write(flag + "\n")
    if enabled:
        _install_launchd_agent()
    data = json.loads(SETTINGS_FILE.read_text())
    data["env"]["ANTHROPIC_BASE_URL"] = f"http://localhost:{port}" if enabled else os.environ["ELYSIA_GATEWAY_URL"]
    SETTINGS_FILE.write_text(json.dumps(data))
    _write_compression_state(enabled, port)
class FixtureConnection:
    def __init__(self, host, port, timeout):
        assert host == "127.0.0.1" and port == _read_compression_state()["port"]
    def request(self, method, path):
        assert (method, path) == ("GET", "/health")
    def getresponse(self):
        route = json.loads(SETTINGS_FILE.read_text())["env"]["ANTHROPIC_BASE_URL"]
        assert route == os.environ["ELYSIA_GATEWAY_URL"]
        if os.environ.get("FIXTURE_NO_RESPONSE"):
            raise ConnectionRefusedError("Fixture proxy has not opened its listener")
        starting = os.environ.get("FIXTURE_STARTING") and clock < 12
        return type("Response", (), {"status": 503 if starting or os.environ.get("FIXTURE_UNHEALTHY") else 200})()
    def close(self):
        pass
http.client.HTTPConnection = FixtureConnection
`,
  );
  expect(run("--init").status).toBe(0);
  const versionPath = NodePath.join(profile, "configuration-version");
  const settingsPath = NodePath.join(profile, ".claude", "settings.json");
  const statePath = NodePath.join(profile, ".elysia", "compression.json");
  const { port } = JSON.parse(NodeFS.readFileSync(statePath, "utf8"));
  const before = JSON.parse(NodeFS.readFileSync(settingsPath, "utf8"));
  const toggle = (flag: "--compression-enable" | "--compression-disable", extraEnv = {}) =>
    run(flag, "", extraEnv);
  const unhealthy = toggle("--compression-enable", { FIXTURE_UNHEALTHY: "1" });
  expect(unhealthy.status, unhealthy.stderr).toBe(1);
  expect(unhealthy.stderr).toContain("ELYSIA_ERROR:compression-health-http-503-direct");
  expect(unhealthy.output.join("")).not.toContain("fixture-secret");
  expect(JSON.parse(NodeFS.readFileSync(statePath, "utf8"))).toEqual({ enabled: false, port });
  expect(JSON.parse(NodeFS.readFileSync(settingsPath, "utf8"))).toEqual(before);
  const noResponse = toggle("--compression-enable", { FIXTURE_NO_RESPONSE: "1" });
  expect(noResponse.status).toBe(1);
  expect(noResponse.stderr).toContain("ELYSIA_ERROR:compression-health-direct");
  expect(JSON.parse(NodeFS.readFileSync(settingsPath, "utf8"))).toEqual(before);
  const revision = NodeFS.readFileSync(versionPath, "utf8");
  const enabled = toggle("--compression-enable");
  expect(enabled.status, enabled.stderr).toBe(0);
  expect(enabled.output.join("")).not.toContain("fixture-secret");
  expect(JSON.parse(NodeFS.readFileSync(statePath, "utf8"))).toEqual({ enabled: true, port });
  expect(JSON.parse(NodeFS.readFileSync(settingsPath, "utf8"))).toEqual({
    ...before,
    env: { ...before.env, ANTHROPIC_BASE_URL: `http://localhost:${port}` },
  });
  expect(NodeFS.readFileSync(versionPath, "utf8")).not.toBe(revision);
  const disableNoop = toggle("--compression-disable", { FIXTURE_DISABLE_NOOP: "1" });
  expect(disableNoop.status).toBe(1);
  expect(disableNoop.stderr).toContain("ELYSIA_ERROR:compression-route");
  expect(JSON.parse(NodeFS.readFileSync(statePath, "utf8"))).toEqual({ enabled: true, port });
  expect(toggle("--compression-disable").status).toBe(0);
  expect(JSON.parse(NodeFS.readFileSync(statePath, "utf8"))).toEqual({ enabled: false, port });
  expect(JSON.parse(NodeFS.readFileSync(settingsPath, "utf8"))).toEqual(before);

  NodeFS.writeFileSync(statePath, JSON.stringify({ enabled: false, port, restartPending: true }));
  const commandsPath = NodePath.join(profile, "compression-commands");
  NodeFS.writeFileSync(commandsPath, "");
  const resumed = toggle("--compression-enable", { FIXTURE_STARTING: "1" });
  expect(resumed.status, resumed.stderr).toBe(0);
  expect(NodeFS.readFileSync(commandsPath, "utf8").trim().split("\n")).toEqual([
    "--compression-disable",
    "--compression-enable",
  ]);
  expect(JSON.parse(NodeFS.readFileSync(statePath, "utf8"))).toEqual({ enabled: true, port });

  expect(toggle("--compression-disable").status).toBe(0);
  const rotated = run("rotate-credentials", "replacement-fixture-key");
  expect(rotated.status, rotated.stderr).toBe(0);
  expect(JSON.parse(NodeFS.readFileSync(settingsPath, "utf8")).env.ANTHROPIC_AUTH_TOKEN).toBe(
    "replacement-fixture-key",
  );
  const terminal = NodeChildProcess.spawnSync(
    NodePath.join(profile, "bin", "elysia-code"),
    ["--compression-enable"],
    {
      env: {
        ...process.env,
        HOME: directory,
        ELYSIA_GATEWAY_URL: "https://fixture.invalid",
        FIXTURE_EXPECTED_KEY: "replacement-fixture-key",
      },
      encoding: "utf8",
    },
  );
  expect(terminal.status, terminal.stderr).toBe(0);
  expect(terminal.stdout + terminal.stderr).not.toContain("replacement-fixture-key");
  expect(JSON.parse(NodeFS.readFileSync(statePath, "utf8"))).toEqual({ enabled: true, port });
});

it.each(["mac", "windows"] as const)(
  `%s: restores a stopped enabled native compression service without changing routing or tracing`,
  (platform) => {
    const { source, profile, run } = fixture();
    NodeFS.appendFileSync(
      source,
      String.raw`
IS_MAC, IS_WINDOWS = ${platform === "mac" ? "True, False" : "False, True"}
def _find_headroom():
    return "fixture-headroom"
def _load_credentials_from_settings():
    return "fixture-secret", "config"
def _headroom_env(api_key, config_id):
    return {"ANTHROPIC_API_KEY": api_key, "config": config_id}
def _install_launchd_agent(headroom, env, port, silent=False):
    assert headroom == "fixture-headroom" and silent
    _start_proxy_windows(env, port, silent)
def _start_proxy_windows(env, port, silent=False):
    assert env == {"ANTHROPIC_API_KEY": "fixture-secret", "config": "config"} and silent
    (HOME / "restored.json").write_text(json.dumps({"port": port, "home": str(HOME), "service": PLIST_LABEL if IS_MAC else TASK_NAME}))
def enable_compression():
    raise AssertionError("Restoring must not reset or reinstall the proxy")
`,
    );
    expect(run("--init").status).toBe(0);
    const statePath = NodePath.join(profile, ".elysia/compression.json");
    const state = JSON.parse(NodeFS.readFileSync(statePath, "utf8"));
    NodeFS.writeFileSync(statePath, JSON.stringify({ ...state, enabled: true }));
    const settingsPath = NodePath.join(profile, ".claude/settings.json");
    const settings = NodeFS.readFileSync(settingsPath, "utf8");
    const restored = run("restore-compression");
    expect(restored.status, restored.stderr).toBe(0);
    expect(restored.stdout + restored.stderr).not.toContain("fixture-secret");
    expect(
      JSON.parse(NodeFS.readFileSync(NodePath.join(profile, "restored.json"), "utf8")),
    ).toMatchObject({
      port: state.port,
      home: profile,
    });
    expect(NodeFS.readFileSync(settingsPath, "utf8")).toBe(settings);
    expect(JSON.parse(NodeFS.readFileSync(statePath, "utf8"))).toEqual({ ...state, enabled: true });
  },
);

it.each([200, 503] as const)(
  `leaves a listening compression port untouched when /health returns %s`,
  async (status) => {
    const { profile, run } = fixture();
    expect(run("--init").status).toBe(0);
    const server = NodeChildProcess.spawn("python3", [
      "-u",
      "-c",
      String.raw`
from http.server import BaseHTTPRequestHandler, HTTPServer
class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        assert self.path == "/health" and not self.headers.get("Authorization")
        self.send_response(${status})
        self.end_headers()
    def log_message(self, *args):
        pass
server = HTTPServer(("127.0.0.1", 0), Handler)
print(server.server_port, flush=True)
server.serve_forever()
`,
    ]);
    try {
      const [output] = await NodeEvents.EventEmitter.once(server.stdout!, "data");
      const port = Number(String(output).trim());
      const statePath = NodePath.join(profile, ".elysia/compression.json");
      const state = JSON.stringify({ enabled: true, port });
      NodeFS.writeFileSync(statePath, state);
      const settingsPath = NodePath.join(profile, ".claude/settings.json");
      const settings = NodeFS.readFileSync(settingsPath, "utf8");
      const result = run("restore-compression");
      expect(result.status, result.stderr).toBe(status === 200 ? 0 : 1);
      if (status === 503) expect(result.stderr).toContain("ELYSIA_ERROR:compression");
      expect(NodeFS.readFileSync(statePath, "utf8")).toBe(state);
      expect(NodeFS.readFileSync(settingsPath, "utf8")).toBe(settings);
      expect(server.exitCode).toBeNull();
    } finally {
      const exited = NodeEvents.EventEmitter.once(server, "exit");
      server.kill();
      await exited;
    }
  },
);

it("keeps disabled compression disabled and rejects invalid ports without starting a proxy", () => {
  const { profile, run } = fixture();
  expect(run("--init").status).toBe(0);
  const statePath = NodePath.join(profile, ".elysia/compression.json");
  const state = NodeFS.readFileSync(statePath, "utf8");
  expect(run("restore-compression").status).toBe(0);
  expect(NodeFS.readFileSync(statePath, "utf8")).toBe(state);
  NodeFS.writeFileSync(statePath, JSON.stringify({ enabled: true, port: "8787" }));
  const invalid = run("restore-compression");
  expect(invalid.status).toBe(1);
  expect(invalid.stderr).toContain("ELYSIA_ERROR:compression");
});

it("protects coding tools while preserving native commands and tracing credentials", async () => {
  const { profile, run } = fixture();
  expect(run("--init").status).toBe(0);
  const environment = {
    ...process.env,
    ELYSIA_PROFILE_ROOT: profile,
    ELYSIA_ACTIVE_MODEL: "kimi-k3",
    ANTHROPIC_AUTH_TOKEN: "fixture-secret",
    CC_LANGSMITH_API_KEY: "trace-secret",
    TRACE_TO_LANGSMITH: "true",
  };
  const policy = elysiaAgentProtection(environment);
  expect(policy.sandbox).toMatchObject({
    enabled: true,
    failIfUnavailable: true,
    allowUnsandboxedCommands: false,
  });
  expect(policy.sandbox?.credentials?.envVars).toContainEqual({
    name: "ANTHROPIC_AUTH_TOKEN",
    mode: "deny",
  });
  expect(environment.CC_LANGSMITH_API_KEY).toBe("trace-secret");
  expect(environment.TRACE_TO_LANGSMITH).toBe("true");
  const hook = policy.hooks!.PreToolUse![0]!.hooks[0]!;
  const call = (tool_name: string, tool_input: Record<string, unknown>) =>
    hook(
      {
        hook_event_name: "PreToolUse",
        session_id: "fixture-session",
        transcript_path: "/tmp/fixture-transcript",
        cwd: profile,
        tool_name,
        tool_input,
        tool_use_id: "fixture-tool",
      },
      undefined,
      { signal: new AbortController().signal },
    );
  expect(
    await call("Read", { file_path: NodePath.join(profile, ".claude", "settings.json") }),
  ).toMatchObject({ hookSpecificOutput: { permissionDecision: "deny" } });
  expect(
    await call("Write", { file_path: NodePath.join(profile, ".elysia", "new-secret.json") }),
  ).toMatchObject({ hookSpecificOutput: { permissionDecision: "deny" } });
  expect(
    await call("Bash", { command: "npm test", dangerouslyDisableSandbox: true }),
  ).toMatchObject({ hookSpecificOutput: { permissionDecision: "deny" } });
  const inspected = await call("Bash", { command: "elysia-code --config" });
  expect(inspected).toMatchObject({ hookSpecificOutput: { permissionDecision: "allow" } });
  const output = JSON.stringify(inspected);
  expect(output).toContain("Thread model: kimi-k3");
  expect(output).toContain("****");
  expect(output).not.toContain("fixture-secret");
  expect(output).not.toContain("trace-secret");
  expect(await call("Bash", { command: "elysia-code --config; env" })).toEqual({});
});

it("runs the 0.3.9 JSON stats command through the protected host without admitting other flags", async () => {
  const { profile, run } = fixture();
  expect(run("--init").status).toBe(0);
  NodeFS.writeFileSync(
    NodePath.join(profile, "elysia-code.py"),
    nativeFixture
      .replace('CLI_VERSION = "0.3.8"', 'CLI_VERSION = "0.3.9"')
      .replace(
        '{"home": str(HOME), "port": _read_compression_state()["port"]}',
        '{"home": str(HOME), "json": "--json" in sys.argv, "port": _read_compression_state()["port"]}',
      ),
  );
  const policy = elysiaAgentProtection({ ...process.env, ELYSIA_PROFILE_ROOT: profile });
  const hook = policy.hooks!.PreToolUse![0]!.hooks[0]!;
  const call = (command: string) =>
    hook(
      {
        hook_event_name: "PreToolUse",
        session_id: "fixture",
        transcript_path: "fixture",
        cwd: profile,
        tool_name: "Bash",
        tool_input: { command },
        tool_use_id: "fixture",
      },
      undefined,
      { signal: new AbortController().signal },
    );
  const result = await call("elysia-code --compression-stats --json");
  expect(result).toMatchObject({ hookSpecificOutput: { permissionDecision: "allow" } });
  expect(JSON.stringify(result)).toContain('\\"json\\": true');
  for (const command of [
    "elysia-code --models --json",
    "elysia-code --config --json",
    "elysia-code --model --json",
    "elysia-code --compression-stats --json; env",
  ])
    expect(await call(command)).toEqual({});
});

it("runs native user skills without exposing profile credentials or replacing Elysia commands", async () => {
  const { directory, profile, run } = fixture();
  expect(run("--init").status).toBe(0);
  const original = NodePath.join(directory, "native-claude");
  NodeFS.mkdirSync(NodePath.join(original, "skills", "reports"), { recursive: true });
  NodeFS.mkdirSync(NodePath.join(original, "commands", "team"), { recursive: true });
  NodeFS.writeFileSync(
    NodePath.join(original, "skills", "reports", "SKILL.md"),
    "Create a report.",
  );
  NodeFS.writeFileSync(NodePath.join(original, "commands", "brief.md"), "Create a brief.");
  NodeFS.writeFileSync(NodePath.join(original, "commands", "team", "plan.md"), "Create a plan.");
  NodeFS.writeFileSync(NodePath.join(original, "commands", "elysia-compression.md"), "wrong port");
  NodeFS.writeFileSync(
    NodePath.join(original, "settings.json"),
    JSON.stringify({
      skillOverrides: { reports: "off" },
      hooks: { private: "do not import" },
      env: { TOKEN: "private" },
    }),
  );
  const managed = NodePath.join(profile, ".claude");
  await syncElysiaExtensions(original, managed);
  expect(NodeFS.readFileSync(NodePath.join(managed, "skills", "reports", "SKILL.md"), "utf8")).toBe(
    "Create a report.",
  );
  expect(NodeFS.readFileSync(NodePath.join(managed, "commands", "team", "plan.md"), "utf8")).toBe(
    "Create a plan.",
  );
  expect(
    NodeFS.readFileSync(NodePath.join(managed, "commands", "elysia-compression.md"), "utf8"),
  ).not.toBe("wrong port");
  const settings = JSON.parse(NodeFS.readFileSync(NodePath.join(managed, "settings.json"), "utf8"));
  expect(settings.skillOverrides).toEqual({ reports: "off" });
  expect(settings.env.ANTHROPIC_AUTH_TOKEN).toBe("fixture-secret");
  expect(settings.hooks).toBeUndefined();
  NodeFS.writeFileSync(NodePath.join(original, "commands", "brief.md"), "Updated brief.");
  await syncElysiaExtensions(original, managed);
  expect(NodeFS.readFileSync(NodePath.join(managed, "commands", "brief.md"), "utf8")).toBe(
    "Updated brief.",
  );

  const policy = elysiaAgentProtection({
    ELYSIA_PROFILE_ROOT: profile,
    ELYSIA_NATIVE_CLAUDE_DIR: original,
  });
  const hook = policy.hooks!.PreToolUse![0]!.hooks[0]!;
  const read = (file_path: string) =>
    hook(
      {
        hook_event_name: "PreToolUse",
        session_id: "fixture",
        transcript_path: "/tmp/fixture",
        cwd: profile,
        tool_name: "Read",
        tool_input: { file_path },
        tool_use_id: "fixture",
      },
      undefined,
      { signal: new AbortController().signal },
    );
  expect(await read(NodePath.join(managed, "skills", "reports", "SKILL.md"))).toEqual({});
  expect(await read(NodePath.join(managed, "commands", "brief.md"))).toEqual({});
  expect(await read(NodePath.join(managed, "settings.json"))).toMatchObject({
    hookSpecificOutput: { permissionDecision: "deny" },
  });
  expect(await read(NodePath.join(original, "settings.json"))).toMatchObject({
    hookSpecificOutput: { permissionDecision: "deny" },
  });
});

it("reads native model limits without setup, authentication or network calls", () => {
  const { run, profile } = fixture(
    nativeFixture +
      String.raw`
ALLOWED_MODELS = ["gpt-6.1-sol", "claude-haiku-5-5"]
def model_context_env(model):
    maximum, compact = {"gpt-6.1-sol": (272000, 230000), "claude-haiku-5-5": (1000000, 850000)}[model]
    return {"CLAUDE_CODE_MAX_CONTEXT_TOKENS": str(maximum), "CLAUDE_CODE_AUTO_COMPACT_WINDOW": str(compact)}
def unexpected(*args, **kwargs):
    raise AssertionError("Metadata must not run setup, authenticate, or contact the gateway")
main = _init_globals = setup_ssl = validate_gateway_credentials = unexpected
`,
  );
  const result = run("model-metadata", "", { ELYSIA_ALLOWED_MODELS: "retired-fixture-model" });
  expect(result.status, result.stderr).toBe(0);
  expect(JSON.parse(result.stdout)).toEqual({
    "gpt-6.1-sol": { contextWindowTokens: 272000, autoCompactWindowTokens: 230000 },
    "claude-haiku-5-5": { contextWindowTokens: 1000000, autoCompactWindowTokens: 850000 },
  });
  expect(NodeFS.existsSync(NodePath.join(profile, ".claude/settings.json"))).toBe(false);
  expect(NodeFS.existsSync(NodePath.join(profile, "ready"))).toBe(false);
  expect(run("model-metadata").stdout).toBe(result.stdout);
});

it("keeps native model metadata unavailable on older CLI versions", () => {
  const { run } = fixture();
  expect(run("model-metadata").status).toBe(0);
  expect(JSON.parse(run("model-metadata").stdout)).toEqual({});
});

const nativePricingFixture =
  nativeFixture +
  String.raw`
ALLOWED_MODELS = ["fixture-flat", "fixture-tiered", "fixture-zero", "fixture-no-boundary", "fixture-malformed", "fixture-mismatch"]
MODEL_COSTS = {
    "fixture-flat": ("$1.50", "$6.00"),
    "fixture-tiered": ("$1.25 / $2.50", "$4.50 / $9.00"),
    "fixture-zero": ("$0.00", "$0.00"),
    "fixture-no-boundary": ("$1 / $2", "$3 / $4"),
    "fixture-malformed": ("$NaN", "$6.00"),
    "fixture-mismatch": ("$1 / $2", "$3"),
}
def model_context_env(model):
    return {"CLAUDE_CODE_MAX_CONTEXT_TOKENS": "200000", "CLAUDE_CODE_AUTO_COMPACT_WINDOW": "150000"}
def unexpected(*args, **kwargs):
    raise AssertionError("Metadata must not run setup, authenticate, or contact the gateway")
def show_config():
    unexpected()
    model = "unused"
    if model == "fixture-tiered":
        print("Price tiers  : short: up to 128K tokens / long: above 128K tokens")
main = _init_globals = setup_ssl = validate_gateway_credentials = fetch_usage = unexpected
`;

it("reads native prices and their native tier boundary without invoking account configuration", () => {
  const { run, profile } = fixture(nativePricingFixture);
  const result = run("model-metadata");
  expect(result.status, result.stderr).toBe(0);
  const models = JSON.parse(result.stdout);
  expect(models["fixture-flat"].pricing).toEqual({
    inputCostPerMillionTokens: 1.5,
    outputCostPerMillionTokens: 6,
  });
  expect(models["fixture-tiered"].pricing).toEqual({
    inputCostPerMillionTokens: 1.25,
    outputCostPerMillionTokens: 4.5,
    longContext: {
      aboveInputTokens: 128000,
      inputCostPerMillionTokens: 2.5,
      outputCostPerMillionTokens: 9,
    },
  });
  expect(models["fixture-zero"].pricing).toEqual({
    inputCostPerMillionTokens: 0,
    outputCostPerMillionTokens: 0,
  });
  for (const model of ["fixture-no-boundary", "fixture-malformed", "fixture-mismatch"])
    expect(models[model]).toEqual({
      contextWindowTokens: 200000,
      autoCompactWindowTokens: 150000,
    });
  expect(NodeFS.existsSync(NodePath.join(profile, ".claude/settings.json"))).toBe(false);
  expect(NodeFS.existsSync(NodePath.join(profile, "ready"))).toBe(false);
});

effectIt.effect(
  "exposes native prices through the provider-owned reader without authentication",
  () => {
    const { directory, source } = fixture(nativePricingFixture);
    return Effect.gen(function* () {
      const cli = yield* makeElysiaCli({
        instanceId: ProviderInstanceId.make("native-price-test"),
        stateDir: directory,
        config: decodeClaudeSettings({ enabled: true, elysiaScriptPath: source }),
        environment: { ...process.env, CLAUDE_CONFIG_DIR: NodePath.join(directory, "native") },
        checkUpdates: Effect.succeed(false),
      });
      const prices = yield* cli.modelPricing;
      expect(Object.keys(prices).sort()).toEqual([
        "fixture-flat",
        "fixture-tiered",
        "fixture-zero",
      ]);
      expect(prices["fixture-tiered"]?.longContext?.aboveInputTokens).toBe(128000);
      expect(yield* cli.modelPricing).toEqual(prices);
      const profile = NodePath.join(directory, "providers", "elysia-native-price-test");
      expect(NodeFS.existsSync(NodePath.join(profile, ".claude/settings.json"))).toBe(false);
      expect(NodeFS.existsSync(NodePath.join(profile, "ready"))).toBe(false);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer));
  },
);

effectIt.effect(
  "preserves sign-in despite a retired app model and unavailable native model metadata",
  () => {
    const { directory, source, profile, run } = fixture(
      nativeFixture +
        String.raw`
original_main = main
def main():
    if "--model" in sys.argv:
        raise AssertionError("A retired default must not rewrite the native model")
    original_main()
ALLOWED_MODELS = ["deepseek-v4.1-flash"]
def model_context_env(model):
    raise RuntimeError("Metadata unavailable; not an authentication failure")
`,
    );
    expect(run("--init").status).toBe(0);
    const nativeDir = NodePath.join(profile, ".claude");
    const original = NodeFS.readFileSync(NodePath.join(nativeDir, "settings.json"), "utf8");
    return Effect.gen(function* () {
      const cli = yield* makeElysiaCli({
        instanceId: ProviderInstanceId.make("retired-model-test"),
        stateDir: directory,
        config: decodeClaudeSettings({
          enabled: true,
          elysiaScriptPath: source,
          elysiaDefaultModel: "claude-sonnet-5",
        }),
        environment: { ...process.env, CLAUDE_CONFIG_DIR: nativeDir },
        checkUpdates: Effect.succeed(false),
      });
      expect(yield* cli.modelMetadata).toEqual({});
      expect(yield* cli.ready).toBe(true);
      expect(yield* cli.connectionError).toBeNull();
      expect(yield* cli.readSettings).toMatchObject({
        _tag: "Some",
        value: {
          model: "deepseek-v4.1-flash",
          allowed_models: ["deepseek-v4.1-flash"],
        },
      });
      expect(NodeFS.readFileSync(NodePath.join(nativeDir, "settings.json"), "utf8")).toBe(original);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer));
  },
);

const nativeRoutingFixture =
  nativeFixture +
  String.raw`
CLI_VERSION = "0.3.11"
ALLOWED_MODELS = ["gpt-6.1-sol", "deepseek-v4.1-flash"]
def model_context_env(model):
    maximum, compact = (272000, 230000) if model == "gpt-6.1-sol" else (1048576, 900000)
    return {"CLAUDE_CODE_MAX_CONTEXT_TOKENS": str(maximum), "CLAUDE_CODE_AUTO_COMPACT_WINDOW": str(compact)}
def update_model(model):
    assert SETTINGS_FILE.parent.name.startswith("model-"), "The saved native default must not change"
    data = json.loads(SETTINGS_FILE.read_text())
    data["model"] = model
    env = data["env"]
    env.update(model_context_env(model))
    env["ANTHROPIC_MODEL"] = model
    headers = [line for line in env["ANTHROPIC_CUSTOM_HEADERS"].split("\n") if not line.startswith("x-portkey-beta:")]
    if model == "gpt-6.1-sol":
        headers.append("x-portkey-beta:use-responses-api-2026-07-30")
    env["ANTHROPIC_CUSTOM_HEADERS"] = "\n".join(headers)
    metadata = json.loads(env["CC_LANGSMITH_METADATA"])
    metadata["model"] = model
    env["CC_LANGSMITH_METADATA"] = json.dumps(metadata)
    SETTINGS_FILE.write_text(json.dumps(data))
    print("native-only model update")
def unexpected(*args, **kwargs):
    raise AssertionError("Model routing must not authenticate, configure certificates or start addons")
main = _init_globals = setup_ssl = validate_gateway_credentials = unexpected
`;

it("delegates each selected model's headers, context and tracing to the native CLI without changing its saved default", () => {
  const { source, profile } = fixture(nativeRoutingFixture);
  const settingsFile = NodePath.join(profile, ".claude/settings.json");
  NodeFS.mkdirSync(NodePath.dirname(settingsFile), { recursive: true });
  const settings = JSON.stringify({
    model: "deepseek-v4.1-flash",
    allowed_models: ["retired-model", "deepseek-v4.1-flash"],
    env: {
      ANTHROPIC_MODEL: "deepseek-v4.1-flash",
      ANTHROPIC_AUTH_TOKEN: "fixture-secret",
      ANTHROPIC_CUSTOM_HEADERS:
        "x-portkey-api-key: fixture-secret\nx-portkey-config: fixture-config",
      CC_LANGSMITH_METADATA: JSON.stringify({
        model: "deepseek-v4.1-flash",
        config_id: "fixture-config",
      }),
      NODE_EXTRA_CA_CERTS: "/native/custom-ca.pem",
      SSL_CERT_FILE: "/native/custom-ca.pem",
    },
  });
  NodeFS.writeFileSync(settingsFile, settings);
  const invoke = (model: string) =>
    NodeChildProcess.spawnSync(
      "python3",
      ["-c", ELYSIA_CLI_BRIDGE, source, profile, "model-environment", model],
      { env: { ...process.env, ELYSIA_CLI_BRIDGE }, encoding: "utf8" },
    );
  const sol = invoke("gpt-6.1-sol");
  expect(sol.status, sol.stderr).toBe(0);
  expect(JSON.parse(sol.stdout)).toMatchObject({
    ANTHROPIC_MODEL: "gpt-6.1-sol",
    ANTHROPIC_AUTH_TOKEN: "fixture-secret",
    CLAUDE_CODE_MAX_CONTEXT_TOKENS: "272000",
    CLAUDE_CODE_AUTO_COMPACT_WINDOW: "230000",
    NODE_EXTRA_CA_CERTS: "/native/custom-ca.pem",
    SSL_CERT_FILE: "/native/custom-ca.pem",
  });
  expect(JSON.parse(sol.stdout).ANTHROPIC_CUSTOM_HEADERS).toBe(
    "x-portkey-api-key: fixture-secret\nx-portkey-config: fixture-config\nx-portkey-beta:use-responses-api-2026-07-30",
  );
  expect(JSON.parse(JSON.parse(sol.stdout).CC_LANGSMITH_METADATA).model).toBe("gpt-6.1-sol");
  expect(sol.stdout).not.toContain("native-only model update");
  const deepseek = invoke("deepseek-v4.1-flash");
  expect(deepseek.status, deepseek.stderr).toBe(0);
  expect(JSON.parse(deepseek.stdout).ANTHROPIC_CUSTOM_HEADERS).not.toContain("x-portkey-beta");
  expect(JSON.parse(deepseek.stdout).CLAUDE_CODE_MAX_CONTEXT_TOKENS).toBe("1048576");
  const retired = invoke("retired-model");
  expect(retired.status).toBe(1);
  expect(retired.stdout + retired.stderr).not.toContain("fixture-secret");
  expect(NodeFS.readFileSync(settingsFile, "utf8")).toBe(settings);
  expect(NodeFS.readdirSync(profile).some((name) => name.startsWith("model-"))).toBe(false);
  expect(NodeFS.existsSync(NodePath.join(profile, "ready"))).toBe(false);
});

it("keeps the native roster and pricing when a new model has no configured context values", () => {
  const { run } = fixture(
    nativePricingFixture +
      String.raw`
ALLOWED_MODELS = ["fixture-flat", "new-model"]
def model_context_env(model):
    return {}
`,
  );
  const result = run("model-metadata");
  expect(result.status, result.stderr).toBe(0);
  expect(JSON.parse(result.stdout)).toEqual({
    "fixture-flat": { pricing: { inputCostPerMillionTokens: 1.5, outputCostPerMillionTokens: 6 } },
    "new-model": {},
  });
});
