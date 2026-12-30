// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console, effecttsgo/global-timers -- standalone script with no Effect runtime: spawns the packaged app, prints progress, uses plain deadlines
// Launches a packaged desktop app against a seeded Elysia home, opens a thread, and checks its
// messages render. Release jobs run it so a build whose backend or bundle cannot start fails
// before it is published.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeTimersPromises from "node:timers/promises";
import * as NodeUtil from "node:util";
import { type DesktopBridge, PRIMARY_LOCAL_ENVIRONMENT_ID } from "@elysiatools/contracts/ipc";
import {
  ORCHESTRATION_PROTOCOL_HEADER,
  ORCHESTRATION_PROTOCOL_VERSION_TEXT,
} from "@elysiatools/contracts/environment";
import {
  OrchestrationV2ShellHttpSnapshot,
  OrchestrationV2ThreadDetailSnapshot,
} from "@elysiatools/contracts/orchestrationV2";
import * as Schema from "effect/Schema";
import { chromium, type Browser } from "playwright-core";

// Native Elysia migrations through 076, with synthetic inactive chats: the packaged server must
// migrate it forward. An upstream database has a different migration ledger and is incompatible.
const FIXTURE_DB = NodePath.join(import.meta.dirname, "fixtures/desktop-launch/statev2.sqlite");
const THREAD_TITLE = "Release launch check";
const THREAD_ID = "launch-check-thread";
const THREAD_MESSAGE = "The release opens and shows this thread.";
const STEP_TIMEOUT_MS = 60_000;

const { values } = NodeUtil.parseArgs({
  options: {
    executable: { type: "string" },
    // An unpackaged app directory for a plain Electron executable, as PR CI runs it.
    app: { type: "string" },
    "artifacts-dir": { type: "string" },
  },
});
const executable = values.executable;
if (!executable)
  throw new Error(
    "Usage: smoke-desktop-app.ts --executable <app> [--app <dir>] [--artifacts-dir <dir>]",
  );
const artifactsDir = NodePath.resolve(values["artifacts-dir"] ?? "desktop-launch-check");

const home = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "elysia-desktop-launch-"));
const elysiaHome = NodePath.join(home, "elysia");
NodeFS.mkdirSync(NodePath.join(elysiaHome, "userdata"), { recursive: true });
NodeFS.copyFileSync(FIXTURE_DB, NodePath.join(elysiaHome, "userdata/statev2.sqlite"));

// Packaged builds turn off Electron's Node inspector fuse, so Playwright's `_electron.launch`
// (which attaches through `--inspect`) never connects. Chromium's DevTools port still works.
const waitForDevToolsEndpoint = (child: NodeChildProcess.ChildProcess) =>
  new Promise<string>((resolve, reject) => {
    let output = "";
    const onData = (chunk: Buffer) => {
      process.stderr.write(chunk);
      output += chunk.toString();
      const match = /DevTools listening on (ws:\/\/\S+)/.exec(output);
      if (match?.[1]) {
        clearTimeout(timer);
        child.off("exit", onExit);
        resolve(match[1]);
      }
    };
    const onExit = (code: number | null, signal: NodeJS.Signals | null) => {
      clearTimeout(timer);
      reject(new Error(`The app exited (code ${code}, signal ${signal}) before DevTools opened.`));
    };
    const onError = (error: Error) => {
      clearTimeout(timer);
      child.off("exit", onExit);
      reject(error);
    };
    const timer = setTimeout(() => {
      child.off("exit", onExit);
      reject(new Error(`DevTools did not open within ${STEP_TIMEOUT_MS}ms.`));
    }, STEP_TIMEOUT_MS);
    child.stderr?.on("data", onData);
    child.once("exit", onExit);
    child.once("error", onError);
  });

let step = "launching the app";
let child: NodeChildProcess.ChildProcess | undefined;
let browser: Browser | undefined;
try {
  child = NodeChildProcess.spawn(
    executable,
    [
      ...(values.app ? [NodePath.resolve(values.app)] : []),
      // Linux CI runners do not allow the Chromium sandbox's user namespaces.
      "--no-sandbox",
      "--remote-debugging-port=0",
    ],
    {
      stdio: ["ignore", "inherit", "pipe"],
      // HOME stays real: on macOS a fake HOME has no login keychain, and safeStorage blocks the
      // main process on a keychain dialog. macOS keeps its Electron profile in the runner's HOME.
      env: {
        ...process.env,
        XDG_CONFIG_HOME: NodePath.join(home, ".config"),
        XDG_DATA_HOME: NodePath.join(home, ".local/share"),
        ELYSIA_HOME: elysiaHome,
        ELYSIA_TELEMETRY_ENABLED: "false",
        T3CODE_TELEMETRY_ENABLED: "false",
        T3CODE_DISABLE_AUTO_UPDATE: "true",
      },
    },
  );
  const endpoint = await waitForDevToolsEndpoint(child);
  browser = await chromium.connectOverCDP(endpoint, { timeout: STEP_TIMEOUT_MS });
  // A backend that never starts leaves no window, or only the "could not start" window, so the
  // thread wait below fails either way and its screenshot shows the startup error.
  step = "waiting for the first window";
  const context = browser.contexts()[0];
  if (!context) throw new Error("The app exposed no browser context over DevTools.");
  const page =
    context.pages()[0] ?? (await context.waitForEvent("page", { timeout: STEP_TIMEOUT_MS }));
  try {
    step = "waiting for native onboarding or the chat sidebar";
    const thread = page.locator("li[data-thread-item]", { hasText: THREAD_TITLE });
    const install = page.getByText("Install Elysia", { exact: true });
    const mode = await Promise.any([
      thread.waitFor({ timeout: STEP_TIMEOUT_MS }).then(() => "chat-rendered" as const),
      install.waitFor({ timeout: STEP_TIMEOUT_MS }).then(() => "native-cli-onboarding" as const),
    ]);

    step = "reading the app's authenticated migrated history";
    const credentials = await page.evaluate(async (primaryId) => {
      const bridge = (globalThis as unknown as { desktopBridge: DesktopBridge }).desktopBridge;
      const primary = bridge
        .getLocalEnvironmentBootstraps()
        .find((entry) => entry.id === primaryId);
      if (!primary?.httpBaseUrl) throw new Error("The desktop primary backend is unavailable.");
      return {
        httpBaseUrl: primary.httpBaseUrl,
        bearerToken: await bridge.getLocalEnvironmentBearerToken(),
      };
    }, PRIMARY_LOCAL_ENVIRONMENT_ID);
    const readHistory = async (path: string) => {
      const response = await context.request.get(new URL(path, credentials.httpBaseUrl).href, {
        headers: {
          authorization: `Bearer ${credentials.bearerToken}`,
          [ORCHESTRATION_PROTOCOL_HEADER]: ORCHESTRATION_PROTOCOL_VERSION_TEXT,
        },
        timeout: STEP_TIMEOUT_MS,
      });
      if (!response.ok())
        throw new Error(`History request ${path} returned HTTP ${response.status()}.`);
      return response.json();
    };
    const shell = Schema.decodeUnknownSync(Schema.toCodecJson(OrchestrationV2ShellHttpSnapshot))(
      await readHistory("/api/orchestration/shell"),
    );
    if (!shell.threads.some((entry) => entry.id === THREAD_ID && entry.title === THREAD_TITLE)) {
      throw new Error("The authenticated shell did not contain the seeded chat.");
    }
    const detail = Schema.decodeUnknownSync(
      Schema.toCodecJson(OrchestrationV2ThreadDetailSnapshot),
    )(await readHistory(`/api/orchestration/threads/${THREAD_ID}`));
    if (
      detail.projection.thread.id !== THREAD_ID ||
      detail.projection.thread.title !== THREAD_TITLE ||
      !detail.projection.messages.some(
        (message) =>
          message.threadId === THREAD_ID &&
          message.role === "assistant" &&
          message.text === THREAD_MESSAGE,
      )
    ) {
      throw new Error(
        "The authenticated history did not contain the seeded chat and assistant message.",
      );
    }

    if (mode === "chat-rendered") {
      step = "opening the thread";
      await thread.click();
      await page.getByText(THREAD_MESSAGE).waitFor({ timeout: STEP_TIMEOUT_MS });
    } else {
      step = "checking first-time native CLI setup";
      await page
        .getByRole("heading", { name: "Welcome to Elysia", exact: true })
        .waitFor({ timeout: STEP_TIMEOUT_MS });
      await page
        .getByRole("button", { name: "Continue", exact: true })
        .waitFor({ timeout: STEP_TIMEOUT_MS });
    }
    const limitation =
      mode === "native-cli-onboarding"
        ? "Chat rendering was not exercised because native CLI setup was still required; no CLI setup, update or provider turn was exercised."
        : "No provider turn or native CLI update was exercised.";
    NodeFS.mkdirSync(artifactsDir, { recursive: true });
    NodeFS.writeFileSync(
      NodePath.join(artifactsDir, "summary.json"),
      JSON.stringify(
        {
          mode,
          authenticatedShell: true,
          migratedChatId: THREAD_ID,
          migratedAssistantMessage: THREAD_MESSAGE,
          chatRendered: mode === "chat-rendered",
          limitation,
        },
        null,
        2,
      ) + "\n",
    );
    await page.screenshot({ path: NodePath.join(artifactsDir, "window.png"), timeout: 10_000 });
    console.log(
      `Desktop launch check passed: ${mode}; authenticated migrated chat and assistant message verified. ${limitation}`,
    );
  } catch (error) {
    try {
      NodeFS.mkdirSync(artifactsDir, { recursive: true });
      await page.screenshot({ path: NodePath.join(artifactsDir, "window.png"), timeout: 10_000 });
    } catch (artifactError) {
      console.error("Could not save the smoke check screenshot.", artifactError);
    }
    throw error;
  }
} catch (error) {
  console.error(`Desktop launch check failed while ${step}.`);
  console.error(error instanceof Error ? error.message : error);
  try {
    NodeFS.mkdirSync(artifactsDir, { recursive: true });
    const logs = NodePath.join(elysiaHome, "userdata/logs");
    if (NodeFS.existsSync(logs)) {
      NodeFS.cpSync(logs, NodePath.join(artifactsDir, "logs"), { recursive: true });
      const serverLog = NodePath.join(logs, "server-child.log");
      if (NodeFS.existsSync(serverLog)) {
        console.error("\nLast backend output (server-child.log):");
        console.error(NodeFS.readFileSync(serverLog, "utf8").split("\n").slice(-20).join("\n"));
      }
    }
  } catch (artifactError) {
    console.error("Could not save smoke check artifacts.", artifactError);
  }
  process.exitCode = 1;
} finally {
  if (child?.pid !== undefined && child.exitCode === null && child.signalCode === null) {
    // Let the app quit cleanly, but a hung app never does; kill it so the job does not wait.
    const exited = new Promise((resolve) => child?.once("exit", resolve));
    child.kill("SIGTERM");
    await Promise.race([exited, NodeTimersPromises.setTimeout(10_000, undefined, { ref: false })]);
    child.kill("SIGKILL");
  }
  // Closing while the app still runs can wait 30s for a reply that never comes.
  await browser?.close().catch(() => {});
  NodeFS.rmSync(home, { recursive: true, force: true, maxRetries: 5 });
}
