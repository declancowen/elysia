import "./sidebarTree.css";

export const SIDEBAR_TREE_ROW_CLASS_NAME = "relative py-0.5 ps-8";

export function SidebarProjectTreeConnector() {
  return <span aria-hidden data-sidebar-tree-project-connector="" />;
}

export function SidebarTreeConnector({ first, last }: { first: boolean; last: boolean }) {
  return (
    <span aria-hidden data-sidebar-tree-connector="" data-first={first}>
      {!last ? <span data-sidebar-tree-spine="" /> : null}
      <span data-sidebar-tree-branch="" />
    </span>
  );
}
