import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as PlatformError from "effect/PlatformError";
import * as Stream from "effect/Stream";
import * as HostProcess from "@elysiatools/shared/HostProcess";

import * as WatchWorker from "./WatchWorker.ts";

const layer = WatchWorker.layer.pipe(
  Layer.provideMerge(NodeServices.layer),
  Layer.provide(Layer.succeed(HostProcess.Platform, "win32")),
);

it.live("reports a file's creation, update and removal in a folder that can then be deleted", () =>
  Effect.flatMap(HostProcess.Platform, (nativePlatform) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "t3-watch-worker-" });
      const folder = path.join(root, "folder");
      const file = path.join(folder, "settings.json");
      yield* fs.makeDirectory(folder);
      const next = (tag: string, change: Effect.Effect<void, PlatformError.PlatformError>) =>
        Effect.gen(function* () {
          const ready = yield* Deferred.make<void>();
          let mutationStarted = false;
          const seen = yield* fs
            .watch(folder, { onReady: () => Deferred.doneUnsafe(ready, Exit.void) })
            .pipe(
              Stream.filter(
                (event) =>
                  mutationStarted &&
                  event.path === "settings.json" &&
                  (event._tag === tag ||
                    // macOS can report a write as rename, which the backend maps to Create.
                    (tag === "Update" && nativePlatform === "darwin" && event._tag === "Create")),
              ),
              Stream.runHead,
              Effect.forkChild,
            );
          yield* Deferred.await(ready);
          mutationStarted = true;
          yield* change;
          return yield* Fiber.join(seen);
        });

      expect((yield* next("Create", fs.writeFileString(file, "{}")))._tag).toBe("Some");
      expect((yield* next("Update", fs.writeFileString(file, '{"a":1}')))._tag).toBe("Some");
      expect(yield* fs.readFileString(file)).toBe('{"a":1}');
      expect((yield* next("Remove", fs.remove(file)))._tag).toBe("Some");
      expect(yield* fs.exists(file)).toBe(false);
      yield* fs.remove(folder);
      expect(yield* fs.exists(folder)).toBe(false);
    }).pipe(Effect.provide(layer)),
  ),
);
