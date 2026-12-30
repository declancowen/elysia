import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

import {
  ELYSIA_PROJECT_FILE_NAME,
  LEGACY_PROJECT_FILE_NAME,
  type ElysiaProjectFile,
} from "@elysiatools/contracts/elysiaProjectFile";
import { ElysiaProjectFileFromJson } from "@elysiatools/shared/elysiaProjectFile";
import { projectFileProbe } from "../workspace/WorkspacePaths.ts";

const decodeElysiaProjectFileJson = Schema.decodeEffect(ElysiaProjectFileFromJson);

export class ElysiaProjectFileLoadError extends Schema.TaggedError<ElysiaProjectFileLoadError>()(
  "ElysiaProjectFileLoadError",
  {
    operation: Schema.Literals(["read", "decode"]),
    workspaceRoot: Schema.String,
    filePath: Schema.String,
    cause: Schema.Defect(),
  },
) {
  override get message(): string {
    return `Failed to ${this.operation} ${ELYSIA_PROJECT_FILE_NAME} at ${this.filePath}.`;
  }
}

export class ElysiaProjectFileLoader extends Context.Service<
  ElysiaProjectFileLoader,
  {
    /**
     * Missing, unreadable, or invalid files resolve to none; timeouts propagate so callers
     * cannot cache an unavailable file as absent.
     */
    readonly load: (
      workspaceRoot: string,
    ) => Effect.Effect<Option.Option<ElysiaProjectFile>, ElysiaProjectFileLoadError>;
  }
>()("@elysiatools/server/project/ElysiaProjectFileLoader") {}

const logElysiaProjectFileLoadError = (error: ElysiaProjectFileLoadError) =>
  Effect.logWarning(error).pipe(
    Effect.annotateLogs({
      operation: error.operation,
      workspaceRoot: error.workspaceRoot,
      filePath: error.filePath,
      errorTag: error._tag,
    }),
  );

/** Only a missing new file permits using the legacy repository configuration. */
const readProjectFile = Effect.fn("ElysiaProjectFileLoader.readProjectFile")(function* (
  workspaceRoot: string,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const read = (name: string) => {
    const filePath = path.join(workspaceRoot, name);
    return fileSystem
      .readFileString(filePath)
      .pipe(Effect.map((contents) => ({ filePath, contents })));
  };
  return yield* read(ELYSIA_PROJECT_FILE_NAME).pipe(
    Effect.catchTags({
      PlatformError: (error) =>
        error.reason._tag === "NotFound" ? read(LEGACY_PROJECT_FILE_NAME) : Effect.fail(error),
    }),
  );
});

/** @public */
export const make = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;

  const load: ElysiaProjectFileLoader["Service"]["load"] = Effect.fn(
    "ElysiaProjectFileLoader.load",
  )(function* (workspaceRoot) {
    const filePath = path.join(workspaceRoot, ELYSIA_PROJECT_FILE_NAME);
    const raw = yield* projectFileProbe(readProjectFile(workspaceRoot)).pipe(
      Effect.provideService(FileSystem.FileSystem, fileSystem),
      Effect.provideService(Path.Path, path),
      Effect.asSome,
      Effect.catchTags({
        PlatformError: (error) => {
          if (error.reason._tag === "NotFound")
            return Effect.succeed(Option.none<{ filePath: string; contents: string }>());
          const failure = new ElysiaProjectFileLoadError({
            operation: "read",
            workspaceRoot,
            filePath,
            cause: error,
          });
          return error.reason._tag === "TimedOut"
            ? Effect.fail(failure)
            : logElysiaProjectFileLoadError(failure).pipe(
                Effect.as(Option.none<{ filePath: string; contents: string }>()),
              );
        },
      }),
    );
    if (Option.isNone(raw)) {
      return Option.none<ElysiaProjectFile>();
    }
    return yield* decodeElysiaProjectFileJson(raw.value.contents).pipe(
      Effect.asSome,
      Effect.catchTags({
        SchemaError: (error) =>
          logElysiaProjectFileLoadError(
            new ElysiaProjectFileLoadError({
              operation: "decode",
              workspaceRoot,
              filePath: raw.value.filePath,
              cause: error,
            }),
          ).pipe(Effect.as(Option.none<ElysiaProjectFile>())),
      }),
    );
  });

  return ElysiaProjectFileLoader.of({ load });
});

export const layer = Layer.effect(ElysiaProjectFileLoader, make);
