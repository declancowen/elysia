import * as NodeURL from "node:url";

export function vitePlusCommand(
  args: ReadonlyArray<string>,
  // oxlint-disable-next-line elysia/no-global-process-runtime -- Standalone Node tooling has no Effect runtime; tests pass the platform explicitly.
  platform: NodeJS.Platform = process.platform,
): [command: string, args: Array<string>] {
  // Windows cannot spawn the package manager's vp.cmd shim without a shell.
  // Use Vite+'s exported JS entry with this Node instead, keeping paths and
  // arguments literal. Resolve here, not from the patch check's temporary cwd.
  if (platform === "win32") {
    return [
      process.execPath,
      [NodeURL.fileURLToPath(import.meta.resolve("vite-plus/bin")), ...args],
    ];
  }
  return ["vp", [...args]];
}

// Leave room for the executable, launcher and environment below each host's argv limit.
export function batchCommandArguments(
  prefix: ReadonlyArray<string>,
  values: ReadonlyArray<string>,
  platform: NodeJS.Platform,
): Array<Array<string>> {
  const limit = platform === "win32" ? 30_000 : 64 * 1024;
  const size = (value: string) => Buffer.byteLength(value) + 9;
  const fixedBytes = prefix.reduce((total, value) => total + size(value), 2048);
  const batches: Array<Array<string>> = [];
  let batch = [...prefix];
  let bytes = fixedBytes;
  for (const value of values) {
    const added = size(value);
    if (batch.length > prefix.length && bytes + added > limit) {
      batches.push(batch);
      batch = [...prefix];
      bytes = fixedBytes;
    }
    batch.push(value);
    bytes += added;
  }
  if (batch.length > prefix.length || batches.length === 0) batches.push(batch);
  return batches;
}
