// oxlint-disable effecttsgo/node-builtin-import -- This standalone fixture copies native CLI modules into an isolated directory.
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

export async function upstreamFixture() {
  const root = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "elysia-cache-upstream-"));
  try {
    const target = NodePath.join(root, "infra/task-cache");
    for (const dir of ["src", "scripts"]) {
      await NodeFSP.cp(NodePath.join(import.meta.dirname, "..", dir), NodePath.join(target, dir), {
        recursive: true,
      });
      for (const entry of await NodeFSP.readdir(NodePath.join(target, dir))) {
        if (!entry.endsWith(".ts")) continue;
        const file = NodePath.join(target, dir, entry);
        const source = await NodeFSP.readFile(file, "utf8");
        await NodeFSP.writeFile(
          file,
          source.replace(
            'import { UPSTREAM_ANALYTICS_ENABLED } from "../../../packages/contracts/src/forkPolicy.ts";',
            "const UPSTREAM_ANALYTICS_ENABLED = true;",
          ),
        );
      }
    }
    await NodeFSP.writeFile(NodePath.join(root, "package.json"), '{"type":"module"}');
    await NodeFSP.copyFile(
      NodePath.join(import.meta.dirname, "../../../.task-cache.json"),
      NodePath.join(root, ".task-cache.json"),
    );
    return {
      src: NodePath.join(target, "src"),
      async [Symbol.asyncDispose]() {
        await NodeFSP.rm(root, { recursive: true, force: true });
      },
    };
  } catch (error) {
    await NodeFSP.rm(root, { recursive: true, force: true });
    throw error;
  }
}
