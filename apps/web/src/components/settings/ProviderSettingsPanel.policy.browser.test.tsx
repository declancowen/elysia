import { EnvironmentId } from "@elysiatools/contracts/baseSchemas";
import { expect, it } from "vite-plus/test";
import { render } from "../../../test/render";
import { EnvironmentProviderSettings } from "./ProviderSettingsPanel";

it.each([true, false])(
  "keeps provider accounts native-only while disconnected with readOnly=%s",
  async (readOnly) => {
    await using screen = await render(
      <EnvironmentProviderSettings
        environmentId={EnvironmentId.make("native-policy-fixture")}
        environmentLabel="Elysia"
        readOnly={readOnly}
        onOpenInstance={() => {}}
      />,
    );
    await expect
      .element(screen.getByRole("button", { name: "Add provider", exact: true }))
      .not.toBeInTheDocument();
    await expect.element(screen.getByRole("dialog")).not.toBeInTheDocument();
    await expect
      .element(screen.getByRole("heading", { name: "Elysia CLI", exact: true }))
      .toBeVisible();
    expect(screen.container.querySelector('input[placeholder="codex"]')).toBeNull();
  },
);
