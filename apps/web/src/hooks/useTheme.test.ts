import { afterEach, describe, expect, it, vi } from "vite-plus/test";

function createStorage(overrides: Partial<Storage> = {}): Storage {
  const store = new Map<string, string>();
  return {
    clear: () => store.clear(),
    getItem: (key) => store.get(key) ?? null,
    key: (index) => [...store.keys()][index] ?? null,
    get length() {
      return store.size;
    },
    removeItem: (key) => {
      store.delete(key);
    },
    setItem: (key, value) => {
      store.set(key, value);
    },
    ...overrides,
  };
}

afterEach(() => {
  vi.doUnmock("react");
  vi.resetModules();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("theme failure handling", () => {
  it("starts a fresh install in Midnight dark without writing over saved preferences", async () => {
    const storage = createStorage();
    vi.stubGlobal("window", { localStorage: storage, matchMedia: () => ({ matches: false }) });
    const { readThemePreference, readAppearanceModePreference } = await import("./useTheme");
    expect(readThemePreference()).toBe("midnight");
    expect(readAppearanceModePreference(readThemePreference())).toBe("dark");
    expect(storage.length).toBe(0);
  });

  it.each(["light", "dark"] as const)(
    "uses Midnight when %s mode is selected without a saved theme",
    async (mode) => {
      const storage = createStorage();
      storage.setItem("elysia:theme-appearance-mode", mode);
      vi.stubGlobal("window", { localStorage: storage });
      const { readThemePreference, readAppearanceModePreference } = await import("./useTheme");
      const { getThemeDefinition, getThemeColorsForMode, resolveThemeHalf } =
        await import("../themePalette");
      const theme = readThemePreference();
      expect(theme).toBe("midnight");
      expect(readAppearanceModePreference(theme)).toBe(mode);
      expect(resolveThemeHalf(theme, null, mode)).toBe("midnight");
      expect(getThemeColorsForMode(getThemeDefinition(theme)!, mode)).not.toBeNull();
      expect(storage.getItem("elysia:theme")).toBeNull();
    },
  );

  it.each(["default", "graphite", "paper", "light", "dark", "system"])(
    "preserves the saved %s theme on startup",
    async (theme) => {
      const storage = createStorage();
      storage.setItem("elysia:theme", theme);
      storage.setItem("elysia:theme-appearance-mode", "light");
      vi.stubGlobal("window", { localStorage: storage });
      const { readThemePreference, readAppearanceModePreference } = await import("./useTheme");
      expect(readThemePreference()).toBe(theme);
      expect(readAppearanceModePreference(theme)).toBe("light");
    },
  );

  it("reads the persisted T3 Chat theme preference", async () => {
    vi.stubGlobal("window", {
      localStorage: createStorage({
        getItem: () => "t3-chat",
      }),
    });

    const { readThemePreference } = await import("./useTheme");

    expect(readThemePreference()).toBe("default");
  });

  it("falls back during initial theme application and logs only safe attributes", async () => {
    const cause = new Error("private browsing storage failure");
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("window", {
      localStorage: createStorage({
        getItem: () => {
          throw cause;
        },
      }),
      matchMedia: () => ({ matches: false }),
    });
    vi.stubGlobal("requestAnimationFrame", vi.fn());
    vi.stubGlobal("document", {
      documentElement: {
        classList: { toggle: vi.fn() },
      },
    });

    await expect(import("./useTheme")).resolves.toBeDefined();

    expect(errorLog).toHaveBeenCalledWith(
      "Failed to read theme preference for elysia:theme.",
      expect.objectContaining({
        operation: "read",
        storageKey: "elysia:theme",
        errorTag: "ThemeStorageError",
      }),
    );
    const attributes = errorLog.mock.calls[0]?.[1];
    expect(attributes).not.toHaveProperty("cause");
    expect(JSON.stringify(attributes)).not.toContain(cause.message);
  });

  it("retries failed reads on subscription and storage events without duplicate reports", async () => {
    const cause = new Error("persistent storage failure");
    const themeGetItem = vi.fn((): string | null => {
      throw cause;
    });
    const getItem = vi.fn((key: string) => (key === "elysia:theme" ? themeGetItem() : null));
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    let readSnapshot: (() => unknown) | undefined;
    let subscribeToTheme: ((listener: () => void) => () => void) | undefined;
    let storageHandler: ((event: StorageEvent) => void) | undefined;
    vi.doMock("react", async (importOriginal) => ({
      ...(await importOriginal<typeof import("react")>()),
      useCallback: <A>(callback: A) => callback,
      useEffect: () => undefined,
      useSyncExternalStore: (
        subscribe: (listener: () => void) => () => void,
        getSnapshot: () => unknown,
      ) => {
        subscribeToTheme = subscribe;
        readSnapshot = getSnapshot;
        return getSnapshot();
      },
    }));
    vi.stubGlobal("window", {
      addEventListener: (type: string, listener: (event: StorageEvent) => void) => {
        if (type === "storage") storageHandler = listener;
      },
      localStorage: createStorage({ getItem }),
      matchMedia: () => ({
        matches: false,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }),
      removeEventListener: () => undefined,
    });

    const { useTheme } = await import("./useTheme");
    useTheme();
    readSnapshot?.();
    readSnapshot?.();

    expect(themeGetItem).toHaveBeenCalledTimes(1);
    expect(errorLog).toHaveBeenCalledTimes(1);

    const unsubscribe = subscribeToTheme?.(() => undefined);
    expect(themeGetItem).toHaveBeenCalledTimes(2);
    expect(errorLog).toHaveBeenCalledTimes(1);
    readSnapshot?.();
    storageHandler?.({ key: "unrelated-preference" } as StorageEvent);
    readSnapshot?.();
    expect(themeGetItem).toHaveBeenCalledTimes(2);
    storageHandler?.({ key: "elysia:theme" } as StorageEvent);
    readSnapshot?.();

    expect(themeGetItem).toHaveBeenCalledTimes(3);
    expect(errorLog).toHaveBeenCalledTimes(1);

    themeGetItem.mockReturnValueOnce("midnight");
    storageHandler?.({ key: "elysia:theme" } as StorageEvent);
    readSnapshot?.();
    expect(themeGetItem).toHaveBeenCalledTimes(4);
    expect(errorLog).toHaveBeenCalledTimes(1);
    storageHandler?.({ key: "elysia:theme" } as StorageEvent);
    readSnapshot?.();
    expect(themeGetItem).toHaveBeenCalledTimes(5);
    expect(errorLog).toHaveBeenCalledTimes(2);
    unsubscribe?.();
  });
});
