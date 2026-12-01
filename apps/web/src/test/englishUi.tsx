import { GTProvider } from "gt-react";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

export function englishUi(ui: ReactNode) {
  return (
    <GTProvider locale="en" translations={{}}>
      {ui}
    </GTProvider>
  );
}

export const renderEnglishMarkup: typeof renderToStaticMarkup = (ui, options) =>
  renderToStaticMarkup(englishUi(ui), options);
