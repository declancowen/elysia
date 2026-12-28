import { cn } from "~/lib/utils";

export const SIDEBAR_TREE_ROW_CLASS_NAME =
  "relative py-0.5 ps-[calc(var(--sidebar-row-content-inset)+(--spacing(5))+4px)]";

export function SidebarTreeConnector({ first, last }: { first: boolean; last: boolean }) {
  return (
    <span
      aria-hidden
      className="pointer-events-none absolute inset-y-0 start-[calc(var(--sidebar-row-content-inset)+(--spacing(2)))] w-3 text-sidebar-foreground opacity-20"
    >
      {!last ? (
        <span
          className={cn("absolute start-0 bottom-0 w-px bg-current", first ? "top-0.5" : "top-0")}
        />
      ) : null}
      <span
        className={cn(
          "absolute start-0 w-full rounded-es-md border-s border-b border-current",
          first ? "top-0.5 h-[calc(50%-2px)]" : "top-0 h-1/2",
        )}
      />
    </span>
  );
}
