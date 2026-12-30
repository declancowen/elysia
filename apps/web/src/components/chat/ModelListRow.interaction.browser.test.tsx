import "~/index.css";
import { page, userEvent } from "vite-plus/test/browser";
import { modelPickerModelKey } from "./modelPickerKeys";
import { render as renderUi } from "../../../test/render";
import { useState } from "react";
import { expect, it, vi } from "vite-plus/test";
import { ProviderDriverKind, ProviderInstanceId } from "@elysiatools/contracts/providerInstance";
import { Combobox, ComboboxList, ComboboxPopup, ComboboxTrigger } from "../ui/combobox";
import { ModelListRow } from "./ModelListRow";

it.each([null, "Start a new chat to use this model"])(
  "toggles a model favorite without selecting it or closing the picker, disabled=%s",
  async (disabledReason) => {
    const selected = vi.fn();
    const model = { slug: "deepseek", name: "DeepSeek" };
    function Picker() {
      const [favorite, setFavorite] = useState(false);
      return (
        <Combobox
          items={[modelPickerModelKey(ProviderInstanceId.make("claudeAgent"), model.slug)]}
          defaultOpen
          onValueChange={selected}
        >
          <ComboboxTrigger>Models</ComboboxTrigger>
          <ComboboxPopup>
            <ComboboxList>
              <ModelListRow
                index={0}
                slug={model.slug}
                name={model.name}
                instanceId={ProviderInstanceId.make("claudeAgent")}
                driverKind={ProviderDriverKind.make("claudeAgent")}
                providerDisplayName="Elysia"
                showProvider={false}
                isSelected={false}
                disabledReason={disabledReason}
                isFavorite={favorite}
                onToggleFavorite={() => setFavorite((value) => !value)}
              />
            </ComboboxList>
          </ComboboxPopup>
        </Combobox>
      );
    }
    await using _screen = await renderUi(<Picker />);
    const star = page.getByRole("button", { name: "Add to favorites", exact: true });
    await expect.element(star).toBeInTheDocument();
    await expect.element(star).toBeEnabled();
    await userEvent.click(star);
    await expect
      .element(page.getByRole("button", { name: "Remove from favorites", exact: true }))
      .toBeInTheDocument();
    await expect.element(page.getByRole("listbox")).toBeInTheDocument();
    expect(selected).not.toHaveBeenCalled();
    await userEvent.click(page.getByRole("button", { name: "Remove from favorites", exact: true }));
    await expect.element(star).toBeInTheDocument();
    if (disabledReason) {
      const row = page.getByRole("option");
      await expect.element(row).toHaveAttribute("aria-disabled", "true");
      (row.element() as HTMLElement).click();
      expect(selected).not.toHaveBeenCalled();
      await expect.element(page.getByRole("listbox")).toBeInTheDocument();
    }
  },
);
