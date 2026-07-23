import {
  CHANGELOG_COMPONENT_KEY,
  COMPONENT_PROPERTY_NAMES,
  LAYER_NAMES,
  PLUGIN_DATA_KEYS,
} from "../shared/constants";
import {
  SCHEMA_VERSION,
  type ArchiveForm,
  type BindingRecord,
  type TempRecord,
} from "../shared/types";
import { formatLocalDate, propertyDisplayName } from "../shared/utils";
import {
  freezePrototypeClone,
  loadFontsInTree,
  materializeComponentNodes,
} from "./freeze";
import { writeTempRecord } from "./persistence";
import { getArchiveContainer } from "./selection";

let cachedComponentPromise: Promise<ComponentNode> | undefined;

export async function generateChangelog(
  content: SceneNode,
  ownerFrame: FrameNode,
  binding: BindingRecord,
  form: ArchiveForm,
): Promise<{ node: InstanceNode; temp: TempRecord }> {
  let instance: InstanceNode | undefined;
  let clone: SceneNode | undefined;
  const archiveDate = formatLocalDate();

  try {
    const archiveContainer = getArchiveContainer(ownerFrame);
    const componentPromise = importChangelogComponent();

    clone = materializeComponentNodes(content.clone());
    appendWithContext(
      archiveContainer,
      clone,
      "无法准备原型副本",
    );
    if (clone.type === "INSTANCE") {
      clone = clone.detachInstance();
    }
    const cloneToFreeze = clone;
    const freezePromise = (async () => {
      await copyResolvedVariableModes(content, cloneToFreeze);
      await freezePrototypeClone(cloneToFreeze);
    })();

    const [componentResult, freezeResult] = await Promise.allSettled([
      componentPromise,
      freezePromise,
    ]);
    if (componentResult.status === "rejected") {
      throw componentResult.reason;
    }
    if (freezeResult.status === "rejected") {
      throw freezeResult.reason;
    }

    const component = componentResult.value;
    const properties = resolveRequiredProperties(
      component.componentPropertyDefinitions,
    );
    instance = component.createInstance();
    instance.name = LAYER_NAMES.changelog;
    appendWithContext(
      archiveContainer,
      instance,
      "无法把 Change Log 放到原型画布",
    );

    instance.setProperties({
      [properties.showReference]: Boolean(form.linkTitle.trim()),
      [properties.latest]: true,
    });

    const fields = resolveTextFields(instance);
    await loadFontsInTree(instance);
    setText(fields.number, form.number.trim());
    setText(fields.body, form.bodyText.trim());
    setText(fields.date, archiveDate);

    if (form.linkTitle.trim() && form.linkUrl.trim()) {
      const title = form.linkTitle.trim();
      setText(fields.link, title);
      fields.link.setRangeHyperlink(0, title.length, {
        type: "URL",
        value: form.linkUrl.trim(),
      });
    }

    clone.x = 0;
    clone.y = 0;

    clearSlot(fields.slot);
    appendWithContext(
      fields.slot,
      clone,
      "无法把冻结后的原型写入 Change Log Slot",
    );
    clone = undefined;

    placeNextToSource(instance, ownerFrame);
    const temp = writeTempRecord(instance, {
      schemaVersion: SCHEMA_VERSION,
      sourceFileIdentity: binding.sourceFileIdentity,
      contentNodeId: content.id,
      contentNodeName: content.name,
      sourceNodeId: ownerFrame.id,
      sourceFrameName: ownerFrame.name,
      targetUrl: binding.targetUrl,
      archiveKey: binding.archiveKey,
      createdAt: new Date().toISOString(),
      archiveDate,
      bodyText: form.bodyText.trim(),
      referenceTitle: form.linkTitle.trim(),
      referenceUrl: form.linkUrl.trim(),
    });

    figma.currentPage.selection = [instance];
    figma.viewport.scrollAndZoomIntoView([instance]);
    return { node: instance, temp };
  } catch (error) {
    clone?.remove();
    instance?.remove();
    throw error;
  }
}

async function importChangelogComponent(): Promise<ComponentNode> {
  try {
    cachedComponentPromise ??= loadCachedOrImportComponent();
    const component = await cachedComponentPromise;
    if (component.removed) {
      cachedComponentPromise = undefined;
      return importChangelogComponent();
    }
    return component;
  } catch (error) {
    cachedComponentPromise = undefined;
    throw new Error(
      `无法加载 Change Log 组件。请确认组件已发布且你有访问权限。${detail(error)}`,
    );
  }
}

async function loadCachedOrImportComponent(): Promise<ComponentNode> {
  const cachedNodeId = figma.root.getPluginData(
    PLUGIN_DATA_KEYS.componentNodeId,
  );
  if (cachedNodeId) {
    const node = await figma.getNodeByIdAsync(cachedNodeId);
    if (
      node?.type === "COMPONENT" &&
      node.key === CHANGELOG_COMPONENT_KEY
    ) {
      return node;
    }
    figma.root.setPluginData(PLUGIN_DATA_KEYS.componentNodeId, "");
  }

  const component = await figma.importComponentByKeyAsync(
    CHANGELOG_COMPONENT_KEY,
  );
  figma.root.setPluginData(
    PLUGIN_DATA_KEYS.componentNodeId,
    component.id,
  );
  return component;
}

function resolveRequiredProperties(
  definitions: ComponentPropertyDefinitions,
): {
  showReference: string;
  latest: string;
  slot: string;
} {
  const showReference = findProperty(
    definitions,
    COMPONENT_PROPERTY_NAMES.showReference,
    "BOOLEAN",
  );
  const latest = findProperty(
    definitions,
    COMPONENT_PROPERTY_NAMES.latest,
    "BOOLEAN",
  );
  const slot = findProperty(
    definitions,
    COMPONENT_PROPERTY_NAMES.prototypeSlot,
    "SLOT",
  );

  const missing = [
    !showReference && "Show reference（BOOLEAN）",
    !latest && "Latest（BOOLEAN）",
    !slot && "Protpype Container（SLOT）",
  ].filter(Boolean);

  if (missing.length > 0 || !showReference || !latest || !slot) {
    throw new Error(`Change Log 组件结构已变化，缺少：${missing.join("、")}`);
  }

  return { showReference, latest, slot };
}

function findProperty(
  definitions: ComponentPropertyDefinitions,
  displayName: string,
  type: ComponentPropertyType,
): string | undefined {
  return Object.entries(definitions).find(
    ([name, definition]) =>
      propertyDisplayName(name) === displayName && definition.type === type,
  )?.[0];
}

function resolveTextFields(instance: InstanceNode): {
  number: TextNode;
  body: TextNode;
  date: TextNode;
  link: TextNode;
  slot: SlotNode;
} {
  const textNodes = instance.findAllWithCriteria({ types: ["TEXT"] });
  const slots = instance.findAllWithCriteria({ types: ["SLOT"] });
  const number = uniqueNamed(textNodes, LAYER_NAMES.number);
  const body = uniqueNamed(textNodes, LAYER_NAMES.body);
  const date = uniqueNamed(textNodes, LAYER_NAMES.date);
  const link = uniqueLinkText(textNodes);
  const slot = uniqueNamed(slots, LAYER_NAMES.slot);

  return { number, body, date, link, slot };
}

function uniqueNamed<T extends SceneNode>(nodes: T[], name: string): T {
  const matches = nodes.filter((node) => node.name === name);
  if (matches.length !== 1 || !matches[0]) {
    throw new Error(
      `Change Log 组件结构已变化：图层“${name}”应有且仅有一个，实际找到 ${matches.length} 个`,
    );
  }
  return matches[0];
}

function uniqueLinkText(nodes: TextNode[]): TextNode {
  const matches = nodes.filter((node) => {
    if (node.name !== LAYER_NAMES.linkText) return false;
    let parent: BaseNode | null = node.parent;
    while (parent && parent.type !== "INSTANCE") {
      if ("name" in parent && parent.name === LAYER_NAMES.linkContainer) {
        return true;
      }
      parent = parent.parent;
    }
    return false;
  });

  if (matches.length !== 1 || !matches[0]) {
    throw new Error(
      `Change Log 组件结构已变化：Link 内的“Text”应有且仅有一个，实际找到 ${matches.length} 个`,
    );
  }
  return matches[0];
}

function setText(node: TextNode, value: string): void {
  node.characters = value;
}

function clearSlot(slot: SlotNode): void {
  for (const child of [...slot.children]) {
    child.remove();
  }
}

function appendWithContext(
  parent: PageNode | SectionNode | SlotNode,
  child: SceneNode,
  context: string,
): void {
  try {
    parent.appendChild(child);
  } catch (error) {
    throw new Error(`${context}：${detail(error)}`);
  }
}

async function copyResolvedVariableModes(
  source: SceneNode,
  target: SceneNode,
): Promise<void> {
  await Promise.all(
    Object.entries(source.resolvedVariableModes).map(
      async ([collectionId, modeId]) => {
        const collection =
          await figma.variables.getVariableCollectionByIdAsync(collectionId);
        if (collection) {
          target.setExplicitVariableModeForCollection(collection, modeId);
        }
      },
    ),
  );
}

function placeNextToSource(instance: InstanceNode, source: FrameNode): void {
  const gap = 120;
  instance.x = source.x + source.width + gap;
  instance.y = source.y;
}

function detail(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message ? ` 详细信息：${message}` : "";
}
