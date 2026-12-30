import {
  ELYSIA_PROJECT_FILE_NAME,
  LEGACY_PROJECT_FILE_NAME,
  type ElysiaProjectFile,
} from "@elysiatools/contracts/elysiaProjectFile";
import { type EnvironmentId } from "@elysiatools/contracts/baseSchemas";
import {
  isMissingProjectFileError,
  parseElysiaProjectFile,
} from "@elysiatools/shared/elysiaProjectFile";
import * as Cause from "effect/Cause";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { executeAtomQuery } from "@elysiatools/client-runtime/state/runtime";
import {
  getProjectFileQueryAtom,
  resolveProjectFileQueryData,
} from "~/components/files/projectFilesQueryState";
import { appAtomRegistry } from "~/rpc/atomRegistry";

export async function readElysiaProjectFile(
  environmentId: EnvironmentId,
  workspaceRoot: string,
  signal?: AbortSignal,
): Promise<ElysiaProjectFile | null> {
  for (const fileName of [ELYSIA_PROJECT_FILE_NAME, LEGACY_PROJECT_FILE_NAME]) {
    const query = getProjectFileQueryAtom(environmentId, workspaceRoot, fileName);
    const current = appAtomRegistry.get(query);
    const lastRead = Option.getOrNull(AsyncResult.value(current));
    const refreshWait = AbortSignal.timeout(5_000);
    const result = await executeAtomQuery(appAtomRegistry, query, {
      refresh: AsyncResult.isFailure(current) && !current.waiting,
      reportDefect: false,
      reportFailure: false,
      signal:
        lastRead === null
          ? signal
          : AbortSignal.any(signal ? [signal, refreshWait] : [refreshWait]),
    });
    const data = resolveProjectFileQueryData(
      environmentId,
      workspaceRoot,
      fileName,
      result._tag === "Success" ? result.value : lastRead,
    );
    if (data !== null && data.exists !== false)
      return data.truncated ? null : parseElysiaProjectFile(data.contents);
    if (data?.exists === false) continue;
    if (result._tag !== "Failure" || !isMissingProjectFileError(Cause.squash(result.cause)))
      return null;
  }
  return null;
}

export function peekElysiaProjectFile(
  environmentId: EnvironmentId,
  workspaceRoot: string,
): ElysiaProjectFile | null | undefined {
  for (const fileName of [ELYSIA_PROJECT_FILE_NAME, LEGACY_PROJECT_FILE_NAME]) {
    const result = appAtomRegistry.get(
      getProjectFileQueryAtom(environmentId, workspaceRoot, fileName),
    );
    if (!AsyncResult.isSuccess(result) || result.waiting) return undefined;
    const data = resolveProjectFileQueryData(environmentId, workspaceRoot, fileName, result.value);
    if (data?.exists === false) continue;
    return data === null || data.truncated ? null : parseElysiaProjectFile(data.contents);
  }
  return null;
}
