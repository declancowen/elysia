export type MobileStageLabel = "Alpha" | "Dev" | "Nightly";

export function resolveMobileStageLabel(appVariant: unknown): MobileStageLabel | null {
  if (appVariant === "development") return "Dev";
  // oxlint-disable-next-line elysia/no-untranslated-copy -- release channel names
  if (appVariant === "preview") return "Nightly";
  // oxlint-disable-next-line elysia/no-untranslated-copy -- release channel name
  return "Alpha";
}
