import {
  COMPONENT_PROPERTY_NAMES,
  LAYER_NAMES,
} from "../shared/constants";
import {
  SCHEMA_VERSION,
  type ArchiveForm,
  type ArchiveOwnerNode,
  type BindingRecord,
  type TempRecord,
} from "../shared/types";
import {
  formatLocalDateTime,
  makeArchiveKey,
  makeFigmaNodeUrl,
  propertyDisplayName,
} from "../shared/utils";
import {
  freezePrototypeClone,
  loadFontsInTree,
  materializeComponentNodes,
} from "./freeze";
import { getLibraryComponent } from "./component-library";
import { getFileIdentity, writeTempRecord } from "./persistence";
import { getArchiveContainer } from "./selection";

export async function generateInitialChangelogContainer(
  ownerFrame: ArchiveOwnerNode,
  targetUrl: string,
  creatorName: string,
  logFrameName: string,
  bodyText: string,
  insertUpdateLogs: boolean,
): Promise<{ node: InstanceNode; temp: TempRecord }> {
  let container: InstanceNode | undefined;
  let prototypeClone: SceneNode | undefined;
  let initialChangelog: InstanceNode | undefined;
  const archiveDate = formatLocalDateTime();

  try {
    const fileKey = figma.fileKey;
    if (!fileKey) {
      throw new Error(
        "当前插件无法读取文件 key，请重新导入启用了 Private Plugin API 的 manifest.json",
      );
    }
    const archiveContainer = getArchiveContainer(ownerFrame);
    const componentPromise = Promise.all([
      importChangelogContainerComponent(),
      importChangelogComponent(),
    ]).then(([containerComponent, recordComponent]) => ({
      containerComponent,
      recordComponent,
    }));

    prototypeClone = materializeComponentNodes(ownerFrame.clone());
    appendWithContext(
      archiveContainer,
      prototypeClone,
      "无法准备初始版本原型副本",
    );
    if (prototypeClone.type === "INSTANCE") {
      prototypeClone = prototypeClone.detachInstance();
    }
    const cloneToFreeze = prototypeClone;
    const freezePromise = (async () => {
      await copyResolvedVariableModes(ownerFrame, cloneToFreeze);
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

    const { containerComponent, recordComponent } =
      componentResult.value;
    container = containerComponent.createInstance();
    container.name = LAYER_NAMES.changelogContainer;
    appendWithContext(
      archiveContainer,
      container,
      "无法把初始 Change Log 放到原型画布",
    );

    initialChangelog = recordComponent.createInstance();
    initialChangelog.name = LAYER_NAMES.changelog;
    const changelogProperties = resolveRequiredProperties(
      recordComponent.componentPropertyDefinitions,
    );
    initialChangelog.setProperties({
      [changelogProperties.showReference]: false,
    });

    await Promise.all([
      loadFontsInTree(container),
      loadFontsInTree(initialChangelog),
    ]);
    const containerFields = resolveContainerFields(container);
    const changelogFields = resolveTextFields(initialChangelog);
    const frameLink = makeFigmaNodeUrl(
      fileKey,
      ownerFrame.id,
      ownerFrame.name,
    );
    setText(containerFields.frameName, logFrameName);
    setHyperlinkOnCurrentText(
      containerFields.goTo,
      frameLink,
      "go-to",
    );
    setText(changelogFields.number, archiveDate);
    setText(changelogFields.body, bodyText);
    setText(changelogFields.creatorName, creatorName);

    prototypeClone.x = 0;
    prototypeClone.y = 0;
    clearSlot(changelogFields.slot);
    appendWithContext(
      changelogFields.slot,
      prototypeClone,
      "无法把初始版本原型写入 Change Log Slot",
    );
    prototypeClone = undefined;

    clearSlot(containerFields.slot);
    appendWithContext(
      containerFields.slot,
      initialChangelog,
      "无法把初始版本记录写入 Changelog Slot",
    );

    assertCompleteInitialChangelogContainer({
      container,
      frameName: containerFields.frameName,
      slot: containerFields.slot,
      initialChangelog,
      expectedFrameName: logFrameName,
    });
    initialChangelog = undefined;

    placeNextToSource(container, ownerFrame);
    const temp = writeTempRecord(container, {
      schemaVersion: SCHEMA_VERSION,
      sourceFileIdentity: await getFileIdentity(),
      contentNodeId: ownerFrame.id,
      contentNodeName: ownerFrame.name,
      sourceNodeId: ownerFrame.id,
      sourceFrameName: ownerFrame.name,
      logFrameName,
      targetUrl,
      archiveKey: makeArchiveKey(),
      createdAt: new Date().toISOString(),
      archiveDate,
      creatorName,
      bodyText,
      referenceTitle: "",
      referenceUrl: "",
      insertUpdateLogs,
      kind: "initial-container",
    });

    // Slot 内容写入时 Figma 可能短暂把内部记录作为活动节点。
    // 等待一次微任务后重新选择根容器，确保用户复制的是完整初始目录。
    await Promise.resolve();
    figma.currentPage.selection = [container];
    figma.viewport.scrollAndZoomIntoView([container]);
    return { node: container, temp };
  } catch (error) {
    prototypeClone?.remove();
    initialChangelog?.remove();
    container?.remove();
    throw error;
  }
}

interface InitialChangelogComposition {
  container: InstanceNode;
  frameName: TextNode;
  slot: SlotNode;
  initialChangelog: InstanceNode;
  expectedFrameName: string;
}

function assertCompleteInitialChangelogContainer({
  container,
  frameName,
  slot,
  initialChangelog,
  expectedFrameName,
}: InitialChangelogComposition): void {
  if (
    container.name !== LAYER_NAMES.changelogContainer ||
    frameName.characters !== expectedFrameName ||
    initialChangelog.name !== LAYER_NAMES.changelog ||
    initialChangelog.parent?.id !== slot.id ||
    !slot.children.some((child) => child.id === initialChangelog.id)
  ) {
    throw new Error(
      "初始版本结构生成不完整：必须包含带 Frame name 的 Changelog 容器和一条初始记录",
    );
  }
}

export async function generateChangelog(
  content: SceneNode,
  ownerFrame: ArchiveOwnerNode,
  binding: BindingRecord,
  form: ArchiveForm,
  creatorName: string,
  logFrameName: string,
): Promise<{ node: InstanceNode; temp: TempRecord }> {
  let instance: InstanceNode | undefined;
  let archivedContent: SceneNode | undefined;
  const archiveDate = formatLocalDateTime();

  try {
    const archiveContainer = getArchiveContainer(ownerFrame);
    const componentPromise = importChangelogComponent();
    const archivePromise =
      form.archiveMode === "image"
        ? createPngArchiveNode(content, archiveContainer)
        : createFrozenArchiveNode(content, archiveContainer);

    const [componentResult, archiveResult] = await Promise.allSettled([
      componentPromise,
      archivePromise,
    ]);
    if (archiveResult.status === "fulfilled") {
      archivedContent = archiveResult.value;
    }
    if (componentResult.status === "rejected") {
      throw componentResult.reason;
    }
    if (archiveResult.status === "rejected") {
      throw archiveResult.reason;
    }

    const component = componentResult.value;
    const preparedContent = archiveResult.value;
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
    });

    const fields = resolveTextFields(instance);
    await loadFontsInTree(instance);
    setText(fields.number, archiveDate);
    setText(fields.body, form.bodyText.trim());
    setText(fields.creatorName, creatorName);

    if (form.linkTitle.trim() && form.linkUrl.trim()) {
      const title = form.linkTitle.trim();
      setText(fields.link, title);
      fields.link.setRangeHyperlink(0, title.length, {
        type: "URL",
        value: form.linkUrl.trim(),
      });
    }

    preparedContent.x = 0;
    preparedContent.y = 0;

    clearSlot(fields.slot);
    appendWithContext(
      fields.slot,
      preparedContent,
      form.archiveMode === "image"
        ? "无法把 PNG 图片写入 Change Log Slot"
        : "无法把冻结后的原型写入 Change Log Slot",
    );
    archivedContent = undefined;

    placeNextToSource(instance, ownerFrame);
    const temp = writeTempRecord(instance, {
      schemaVersion: SCHEMA_VERSION,
      sourceFileIdentity: binding.sourceFileIdentity,
      contentNodeId: content.id,
      contentNodeName: content.name,
      sourceNodeId: ownerFrame.id,
      sourceFrameName: ownerFrame.name,
      logFrameName,
      targetUrl: binding.targetUrl,
      archiveKey: binding.archiveKey,
      createdAt: new Date().toISOString(),
      archiveDate,
      creatorName,
      bodyText: form.bodyText.trim(),
      referenceTitle: form.linkTitle.trim(),
      referenceUrl: form.linkUrl.trim(),
      kind: "archive",
    });

    figma.currentPage.selection = [instance];
    figma.viewport.scrollAndZoomIntoView([instance]);
    return { node: instance, temp };
  } catch (error) {
    archivedContent?.remove();
    instance?.remove();
    throw error;
  }
}

async function createFrozenArchiveNode(
  content: SceneNode,
  archiveContainer: PageNode | SectionNode,
): Promise<SceneNode> {
  let clone: SceneNode | undefined;
  try {
    clone = materializeComponentNodes(content.clone());
    appendWithContext(
      archiveContainer,
      clone,
      "无法准备原型副本",
    );
    if (clone.type === "INSTANCE") {
      clone = clone.detachInstance();
    }
    await copyResolvedVariableModes(content, clone);
    await freezePrototypeClone(clone);
    return clone;
  } catch (error) {
    clone?.remove();
    throw error;
  }
}

async function createPngArchiveNode(
  content: SceneNode,
  archiveContainer: PageNode | SectionNode,
): Promise<RectangleNode> {
  let imageNode: RectangleNode | undefined;
  try {
    const bytes = await content.exportAsync({ format: "PNG" });
    const image = figma.createImage(bytes);
    imageNode = figma.createRectangle();
    imageNode.name = `${content.name}（PNG）`;

    const width = Math.max(content.width, 0.01);
    const height = Math.max(content.height, 0.01);
    imageNode.resize(width, height);
    imageNode.fills = [
      {
        type: "IMAGE",
        imageHash: image.hash,
        scaleMode: "FIT",
      },
    ];
    appendWithContext(
      archiveContainer,
      imageNode,
      "无法准备 PNG 图片",
    );
    return imageNode;
  } catch (error) {
    imageNode?.remove();
    throw new Error(`无法将选中图层生成 PNG。${detail(error)}`);
  }
}

async function importChangelogComponent(): Promise<ComponentNode> {
  try {
    return await getLibraryComponent("changelog");
  } catch (error) {
    throw new Error(
      `无法加载 Change Log 组件。请确认组件已发布且你有访问权限。${detail(error)}`,
    );
  }
}

async function importChangelogContainerComponent(): Promise<ComponentNode> {
  try {
    return await getLibraryComponent("changelog-container");
  } catch (error) {
    throw new Error(
      `无法加载 Changelog 容器组件。请确认组件已发布且你有访问权限。${detail(error)}`,
    );
  }
}

function resolveRequiredProperties(
  definitions: ComponentPropertyDefinitions,
): {
  showReference: string;
  slot: string;
} {
  const showReference = findProperty(
    definitions,
    COMPONENT_PROPERTY_NAMES.showReference,
    "BOOLEAN",
  );
  const slot = findProperty(
    definitions,
    COMPONENT_PROPERTY_NAMES.prototypeSlot,
    "SLOT",
  );

  const missing = [
    !showReference && "Show reference（BOOLEAN）",
    !slot && "Protpype Container（SLOT）",
  ].filter(Boolean);

  if (missing.length > 0 || !showReference || !slot) {
    throw new Error(`Change Log 组件结构已变化，缺少：${missing.join("、")}`);
  }

  return { showReference, slot };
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
  link: TextNode;
  creatorName: TextNode;
  slot: SlotNode;
} {
  const textNodes = instance.findAllWithCriteria({ types: ["TEXT"] });
  const slots = instance.findAllWithCriteria({ types: ["SLOT"] });
  const number = uniqueNamed(textNodes, LAYER_NAMES.number);
  const body = uniqueNamed(textNodes, LAYER_NAMES.body);
  const link = uniqueLinkText(textNodes);
  const creatorName = uniqueTextInContainer(
    instance,
    textNodes,
    LAYER_NAMES.creatorContainer,
    LAYER_NAMES.creatorName,
  );
  const slot = uniqueNamed(slots, LAYER_NAMES.slot);

  return { number, body, link, creatorName, slot };
}

function resolveContainerFields(instance: InstanceNode): {
  frameName: TextNode;
  goTo: TextNode;
  slot: SlotNode;
} {
  const texts = instance.findAllWithCriteria({ types: ["TEXT"] });
  const slots = instance.findAllWithCriteria({ types: ["SLOT"] });
  return {
    frameName: uniqueNamed(texts, LAYER_NAMES.changelogFrameName),
    goTo: uniqueNamed(texts, LAYER_NAMES.goTo),
    slot: uniqueNamed(slots, LAYER_NAMES.changelogContainerSlot),
  };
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

function uniqueTextInContainer(
  root: InstanceNode,
  nodes: TextNode[],
  containerName: string,
  textName: string,
): TextNode {
  const matches = nodes.filter((node) => {
    if (node.name !== textName) return false;
    let parent: BaseNode | null = node.parent;
    while (parent && parent.id !== root.id) {
      if (
        "name" in parent &&
        parent.name === containerName
      ) {
        return true;
      }
      parent = parent.parent;
    }
    return false;
  });
  if (matches.length !== 1 || !matches[0]) {
    throw new Error(
      `Change Log 组件结构已变化：${containerName} 内的“${textName}”应有且仅有一个，实际找到 ${matches.length} 个`,
    );
  }
  return matches[0];
}

function setText(node: TextNode, value: string): void {
  node.characters = value;
}

function setHyperlinkOnCurrentText(
  node: TextNode,
  url: string,
  layerName: string,
): void {
  if (!node.characters) {
    throw new Error(`Change Log 的“${layerName}”文本为空`);
  }
  node.setRangeHyperlink(0, node.characters.length, {
    type: "URL",
    value: url,
  });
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

function placeNextToSource(
  instance: InstanceNode,
  source: ArchiveOwnerNode,
): void {
  const gap = 120;
  instance.x = source.x + source.width + gap;
  instance.y = source.y;
}

function detail(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message ? ` 详细信息：${message}` : "";
}
