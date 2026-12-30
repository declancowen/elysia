import * as NodeServices from "@effect/platform-node/NodeServices";
import { it, describe, expect } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as PlatformError from "effect/PlatformError";

import * as ElysiaProjectFileLoader from "./ElysiaProjectFileLoader.ts";

const layerTest = Layer.empty.pipe(
  Layer.provideMerge(ElysiaProjectFileLoader.layer),
  Layer.provideMerge(NodeServices.layer),
);

const makeTempDir = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  return yield* fileSystem.makeTempDirectoryScoped({
    prefix: "elysia-project-file-",
  });
});

const writeProjectFile = Effect.fn("writeProjectFile")(function* (
  cwd: string,
  contents: string,
  name = "elysia.json",
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  yield* fileSystem.writeFileString(path.join(cwd, name), contents).pipe(Effect.orDie);
});

it.layer(layerTest)("ElysiaProjectFileLoader", (it) => {
  describe("load", () => {
    it.effect("loads existing legacy-only repository configuration", () =>
      Effect.gen(function* () {
        const loader = yield* ElysiaProjectFileLoader.ElysiaProjectFileLoader;
        const cwd = yield* makeTempDir;
        yield* writeProjectFile(
          cwd,
          '{"scripts":[{"name":"Legacy","command":"vp dev"}]}',
          "t3.json",
        );
        expect(Option.getOrNull(yield* loader.load(cwd))?.scripts?.[0]?.name).toBe("Legacy");
      }),
    );

    it.effect("prefers elysia.json when both files exist", () =>
      Effect.gen(function* () {
        const loader = yield* ElysiaProjectFileLoader.ElysiaProjectFileLoader;
        const cwd = yield* makeTempDir;
        yield* writeProjectFile(cwd, '{"iconPath":"legacy.svg"}', "t3.json");
        yield* writeProjectFile(cwd, '{"iconPath":"elysia.svg"}');
        expect(Option.getOrNull(yield* loader.load(cwd))?.iconPath).toBe("elysia.svg");
      }),
    );

    it.effect("does not hide malformed elysia.json with legacy configuration", () =>
      Effect.gen(function* () {
        const loader = yield* ElysiaProjectFileLoader.ElysiaProjectFileLoader;
        const cwd = yield* makeTempDir;
        yield* writeProjectFile(cwd, '{"iconPath":"legacy.svg"}', "t3.json");
        yield* writeProjectFile(cwd, "{ invalid");
        expect(Option.isNone(yield* loader.load(cwd))).toBe(true);
      }),
    );
    it.effect(
      "propagates a timed-out project file read without falling back or caching absence",
      () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const reads: string[] = [];
          const loader = yield* ElysiaProjectFileLoader.make.pipe(
            Effect.provideService(FileSystem.FileSystem, {
              ...fileSystem,
              readFileString: (file) => {
                reads.push(file);
                return Effect.fail(
                  PlatformError.systemError({
                    _tag: "TimedOut",
                    module: "FileSystem",
                    method: "readFileString",
                    pathOrDescriptor: file,
                  }),
                );
              },
            }),
          );
          const result = yield* loader.load("/project").pipe(Effect.result);
          expect(result._tag).toBe("Failure");
          expect(reads).toEqual(["/project/elysia.json"]);
        }),
    );
    it.effect("returns none for malformed JSON without failing", () =>
      Effect.gen(function* () {
        const loader = yield* ElysiaProjectFileLoader.ElysiaProjectFileLoader;
        const cwd = yield* makeTempDir;
        yield* writeProjectFile(cwd, "{ not json");

        const loaded = yield* loader.load(cwd);

        expect(Option.isNone(loaded)).toBe(true);
      }),
    );
  });
});
