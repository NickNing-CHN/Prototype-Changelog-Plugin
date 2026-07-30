import {
  afterEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  CHANGELOG_COMPONENT_KEY,
  CHANGELOG_CONTAINER_COMPONENT_KEY,
  CLIENT_STORAGE_KEYS,
  PAGE_UPDATE_LOG_COMPONENT_KEY,
  PAGE_UPDATE_LOG_DETAIL_COMPONENT_KEY,
  PLUGIN_DATA_KEYS,
} from "../src/shared/constants";
import { emptyForm } from "../src/shared/utils";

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

  it("does not report the same component version again after a restart", async () => {
    const pluginData = new Map<string, string>();
    const assets = [
      {
        key: CHANGELOG_COMPONENT_KEY,
        cacheKey: PLUGIN_DATA_KEYS.componentNodeId,
        changedName: "Updated title",
      },
      {
        key: CHANGELOG_CONTAINER_COMPONENT_KEY,
        cacheKey:
          PLUGIN_DATA_KEYS.changelogContainerComponentNodeId,
        changedName: "Title",
      },
      {
        key: PAGE_UPDATE_LOG_COMPONENT_KEY,
        cacheKey: PLUGIN_DATA_KEYS.pageUpdateLogComponentNodeId,
        changedName: "Title",
      },
      {
        key: PAGE_UPDATE_LOG_DETAIL_COMPONENT_KEY,
        cacheKey:
          PLUGIN_DATA_KEYS.pageUpdateLogDetailComponentNodeId,
        changedName: "Title",
      },
    ];
    const cachedComponents = new Map<string, ComponentNode>();
    for (const [index, asset] of assets.entries()) {
      const component = makeExportableComponent(
        `cached:${index}`,
        asset.key,
        "Title",
        index,
      );
      cachedComponents.set(component.id, component);
      pluginData.set(asset.cacheKey, component.id);
    }

    let importGeneration = 1;
    const importComponentByKeyAsync = vi.fn(
      async (key: string) => {
        const asset = assets.find((item) => item.key === key);
        if (!asset) throw new Error("Unknown component key");
        return makeExportableComponent(
          `imported:${importGeneration}:${key}`,
          key,
          asset.changedName,
          importGeneration * 100,
        );
      },
    );
    vi.stubGlobal("figma", {
      root: {
        getPluginData: (key: string) => pluginData.get(key) ?? "",
        setPluginData: (key: string, value: string) => {
          pluginData.set(key, value);
        },
      },
      getNodeByIdAsync: vi.fn(
        async (id: string) => cachedComponents.get(id) ?? null,
      ),
      importComponentByKeyAsync,
    });

    const firstSession = await import(
      "../src/plugin/component-library"
    );
    const update = await firstSession.checkComponentUpdates();
    expect(update.changedAssets).toEqual(["changelog"]);

    await firstSession.applyComponentUpdates();
    expect(
      pluginData.get(PLUGIN_DATA_KEYS.pendingComponentUpdates),
    ).toBe("");
    expect(
      pluginData.get(PLUGIN_DATA_KEYS.componentFingerprints),
    ).toContain("semantic-v2:");

    vi.resetModules();
    importGeneration = 2;
    const secondSession = await import(
      "../src/plugin/component-library"
    );
    const recheck = await secondSession.checkComponentUpdates();

    expect(recheck.changedAssets).toEqual([]);
    expect(recheck.changedLabels).toEqual([]);
  });

  it("migrates legacy fingerprints without creating a false update", async () => {
    const pluginData = new Map<string, string>();
    const assets = [
      [CHANGELOG_COMPONENT_KEY, PLUGIN_DATA_KEYS.componentNodeId],
      [
        CHANGELOG_CONTAINER_COMPONENT_KEY,
        PLUGIN_DATA_KEYS.changelogContainerComponentNodeId,
      ],
      [
        PAGE_UPDATE_LOG_COMPONENT_KEY,
        PLUGIN_DATA_KEYS.pageUpdateLogComponentNodeId,
      ],
      [
        PAGE_UPDATE_LOG_DETAIL_COMPONENT_KEY,
        PLUGIN_DATA_KEYS.pageUpdateLogDetailComponentNodeId,
      ],
    ] as const;
    const cachedComponents = new Map<string, ComponentNode>();
    const legacyFingerprints: Record<string, string> = {};
    for (const [index, [key, cacheKey]] of assets.entries()) {
      const component = makeExportableComponent(
        `legacy:${index}`,
        key,
        "Title",
        index,
      );
      cachedComponents.set(component.id, component);
      pluginData.set(cacheKey, component.id);
    }
    for (const assetId of [
      "changelog",
      "changelog-container",
      "page-update-log",
      "page-update-log-detail",
    ]) {
      legacyFingerprints[assetId] = "100:old:hash";
    }
    pluginData.set(
      PLUGIN_DATA_KEYS.componentFingerprints,
      JSON.stringify(legacyFingerprints),
    );

    vi.stubGlobal("figma", {
      root: {
        getPluginData: (key: string) => pluginData.get(key) ?? "",
        setPluginData: (key: string, value: string) => {
          pluginData.set(key, value);
        },
      },
      getNodeByIdAsync: vi.fn(
        async (id: string) => cachedComponents.get(id) ?? null,
      ),
      importComponentByKeyAsync: vi.fn(
        async (key: string) =>
          makeExportableComponent(
            `fresh:${key}`,
            key,
            "Title",
            500,
          ),
      ),
    });

    const { checkComponentUpdates } = await import(
      "../src/plugin/component-library"
    );
    const result = await checkComponentUpdates();
    const migrated = JSON.parse(
      pluginData.get(PLUGIN_DATA_KEYS.componentFingerprints) ??
        "{}",
    ) as Record<string, string>;

    expect(result.changedAssets).toEqual([]);
    expect(
      Object.values(migrated).every((value) =>
        value.startsWith("semantic-v2:"),
      ),
    ).toBe(true);
  });
});

function makeExportableComponent(
  id: string,
  key: string,
  childName: string,
  offset: number,
): ComponentNode {
  return {
    id,
    key,
    type: "COMPONENT",
    exportAsync: vi.fn().mockResolvedValue({
      version: `session-${offset}`,
      lastModified: `session-${offset}`,
      document: {
        id,
        type: "COMPONENT",
        name: "Library component",
        absoluteBoundingBox: {
          x: offset,
          y: offset,
          width: 320,
          height: 180,
        },
        children: [
          {
            id: `${id}:child`,
            type: "TEXT",
            name: childName,
            characters: "Body",
            absoluteBoundingBox: {
              x: offset + 10,
              y: offset + 10,
              width: 100,
              height: 20,
            },
          },
        ],
      },
      components: {
        [id]: {
          key,
          name: "Library component",
        },
      },
    }),
  } as unknown as ComponentNode;
}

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

describe("log name preferences", () => {
  it("stores a manual log name on its owner frame", async () => {
    const pluginData = new Map<string, string>();
    const frame = {
      id: "frame:1",
      type: "FRAME",
      name: "Original frame",
      getPluginData: (key: string) => pluginData.get(key) ?? "",
      setPluginData: (key: string, value: string) => {
        pluginData.set(key, value);
      },
    } as unknown as FrameNode;
    const {
      readLogNamePreference,
      saveLogNamePreference,
    } = await import("../src/plugin/persistence");

    saveLogNamePreference(frame, {
      ...emptyForm(),
      logNameMode: "custom",
      customLogName: "商品详情页",
    });

    expect(readLogNamePreference(frame)).toEqual({
      mode: "custom",
      customName: "商品详情页",
    });
    expect(frame.name).toBe("Original frame");
  });

  it("migrates an old shared draft to frame-name mode", async () => {
    vi.stubGlobal("figma", {
      clientStorage: {
        getAsync: vi.fn().mockResolvedValue({
          bodyText: "更新内容",
          linkTitle: "",
          linkUrl: "",
          archiveMode: "image",
        }),
      },
    });
    const { loadSharedDraft } = await import(
      "../src/plugin/persistence"
    );

    await expect(loadSharedDraft("file:1")).resolves.toMatchObject({
      bodyText: "更新内容",
      archiveMode: "image",
      logNameMode: "frame",
      customLogName: "",
    });
  });
});

describe("WeCom robot storage", () => {
  it("migrates the legacy webhook to the first robot", async () => {
    const storage = new Map<string, unknown>([
      [
        CLIENT_STORAGE_KEYS.wecomWebhook,
        "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=legacy",
      ],
    ]);
    const deleteAsync = vi.fn(async (key: string) => {
      storage.delete(key);
    });
    vi.stubGlobal("figma", {
      clientStorage: {
        getAsync: vi.fn(
          async (key: string) => storage.get(key),
        ),
        setAsync: vi.fn(
          async (key: string, value: unknown) => {
            storage.set(key, value);
          },
        ),
        deleteAsync,
      },
    });
    const { loadWecomRobots } = await import(
      "../src/plugin/persistence"
    );

    const robots = await loadWecomRobots();

    expect(robots).toHaveLength(1);
    expect(robots[0]).toMatchObject({
      name: "默认群机器人",
      webhookUrl:
        "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=legacy",
    });
    expect(storage.get(CLIENT_STORAGE_KEYS.wecomRobots)).toEqual(
      robots,
    );
    expect(deleteAsync).toHaveBeenCalledWith(
      CLIENT_STORAGE_KEYS.wecomWebhook,
    );
  });

  it("prefers the robot list after migration", async () => {
    const robots = [
      {
        id: "robot-1",
        name: "设计群",
        webhookUrl:
          "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=current",
      },
    ];
    vi.stubGlobal("figma", {
      clientStorage: {
        getAsync: vi.fn(async (key: string) =>
          key === CLIENT_STORAGE_KEYS.wecomRobots
            ? robots
            : "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=legacy",
        ),
      },
    });
    const { loadWecomRobots } = await import(
      "../src/plugin/persistence"
    );

    await expect(loadWecomRobots()).resolves.toEqual(robots);
  });
});
