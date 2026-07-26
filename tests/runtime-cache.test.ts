import {
  afterEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  CHANGELOG_COMPONENT_KEY,
  PLUGIN_DATA_KEYS,
} from "../src/shared/constants";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("component loading", () => {
  it("deduplicates concurrent imports of the same library component", async () => {
    const pluginData = new Map<string, string>();
    const component = {
      id: "component:1",
      key: CHANGELOG_COMPONENT_KEY,
      type: "COMPONENT",
    } as ComponentNode;
    const importComponentByKeyAsync = vi
      .fn()
      .mockResolvedValue(component);

    vi.stubGlobal("figma", {
      root: {
        getPluginData: (key: string) => pluginData.get(key) ?? "",
        setPluginData: (key: string, value: string) => {
          pluginData.set(key, value);
        },
      },
      getNodeByIdAsync: vi.fn().mockResolvedValue(null),
      importComponentByKeyAsync,
    });

    const { getLibraryComponent } = await import(
      "../src/plugin/component-library"
    );
    const [first, second] = await Promise.all([
      getLibraryComponent("changelog"),
      getLibraryComponent("changelog"),
    ]);

    expect(first).toBe(component);
    expect(second).toBe(component);
    expect(importComponentByKeyAsync).toHaveBeenCalledTimes(1);
    expect(
      pluginData.get(PLUGIN_DATA_KEYS.componentNodeId),
    ).toBe(component.id);
  });

  it("clears a failed request so a later component import can retry", async () => {
    const component = {
      id: "component:2",
      key: CHANGELOG_COMPONENT_KEY,
      type: "COMPONENT",
    } as ComponentNode;
    const importComponentByKeyAsync = vi
      .fn()
      .mockRejectedValueOnce(new Error("temporary failure"))
      .mockResolvedValueOnce(component);

    vi.stubGlobal("figma", {
      root: {
        getPluginData: () => "",
        setPluginData: vi.fn(),
      },
      getNodeByIdAsync: vi.fn().mockResolvedValue(null),
      importComponentByKeyAsync,
    });

    const { getLibraryComponent } = await import(
      "../src/plugin/component-library"
    );
    await expect(
      getLibraryComponent("changelog"),
    ).rejects.toThrow("temporary failure");
    await expect(
      getLibraryComponent("changelog"),
    ).resolves.toBe(component);
    expect(importComponentByKeyAsync).toHaveBeenCalledTimes(2);
  });
});

describe("font loading", () => {
  it("loads the same font only once during a plugin session", async () => {
    const font = { family: "Inter", style: "Regular" };
    const loadFontAsync = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("figma", {
      mixed: Symbol("mixed"),
      loadFontAsync,
    });
    const text = {
      type: "TEXT",
      characters: "Text",
      getRangeAllFontNames: () => [font],
    } as unknown as TextNode;

    const { loadFontsInTree } = await import(
      "../src/plugin/freeze"
    );
    await Promise.all([
      loadFontsInTree(text),
      loadFontsInTree(text),
    ]);
    await loadFontsInTree(text);

    expect(loadFontAsync).toHaveBeenCalledTimes(1);
    expect(loadFontAsync).toHaveBeenCalledWith(font);
  });

  it("allows a failed font load to be retried", async () => {
    const font = { family: "Inter", style: "Medium" };
    const loadFontAsync = vi
      .fn()
      .mockRejectedValueOnce(new Error("font unavailable"))
      .mockResolvedValueOnce(undefined);
    vi.stubGlobal("figma", {
      mixed: Symbol("mixed"),
      loadFontAsync,
    });
    const text = {
      type: "TEXT",
      characters: "Text",
      getRangeAllFontNames: () => [font],
    } as unknown as TextNode;

    const { loadFontsInTree } = await import(
      "../src/plugin/freeze"
    );
    await expect(loadFontsInTree(text)).rejects.toThrow(
      "font unavailable",
    );
    await expect(loadFontsInTree(text)).resolves.toBeUndefined();
    expect(loadFontAsync).toHaveBeenCalledTimes(2);
  });
});
