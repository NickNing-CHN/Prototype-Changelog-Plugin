import {
  LAYER_NAMES,
  PAGE_UPDATE_LOG_COMPONENT_KEY,
  PAGE_UPDATE_LOG_DETAIL_COMPONENT_KEY,
  PLUGIN_DATA_KEYS,
} from "../shared/constants";
import {
  SCHEMA_VERSION,
  type PageUpdateLogBindingRecord,
  type ParsedTarget,
} from "../shared/types";
import {
  formatLocalDateTime,
  replaceFigmaTargetNodeId,
  safeJsonParse,
} from "../shared/utils";
import { loadFontsInTree } from "./freeze";

interface PageUpdateLogDetailInput {
  page: PageNode;
  binding: PageUpdateLogBindingRecord;
  operationId: string;
  frameId: string;
  frameName: string;
  archiveDate?: string;
  createdAt: string;
  bodyText: string;
  referenceTitle: string;
  referenceUrl: string;
  changelogTargetUrl: string;
}

interface PageUpdateLogDetailResult {
  node: InstanceNode;
  reused: boolean;
}

let cachedDetailComponentPromise: Promise<ComponentNode> | undefined;

export async function appendPageUpdateLogDetail(
  input: PageUpdateLogDetailInput,
): Promise<PageUpdateLogDetailResult> {
  const pageUpdateLog = await requireBoundPageUpdateLog(
    input.page,
    input.binding,
  );
  const slot = uniqueNamed(
    pageUpdateLog.findAllWithCriteria({ types: ["SLOT"] }),
    LAYER_NAMES.pageUpdateLogSlot,
    "Page Update Log",
  );
  const existing = findExistingDetail(slot, input.operationId);
  if (existing?.type === "INSTANCE") {
    return { node: existing, reused: true };
  }

  const detailSource = await createCompatibleDetail(slot);
  const detail = detailSource.detail;
  let inserted = false;

  try {
    const removeDefaultPlaceholder =
      detailSource.template !== undefined &&
      slot.children.length === 1 &&
      !detail.getPluginData(
        PLUGIN_DATA_KEYS.pageUpdateLogDetailRecord,
      ) &&
      isPristineDetail(detail);
    detail.name = LAYER_NAMES.pageUpdateLogDetail;
    const fields = resolveDetailFields(detail);
    await loadFontsInTree(detail);

    setLinkedText(
      fields.frameName,
      input.frameName,
      replaceFigmaTargetNodeId(
        input.binding.targetUrl,
        input.frameId,
      ),
    );
    setText(
      fields.date,
      hasTimePrecision(input.archiveDate)
        ? input.archiveDate
        : formatLocalDateTime(new Date(input.createdAt)),
    );
    setText(fields.body, input.bodyText);

    const hasReference = Boolean(
      input.referenceTitle.trim() && input.referenceUrl.trim(),
    );
    fields.referenceContainer.visible = hasReference;
    if (hasReference) {
      setLinkedText(
        fields.reference,
        input.referenceTitle.trim(),
        input.referenceUrl.trim(),
      );
    }
    setHyperlinkOnCurrentText(
      fields.changelogLink,
      input.changelogTargetUrl,
    );

    detail.setPluginData(
      PLUGIN_DATA_KEYS.pageUpdateLogDetailRecord,
      input.operationId,
    );

    try {
      slot.insertChild(0, detail);
    } catch (error) {
      throw new Error(
        `无法把 PageUpdateLogDetail 插入页面日志 Slot：${errorDetail(error)}`,
      );
    }
    inserted = true;
    if (
      removeDefaultPlaceholder &&
      detailSource.template
    ) {
      try {
        detailSource.template.remove();
      } catch {
        // Figma can invalidate an untouched default Slot child as soon as
        // the first explicit override is inserted. In that case it is
        // already gone and there is nothing left to remove.
      }
    }

    return { node: detail, reused: false };
  } catch (error) {
    if (!detail.removed) detail.remove();
    throw new Error(
      `无法更新当前 Page 的 Page Update Log。${errorDetail(error)}`,
    );
  } finally {
    if (!inserted && !detail.removed) detail.remove();
  }
}

function findExistingDetail(
  slot: SlotNode,
  operationId: string,
): InstanceNode | undefined {
  for (const child of slot.children) {
    if (child.type !== "INSTANCE") continue;
    try {
      if (
        child.getPluginData(
          PLUGIN_DATA_KEYS.pageUpdateLogDetailRecord,
        ) === operationId
      ) {
        return child;
      }
    } catch {
      // A component's untouched default Slot child can be transient.
      // It has no operation record and is safe to skip here.
    }
  }
  return undefined;
}

async function createCompatibleDetail(slot: SlotNode): Promise<{
  detail: InstanceNode;
  template?: InstanceNode;
}> {
  for (const child of slot.children) {
    if (child.type !== "INSTANCE") continue;
    let clone: InstanceNode | undefined;
    try {
      clone = child.clone();
      const main = await clone.getMainComponentAsync();
      if (main?.key === PAGE_UPDATE_LOG_DETAIL_COMPONENT_KEY) {
        return { detail: clone, template: child };
      }
    } catch {
      // Continue to another Slot child or the imported component fallback.
    }
    if (clone && !clone.removed) clone.remove();
  }

  const component = await importPageUpdateLogDetailComponent();
  return { detail: component.createInstance() };
}

export async function bindPageUpdateLog(
  page: PageNode,
  target: ParsedTarget,
  previous?: PageUpdateLogBindingRecord,
): Promise<PageUpdateLogBindingRecord> {
  if (!target.nodeId) {
    throw new Error(
      "Page Update Log 必须使用组件实例的 selection link，链接中需要包含 node-id",
    );
  }
  if (figma.fileKey && target.fileKey !== figma.fileKey) {
    throw new Error("Page Update Log 链接必须来自当前原型文件");
  }

  const node = await figma.getNodeByIdAsync(target.nodeId);
  if (node?.type !== "INSTANCE" || !belongsToPage(node, page)) {
    throw new Error(
      `链接指向的节点不在当前 Page「${page.name}」中，请重新复制该 Page 内 Page Update Log 实例的链接`,
    );
  }
  if (!(await hasMainComponentKey(node, PAGE_UPDATE_LOG_COMPONENT_KEY))) {
    throw new Error(
      "链接指向的节点不是指定的 Page Update Log 组件实例",
    );
  }

  const now = new Date().toISOString();
  const record: PageUpdateLogBindingRecord = {
    schemaVersion: SCHEMA_VERSION,
    pageId: page.id,
    pageName: page.name,
    nodeId: node.id,
    nodeName: node.name,
    targetUrl: target.url,
    targetFileKey: target.fileKey,
    createdAt: previous?.createdAt ?? now,
    updatedAt: now,
  };
  page.setPluginData(
    PLUGIN_DATA_KEYS.pageUpdateLogBinding,
    JSON.stringify(record),
  );
  return record;
}

export async function getPageUpdateLogBinding(
  page: PageNode,
): Promise<PageUpdateLogBindingRecord | undefined> {
  const record = safeJsonParse<PageUpdateLogBindingRecord>(
    page.getPluginData(PLUGIN_DATA_KEYS.pageUpdateLogBinding),
  );
  if (
    !isPageUpdateLogBindingRecord(record) ||
    record.pageId !== page.id
  ) {
    return undefined;
  }

  try {
    await requireBoundPageUpdateLog(page, record);
    return {
      ...record,
      pageName: page.name,
    };
  } catch {
    page.setPluginData(PLUGIN_DATA_KEYS.pageUpdateLogBinding, "");
    return undefined;
  }
}

export async function revealPageUpdateLog(
  page: PageNode,
  binding: PageUpdateLogBindingRecord,
): Promise<void> {
  const node = await requireBoundPageUpdateLog(page, binding);
  figma.currentPage.selection = [node];
  figma.viewport.scrollAndZoomIntoView([node]);
}

async function requireBoundPageUpdateLog(
  page: PageNode,
  binding: PageUpdateLogBindingRecord,
): Promise<InstanceNode> {
  if (binding.pageId !== page.id) {
    throw new Error("Page Update Log 关联不属于当前 Page，请重新绑定");
  }
  const node = await figma.getNodeByIdAsync(binding.nodeId);
  if (
    node?.type !== "INSTANCE" ||
    !belongsToPage(node, page) ||
    !(await hasMainComponentKey(node, PAGE_UPDATE_LOG_COMPONENT_KEY))
  ) {
    throw new Error(
      "当前 Page 已关联的 Page Update Log 不存在或组件已变化，请重新绑定",
    );
  }
  return node;
}

async function hasMainComponentKey(
  instance: InstanceNode,
  key: string,
): Promise<boolean> {
  const main = await instance.getMainComponentAsync();
  return main?.key === key;
}

async function importPageUpdateLogDetailComponent(): Promise<ComponentNode> {
  try {
    cachedDetailComponentPromise ??= loadCachedOrImportDetailComponent();
    const component = await cachedDetailComponentPromise;
    if (component.removed) {
      cachedDetailComponentPromise = undefined;
      return importPageUpdateLogDetailComponent();
    }
    return component;
  } catch (error) {
    cachedDetailComponentPromise = undefined;
    throw new Error(
      `无法加载 PageUpdateLogDetail 组件。请确认组件已发布且你有访问权限。${errorDetail(error)}`,
    );
  }
}

async function loadCachedOrImportDetailComponent(): Promise<ComponentNode> {
  const cachedNodeId = figma.root.getPluginData(
    PLUGIN_DATA_KEYS.pageUpdateLogDetailComponentNodeId,
  );
  if (cachedNodeId) {
    const node = await figma.getNodeByIdAsync(cachedNodeId);
    if (
      node?.type === "COMPONENT" &&
      node.key === PAGE_UPDATE_LOG_DETAIL_COMPONENT_KEY
    ) {
      return node;
    }
    figma.root.setPluginData(
      PLUGIN_DATA_KEYS.pageUpdateLogDetailComponentNodeId,
      "",
    );
  }

  const component = await figma.importComponentByKeyAsync(
    PAGE_UPDATE_LOG_DETAIL_COMPONENT_KEY,
  );
  figma.root.setPluginData(
    PLUGIN_DATA_KEYS.pageUpdateLogDetailComponentNodeId,
    component.id,
  );
  return component;
}

function resolveDetailFields(instance: InstanceNode): {
  frameName: TextNode;
  date: TextNode;
  body: TextNode;
  referenceContainer: FrameNode;
  reference: TextNode;
  changelogLink: TextNode;
} {
  const texts = instance.findAllWithCriteria({ types: ["TEXT"] });
  const frames = instance.findAllWithCriteria({ types: ["FRAME"] });
  const frameName = uniqueNamed(
    texts,
    LAYER_NAMES.pageUpdateFrameName,
    "PageUpdateLogDetail",
  );
  const date = uniqueNamed(
    texts,
    LAYER_NAMES.pageUpdateDate,
    "PageUpdateLogDetail",
  );
  const body = uniqueNamed(
    texts,
    LAYER_NAMES.pageUpdateBody,
    "PageUpdateLogDetail",
  );
  const referenceContainer = uniqueNamed(
    frames,
    LAYER_NAMES.pageUpdateReferenceContainer,
    "PageUpdateLogDetail",
  );
  const referenceMatches = referenceContainer
    .findAllWithCriteria({ types: ["TEXT"] })
    .filter((node) => node.name === LAYER_NAMES.pageUpdateReferenceText);
  if (referenceMatches.length !== 1 || !referenceMatches[0]) {
    throw new Error(
      `PageUpdateLogDetail 结构已变化：参考链接图层“${LAYER_NAMES.pageUpdateReferenceText}”应有且仅有一个，实际找到 ${referenceMatches.length} 个`,
    );
  }
  const changelogLink = uniqueNamed(
    texts,
    LAYER_NAMES.pageUpdateChangelogLink,
    "PageUpdateLogDetail",
  );

  return {
    frameName,
    date,
    body,
    referenceContainer,
    reference: referenceMatches[0],
    changelogLink,
  };
}

function isPristineDetail(detail: InstanceNode): boolean {
  const texts = detail.findAllWithCriteria({ types: ["TEXT"] });
  const expected = [
    [LAYER_NAMES.pageUpdateFrameName, "Frame Name"],
    [LAYER_NAMES.pageUpdateDate, "2026/01/01"],
    [LAYER_NAMES.pageUpdateBody, "Body text"],
    [LAYER_NAMES.pageUpdateReferenceText, "Supporting links"],
    [LAYER_NAMES.pageUpdateChangelogLink, "Change log Link"],
  ] as const;
  const pristine = expected.every(
    ([name, value]) =>
      texts.filter(
        (text) => text.name === name && text.characters === value,
      ).length === 1,
  );
  return pristine;
}

function uniqueNamed<T extends SceneNode>(
  nodes: T[],
  name: string,
  componentName: string,
): T {
  const matches = nodes.filter((node) => node.name === name);
  if (matches.length !== 1 || !matches[0]) {
    throw new Error(
      `${componentName} 结构已变化：图层“${name}”应有且仅有一个，实际找到 ${matches.length} 个`,
    );
  }
  return matches[0];
}

function setText(node: TextNode, value: string): void {
  node.characters = value;
}

function setLinkedText(node: TextNode, title: string, url: string): void {
  node.characters = title;
  node.setRangeHyperlink(0, title.length, { type: "URL", value: url });
}

function setHyperlinkOnCurrentText(node: TextNode, url: string): void {
  if (!node.characters) {
    throw new Error("PageUpdateLogDetail 的 Changelog Link 文本为空");
  }
  node.setRangeHyperlink(0, node.characters.length, {
    type: "URL",
    value: url,
  });
}

function hasTimePrecision(value: string | undefined): value is string {
  return Boolean(value && /\d{2}:\d{2}:\d{2}$/.test(value));
}

function belongsToPage(node: BaseNode, page: PageNode): boolean {
  let current: BaseNode | null = node;
  while (current && current.type !== "PAGE") current = current.parent;
  return current?.id === page.id;
}

function isPageUpdateLogBindingRecord(
  value: unknown,
): value is PageUpdateLogBindingRecord {
  if (!value || typeof value !== "object") return false;
  const record = value as Partial<PageUpdateLogBindingRecord>;
  return (
    record.schemaVersion === SCHEMA_VERSION &&
    typeof record.pageId === "string" &&
    typeof record.pageName === "string" &&
    typeof record.nodeId === "string" &&
    typeof record.nodeName === "string" &&
    typeof record.targetUrl === "string" &&
    typeof record.targetFileKey === "string" &&
    typeof record.createdAt === "string" &&
    typeof record.updatedAt === "string"
  );
}

function errorDetail(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message ? ` 详细信息：${message}` : "";
}
