import { SidebarSectionDragLabel } from "./SidebarOrderedList";
import { type ReactNode } from "react";
import { ChevronRightIcon } from "~/icons";
import { resolveProjectExpanded, useUiStateStore } from "~/uiStateStore";

export function useSidebarSectionExpansion(key: string) {
  const expanded = useUiStateStore((state) =>
    resolveProjectExpanded(state.projectExpandedById, [key]),
  );
  const setProjectExpanded = useUiStateStore((state) => state.setProjectExpanded);
  return { expanded, setExpanded: (value: boolean) => setProjectExpanded(key, value) };
}

export function SidebarSectionHeader({
  label,
  expanded,
  onToggle,
  indent = 0,
  children,
}: {
  label: string;
  expanded: boolean;
  onToggle: () => void;
  indent?: number;
  children?: ReactNode;
}) {
  const labelClassName =
    "flex h-9 w-full items-center gap-1.5 rounded-md px-2.5 text-left text-sidebar-section font-normal text-sidebar-foreground/70";
  return (
    <div className="group/sidebar-section relative mb-1">
      <SidebarSectionDragLabel
        label={label}
        expanded={expanded}
        onClick={onToggle}
        className={`${labelClassName} cursor-pointer`}
      >
        <span className="saturate-0" style={{ marginInlineStart: indent }}>
          {label}
        </span>
        {!expanded && <ChevronRightIcon aria-hidden className="size-3.5 saturate-0" />}
      </SidebarSectionDragLabel>
      <div className="pointer-events-none absolute top-1/2 right-0.5 z-10 flex -translate-y-1/2 items-center gap-1 opacity-0 group-hover/sidebar-section:pointer-events-auto group-hover/sidebar-section:opacity-100 group-focus-within/sidebar-section:pointer-events-auto group-focus-within/sidebar-section:opacity-100 has-[[aria-expanded=true]]:pointer-events-auto has-[[aria-expanded=true]]:opacity-100 pointer-coarse:pointer-events-auto pointer-coarse:opacity-100">
        {children}
      </div>
    </div>
  );
}
