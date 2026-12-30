import { APP_DATA_DIRECTORY } from "@elysiatools/contracts/forkPolicy";
import * as Option from "effect/Option";

export type JoinPath = (first: string, ...segments: string[]) => string;

function normalizeConfiguredBaseDir(elysiaHome: Option.Option<string>): Option.Option<string> {
  if (Option.isNone(elysiaHome)) {
    return Option.none();
  }
  const trimmed = elysiaHome.value.trim();
  return trimmed.length > 0 ? Option.some(trimmed) : Option.none();
}

export function resolveDesktopBaseDir(input: {
  readonly homeDirectory: string;
  readonly joinPath: JoinPath;
  readonly elysiaHome: Option.Option<string>;
}): string {
  return Option.getOrElse(normalizeConfiguredBaseDir(input.elysiaHome), () =>
    input.joinPath(input.homeDirectory, APP_DATA_DIRECTORY),
  );
}

export function resolveDesktopStateDir(input: {
  readonly baseDir: string;
  readonly isDevelopment: boolean;
  readonly joinPath: JoinPath;
  readonly elysiaHome: Option.Option<string>;
}): string {
  const useDevSubdir =
    input.isDevelopment && Option.isNone(normalizeConfiguredBaseDir(input.elysiaHome));
  return input.joinPath(input.baseDir, useDevSubdir ? "dev" : "userdata");
}
