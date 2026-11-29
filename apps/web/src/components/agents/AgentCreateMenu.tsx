import { T, useGT } from "gt-react";
import { BubblesIcon, ChannelIcon, FolderPlusIcon, PlusIcon } from "../../icons";
import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { useSidebar } from "../ui/sidebar";
import { openAgentDialog, openChannelDialog, useAgentDialogStore } from "./agentDialogStore";
import { useSidebarHoverPreview } from "../sidebar/SidebarHoverPreview";

export function AgentCreateMenu({
  onCreate,
  small = false,
  sections = true,
}: {
  onCreate?: () => void;
  small?: boolean;
  sections?: boolean;
}) {
  const gt = useGT();
  const { isMobile, setOpenMobile } = useSidebar();
  const hover = useSidebarHoverPreview();
  return (
    <>
      <Menu>
        <MenuTrigger
          render={
            <Button
              variant="ghost"
              size={small ? "icon-xs" : "icon-sm"}
              aria-label={gt("New agent, channel or section")}
            />
          }
        >
          <PlusIcon />
        </MenuTrigger>
        <MenuPopup align="end">
          <MenuItem
            onClick={() => {
              onCreate?.();
              openAgentDialog();
              hover?.close();
              if (isMobile) setOpenMobile(false);
            }}
          >
            <BubblesIcon />
            <T>New agent</T>
          </MenuItem>
          <MenuItem
            onClick={() => {
              onCreate?.();
              openChannelDialog();
              hover?.close();
              if (isMobile) setOpenMobile(false);
            }}
          >
            <ChannelIcon />
            <T>New channel</T>
          </MenuItem>
          {sections && (
            <MenuItem
              onClick={() => {
                onCreate?.();
                useAgentDialogStore.setState({ sectionDialogOpen: true });
                hover?.close();
              }}
            >
              <FolderPlusIcon />
              <T>New section</T>
            </MenuItem>
          )}
        </MenuPopup>
      </Menu>
    </>
  );
}
