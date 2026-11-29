import {
  ELYSIA_PROJECT_FILE_NAME,
  LEGACY_PROJECT_FILE_NAME,
  type EnvironmentId,
  type ElysiaProjectFile,
} from "@elysiatools/contracts";
import {
  isMissingProjectFileError,
  parseElysiaProjectFile,
} from "@elysiatools/shared/elysiaProjectFile";
import * as Cause from "effect/Cause";
import { AsyncResult } from "effect/reactivity";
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
    const result = await executeAtomQuery(
      appAtomRegistry,
      getProjectFileQueryAtom(environmentId, workspaceRoot, fileName),
      { reportDefect: false, reportFailure: false, signal },
    );
    const data = resolveProjectFileQueryData(
      environmentId,
      workspaceRoot,
      fileName,
      result._tag === "Success" ? result.value : null,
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
    if (!AsyncResult.isSuccess(result)) return undefined;
    const data = resolveProjectFileQueryData(environmentId, workspaceRoot, fileName, result.value);
    if (data?.exists === false) continue;
    return data === null || data.truncated ? null : parseElysiaProjectFile(data.contents);
  }
  return null;
}
