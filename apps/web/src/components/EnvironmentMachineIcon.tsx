import type { EnvironmentMachineKind } from "@elysiatools/contracts/environment";
import { msg, type Msg } from "gt-react";

import {
  CloudIcon,
  HardDriveIcon,
  LaptopIcon,
  MonitorIcon,
  ServerIcon,
  type LucideProps,
} from "~/icons";

import type { FunctionComponent } from "react";

import { LinuxIcon } from "./Icons";

const ICON_BY_KIND: Record<EnvironmentMachineKind, FunctionComponent<LucideProps>> = {
  server: ServerIcon,
  cloud: CloudIcon,
  linux: LinuxIcon,
  desktop: MonitorIcon,
  laptop: LaptopIcon,
  "mac-mini": HardDriveIcon,
  "mac-studio": ServerIcon,
};

export const ENVIRONMENT_MACHINE_KIND_LABELS: Record<EnvironmentMachineKind, string | Msg> = {
  server: msg("Server"),
  cloud: msg("Cloud VM"),
  linux: msg("Linux/WSL"),
  desktop: msg({ context: "machine type" })`Desktop`,
  laptop: msg("Laptop"),
  "mac-mini": msg("Mini PC"),
  "mac-studio": msg("Workstation"),
};
export function environmentMachineIcon(
  kind: EnvironmentMachineKind,
): FunctionComponent<LucideProps> {
  return ICON_BY_KIND[kind];
}
export function EnvironmentMachineIcon({
  kind,
  ...props
}: LucideProps & {
  readonly kind: EnvironmentMachineKind;
}) {
  const Icon = ICON_BY_KIND[kind];
  return <Icon {...props} />;
}
