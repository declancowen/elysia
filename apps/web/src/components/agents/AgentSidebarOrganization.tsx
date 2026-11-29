import { T, useGT } from "gt-react";
import { FolderClosedIcon, Edit03Icon, MoreHorizontalIcon, PinIcon, Trash2Icon } from "../../icons";
import { randomUUID } from "../../lib/utils";
import { useState, type ReactNode } from "react";
import { scopedProjectKey, scopeProjectRef } from "@elysiatools/client-runtime/environment";
import { Button } from "../ui/button";
import {
  Menu,
  MenuItem,
  MenuPopup,
  MenuTrigger,
  MenuRadioItem,
  MenuRadioGroup,
  MenuSeparator,
} from "../ui/menu";
import {
  Dialog,
  DialogPopup,
  DialogHeader,
  DialogTitle,
  DialogPanel,
  DialogFooter,
} from "../ui/dialog";
import { Input } from "../ui/input";
import {
  SidebarOrderedList,
  SidebarOrderedRow,
  SidebarSectionDragLabel,
} from "../sidebar/SidebarOrderedList";
import {
  orderAgents,
  removeAgentSection,
  reorderAgentPins,
  toggleAgentPinned,
  useAgentSidebarPreferences,
  type AgentSection,
} from "./agentSidebarPreferences";
import { type AgentRosterEntry } from "./useAgents";

const agentSidebarKey = (agent: AgentRosterEntry) =>
  scopedProjectKey(scopeProjectRef(agent.project.environmentId, agent.project.id));
export function AgentSectionDialog({
  section,
  onClose,
}: {
  section?: AgentSection;
  onClose: () => void;
}) {
  const gt = useGT();
  const [name, setName] = useState(section?.name ?? "");
  const save = () => {
    if (!name.trim()) return;
    useAgentSidebarPreferences.setState((s) => ({
      sections: section
        ? s.sections.map((item) => (item.id === section.id ? { ...item, name: name.trim() } : item))
        : [...s.sections, { id: randomUUID(), name: name.trim() }],
    }));
    onClose();
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPopup>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <DialogHeader>
            <DialogTitle>{section ? gt("Rename section") : gt("New section")}</DialogTitle>
          </DialogHeader>
          <DialogPanel>
            <label className="flex flex-col gap-2 text-sm">
              <span>
                <T>Section name</T>
              </span>
              <Input
                autoFocus
                aria-label={gt("Section name")}
                maxLength={80}
                value={name}
                onValueChange={setName}
              />
            </label>
          </DialogPanel>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              <T>Cancel</T>
            </Button>
            <Button type="submit" disabled={!name.trim()}>
              {section ? gt("Save") : gt("Create section")}
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}
export function AgentOrganizationMenuItems({ agent }: { agent: AgentRosterEntry }) {
  const gt = useGT();
  const key = agentSidebarKey(agent);
  const prefs = useAgentSidebarPreferences();
  return (
    <>
      <MenuItem onClick={() => toggleAgentPinned(key)}>
        <PinIcon />
        {prefs.pinned.includes(key) ? gt("Unpin") : gt("Pin")}{" "}
        {agent.project.agentProfile?.group ? "channel" : "agent"}
      </MenuItem>
      {prefs.sections.length ? (
        <>
          <MenuSeparator />
          <MenuRadioGroup
            value={prefs.assignment[key] ?? ""}
            onValueChange={(value) =>
              useAgentSidebarPreferences.setState((s) => ({
                assignment: { ...s.assignment, [key]: value },
              }))
            }
          >
            <MenuRadioItem value="">
              <FolderClosedIcon />
              <T>No section</T>
            </MenuRadioItem>
            {prefs.sections.map((section) => (
              <MenuRadioItem value={section.id} key={section.id}>
                <FolderClosedIcon />
                {section.name}
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
        </>
      ) : null}
    </>
  );
}
export function AgentSidebarSections({
  agents,
  renderRow,
  updatedAt,
}: {
  agents: readonly AgentRosterEntry[];
  renderRow: (agent: AgentRosterEntry, pinned: boolean) => ReactNode;
  updatedAt?: (agent: AgentRosterEntry) => string;
}) {
  const gt = useGT();
  const prefs = useAgentSidebarPreferences();
  const [editing, setEditing] = useState<AgentSection | null>(null);
  const [menuSection, setMenuSection] = useState<string | null>(null);
  const [contextPoint, setContextPoint] = useState<{ x: number; y: number } | null>(null);
  const entries = agents.map((agent) => ({
    agent,
    key: agentSidebarKey(agent),
    name: agent.project.title,
    updated: updatedAt?.(agent) ?? agent.thread?.updatedAt ?? agent.project.updatedAt,
  }));
  const entriesByKey = new Map(entries.map((item) => [item.key, item]));
  const pinned = prefs.pinned.flatMap((key) => {
    const item = entriesByKey.get(key);
    return item ? [item] : [];
  });
  const renderSection = (section: { id: string; name: string }) => {
    const rows = orderAgents(
      entries.filter(
        (item) =>
          !prefs.pinned.includes(item.key) && (prefs.assignment[item.key] ?? "") === section.id,
      ),
    );
    if (!rows.length && !section.name) return null;
    return (
      <section className="space-y-1" aria-label={section.name || gt("Agents")}>
        {section.name ? (
          <Menu
            open={menuSection === section.id}
            onOpenChange={(open) => {
              setMenuSection(open ? section.id : null);
              if (!open) setContextPoint(null);
            }}
          >
            <div
              onContextMenu={(event) => {
                event.preventDefault();
                event.stopPropagation();
                setContextPoint({ x: event.clientX, y: event.clientY });
                setMenuSection(section.id);
              }}
              className="flex min-h-8 items-center rounded-md hover:bg-sidebar-row-hover focus-within:bg-sidebar-row-hover has-[[data-sidebar-dragging]]:bg-sidebar-row-hover"
            >
              <SidebarSectionDragLabel
                label={section.name}
                className="flex h-8 min-w-0 flex-1 cursor-pointer items-center truncate rounded-md px-2.5 text-left text-xs text-sidebar-muted-foreground"
              />
              <MenuTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label={gt("Manage {name}", { name: section.name })}
                  />
                }
              >
                <MoreHorizontalIcon />
              </MenuTrigger>
              <MenuPopup
                align={contextPoint ? "start" : "end"}
                anchor={
                  contextPoint
                    ? {
                        getBoundingClientRect: () =>
                          new DOMRect(contextPoint.x, contextPoint.y, 0, 0),
                      }
                    : undefined
                }
              >
                <MenuItem
                  onClick={() =>
                    setEditing(prefs.sections.find((item) => item.id === section.id) ?? null)
                  }
                >
                  <Edit03Icon />
                  <T>Rename section</T>
                </MenuItem>
                <MenuSeparator />
                <MenuItem variant="destructive" onClick={() => removeAgentSection(section.id)}>
                  <Trash2Icon />
                  <T>Delete section</T>
                </MenuItem>
              </MenuPopup>
            </div>
          </Menu>
        ) : null}
        <div className="space-y-1">
          {rows.map((item) => (
            <div key={item.key}>{renderRow(item.agent, false)}</div>
          ))}
        </div>
      </section>
    );
  };
  return (
    <div className="flex flex-col gap-4">
      {pinned.length ? (
        <SidebarOrderedList
          ids={pinned.map((item) => item.key)}
          onReorder={reorderAgentPins}
          layout="grid"
        >
          <section
            aria-label={gt("Pinned agents and channels")}
            role="list"
            className="@container/agent-pins flex flex-wrap justify-center gap-y-2 pt-2"
          >
            {pinned.map((item) => (
              <SidebarOrderedRow
                id={item.key}
                key={item.key}
                className="min-w-0 basis-1/3 px-1 @[24rem]/agent-pins:basis-1/4 @[30rem]/agent-pins:basis-1/5"
              >
                {renderRow(item.agent, true)}
              </SidebarOrderedRow>
            ))}
          </section>
        </SidebarOrderedList>
      ) : null}
      {renderSection({ id: "", name: "" })}
      {prefs.sections.length ? (
        <SidebarOrderedList
          ids={prefs.sections.map((section) => section.id)}
          onReorder={(ids) =>
            useAgentSidebarPreferences.setState((state) => ({
              sections: ids.flatMap((id) => state.sections.filter((section) => section.id === id)),
            }))
          }
        >
          <div className="space-y-2" role="list">
            {prefs.sections.map((section) => (
              <SidebarOrderedRow id={section.id} key={section.id}>
                {renderSection(section)}
              </SidebarOrderedRow>
            ))}
          </div>
        </SidebarOrderedList>
      ) : null}
      {editing ? <AgentSectionDialog section={editing} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}
