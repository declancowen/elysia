import { initializeGT } from "gt-react";
import { DEFAULT_LOCALE, SUPPORTED_LOCALES } from "../src/i18n/locales";

// Unit tests use GT's server runtime with the same local defaults as app startup.
initializeGT({ defaultLocale: DEFAULT_LOCALE, locales: [...SUPPORTED_LOCALES] });
