import {
  COMPONENT_PROPERTY_NAMES,
  LAYER_NAMES,
  PAGE_UPDATE_LOG_COMPONENT_KEY,
  PAGE_UPDATE_LOG_DETAIL_COMPONENT_KEY,
  PLUGIN_DATA_KEYS,
  PROJECT_UPDATE_LOG_PAGE_NAME,
} from "../shared/constants";
import {
  SCHEMA_VERSION,
  type PageUpdateLogBindingRecord,
  type ParsedTarget,
} from "../shared/types";
import { isPageUpdateLogBindingRecord } from "../shared/config-backup";
import {
  formatLocalDateTime,
  makeFigmaNodeUrl,
  isProjectUpdateLogPageName,
  propertyDisplayName,
  replaceFigmaTargetNodeId,
  safeJsonParse,
} from "../shared/utils";
import { getLibraryComponent } from "./component-library";
import { loadFontsInTree } from "./freeze";

interface PageUpdateLogDetailInput {
  page: PageNode;
  binding: PageUpdateLogBindingRecord;
  operationId: string;
  frameId: string;
  frameName: string;
  archiveDate?: string;
  createdAt: string;
  creatorName: string;
  bodyText: string;
  referenceTitle: string;
  referenceUrl: string;
  changelogTargetUrl: string;
}

interface PageUpdateLogDetailResult {
  node: InstanceNode;
  reused: boolean;
}

export async function findAndBindPageUpdateLog(
  page: PageNode,
  previous?: PageUpdateLogBindingRecord,
): Promise<PageUpdateLogBindingRecord | undefined> {
  const candidates = page.children.filter(
    (child): child is InstanceNode => child.type === "INSTANCE",
  );
  const resolved = await Promise.all(
    candidates.map(async (instance) => {
      try {
        return {
          instance,
          main: await instance.getMainComponentAsync(),
        };
      } catch {
        return undefined;
      }
    }),
  );
  const match = resolved.find(
    (candidate) =>
      candidate?.main?.key === PAGE_UPDATE_LOG_COMPONENT_KEY,
  );
  if (!match) return undefined;

  return bindPageUpdateLog(
    page,
    currentFileTarget(match.instance, page),
    previous,
  );
}

export async function getProjectUpdateLogBinding(): Promise<
  PageUpdateLogBindingRecord | undefined
> {
  const record = safeJsonParse<PageUpdateLogBindingRecord>(
    figma.root.getPluginData(
      PLUGIN_DATA_KEYS.projectUpdateLogBinding,
    ),
  );
  if (!isPageUpdateLogBindingRecord(record)) return undefined;

  try {
    await requireBoundPageUpdateLogByRecord(record);
    return record;
  } catch {
    const current = readStoredProjectUpdateLogBinding();
    if (sameStoredBinding(current, record)) {
      figma.root.setPluginData(
        PLUGIN_DATA_KEYS.projectUpdateLogBinding,
        "",
      );
    }
    return undefined;
  }
}

export function readStoredProjectUpdateLogBinding():
  | PageUpdateLogBindingRecord
  | undefined {
  const record = safeJsonParse<unknown>(
    figma.root.getPluginData(
      PLUGIN_DATA_KEYS.projectUpdateLogBinding,
    ),
  );
  return isPageUpdateLogBindingRecord(record)
    ? record
    : undefined;
}

export function readStoredPageUpdateLogBindings():
  PageUpdateLogBindingRecord[] {
  return figma.root.children
    .map((page) =>
      safeJsonParse<unknown>(
        page.getPluginData(
          PLUGIN_DATA_KEYS.pageUpdateLogBinding,
        ),
      ),
    )
    .filter(isPageUpdateLogBindingRecord);
}

export function importStoredUpdateLogBindings(
  projectBinding: PageUpdateLogBindingRecord | undefined,
  pageBindings: PageUpdateLogBindingRecord[],
): { imported: number; skipped: number } {
  let imported = 0;
  let skipped = 0;

  if (projectBinding) {
    figma.root.setPluginData(
      PLUGIN_DATA_KEYS.projectUpdateLogBinding,
      JSON.stringify(projectBinding),
    );
    imported += 1;
  }

  const pages = new Map(
    figma.root.children.map((page) => [page.id, page]),
  );
  for (const binding of pageBindings) {
    const page = pages.get(binding.pageId);
    if (!page) {
      skipped += 1;
      continue;
    }
    page.setPluginData(
      PLUGIN_DATA_KEYS.pageUpdateLogBinding,
      JSON.stringify(binding),
    );
    imported += 1;
  }

  return { imported, skipped };
}

export async function bindProjectUpdateLog(
  target: ParsedTarget,
  previous?: PageUpdateLogBindingRecord,
): Promise<PageUpdateLogBindingRecord> {
  if (!target.nodeId) {
    throw new Error(
      "项目 Update Log 必须使用组件实例的 selection link",
    );
  }
  if (figma.fileKey && target.fileKey !== figma.fileKey) {
    throw new Error("项目 Update Log 链接必须来自当前原型文件");
  }

  const node = await figma.getNodeByIdAsync(target.nodeId);
  const page = node ? owningPage(node) : undefined;
  if (node?.type !== "INSTANCE" || !page) {
    throw new Error("链接没有指向当前文件内的组件实例");
  }
  if (!isProjectUpdateLogPage(page)) {
    throw new Error(
      `项目 Update Log 必须放在名为“${PROJECT_UPDATE_LOG_PAGE_NAME}”的 Page 中`,
    );
  }
  if (!(await hasMainComponentKey(node, PAGE_UPDATE_LOG_COMPONENT_KEY))) {
    throw new Error(
      "链接指向的节点不是指定的 Page Update Log 组件实例",
    );
  }

  const record = makeBindingRecord(
    page,
    node,
    target,
    previous,
  );
  figma.root.setPluginData(
    PLUGIN_DATA_KEYS.projectUpdateLogBinding,
    JSON.stringify(record),
  );
  return record;
}

export async function autoBindOrCreateProjectUpdateLog(
  previous?: PageUpdateLogBindingRecord,
  onStatus?: (
    status: "binding" | "creating-page" | "creating-log",
  ) => Promise<void>,
): Promise<{
  binding: PageUpdateLogBindingRecord;
  node: InstanceNode;
  createdPage: boolean;
  createdLog: boolean;
}> {
  await figma.loadAllPagesAsync();
  let page = figma.root.children.find(isProjectUpdateLogPage);
  let createdPage = false;
  if (!page) {
    await onStatus?.("creating-page");
    page = figma.createPage();
    page.name = "Change Log";
    createdPage = true;
  }

  await onStatus?.("binding");
  const existing = await findPageUpdateLogInstance(page);
  if (existing) {
    const binding = await bindProjectUpdateLog(
      currentFileTarget(existing, page),
      previous,
    );
    return {
      binding,
      node: existing,
      createdPage,
      createdLog: false,
    };
  }

  await onStatus?.("creating-log");
  const created = await createAndBindPageUpdateLog(page);
  const binding = await bindProjectUpdateLog(
    currentFileTarget(created.node, page),
    previous,
  );
  return {
    binding,
    node: created.node,
    createdPage,
    createdLog: true,
  };
}

export async function revealProjectUpdateLog(
  binding: PageUpdateLogBindingRecord,
): Promise<void> {
  const node = await requireBoundPageUpdateLogByRecord(binding);
  const page = owningPage(node);
  if (!page) throw new Error("项目 Update Log 所属 Page 已不存在");
  await figma.setCurrentPageAsync(page);
  page.selection = [node];
  figma.viewport.scrollAndZoomIntoView([node]);
}

export async function createAndBindPageUpdateLog(
  page: PageNode,
  previous?: PageUpdateLogBindingRecord,
): Promise<{
  binding: PageUpdateLogBindingRecord;
  node: InstanceNode;
}> {
  let instance: InstanceNode | undefined;
  try {
    const component = await importPageUpdateLogComponent();
    const pageNameProperty = findTextPropertyByAliases(
      component.componentPropertyDefinitions,
      COMPONENT_PROPERTY_NAMES.pageNameAliases,
    );
    if (!pageNameProperty) {
      throw new Error(
        `Page Update Log 组件缺少页面名称文本属性（支持：${COMPONENT_PROPERTY_NAMES.pageNameAliases.join("、")}）`,
      );
    }

    instance = component.createInstance();
    instance.name = LAYER_NAMES.pageUpdateLog;
    instance.setProperties({
      [pageNameProperty]: page.name,
    });
    page.appendChild(instance);
    placeAtPageEnd(instance, page);

    const binding = await bindPageUpdateLog(
      page,
      currentFileTarget(instance, page),
      previous,
    );
    return { binding, node: instance };
  } catch (error) {
    instance?.remove();
    throw new Error(
      `无法自动创建 Page Update Log。${errorDetail(error)}`,
    );
  }
}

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
    const fields = resolveDetailFields(existing);
    await loadFontsInTree(existing);
    setText(fields.creatorName, input.creatorName);
    return { node: existing, reused: true };
  }

  const detailSource = await createCompatibleDetail(slot);
  const detail = detailSource.detail;
  let inserted = false;

  try {
    const removeDefaultPlaceholder =
      detailSource.template !== undefined &&
      slot.children.length === 1 &&
      isDefaultPlaceholder(detailSource.template);
    detail.name = LAYER_NAMES.pageUpdateLogDetail;
    const fields = resolveDetailFields(detail);
    await loadFontsInTree(detail);

    setText(fields.frameName, input.frameName);
    setHyperlinkOnCurrentText(
      fields.goTo,
      replaceFigmaTargetNodeId(
        input.binding.targetUrl,
        input.frameId,
      ),
      "go-to",
    );
    setText(
      fields.date,
      hasTimePrecision(input.archiveDate)
        ? input.archiveDate
        : formatLocalDateTime(new Date(input.createdAt)),
    );
    setText(fields.body, input.bodyText);
    setText(fields.creatorName, input.creatorName);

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
      "Changelog Link",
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
  let template: InstanceNode | undefined;
  for (const child of slot.children) {
    if (child.type !== "INSTANCE") continue;
    try {
      const main = await child.getMainComponentAsync();
      if (main?.key === PAGE_UPDATE_LOG_DETAIL_COMPONENT_KEY) {
        template = child;
        break;
      }
    } catch {
      // Continue to another Slot child.
    }
  }

  const component = await importPageUpdateLogDetailComponent();
  return { detail: component.createInstance(), template };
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

  const record = makeBindingRecord(page, node, target, previous);
  page.setPluginData(
    PLUGIN_DATA_KEYS.pageUpdateLogBinding,
    JSON.stringify(record),
  );
  return record;
}

export async function getPageUpdateLogBinding(
  page: PageNode,
): Promise<PageUpdateLogBindingRecord | undefined> {
  const record = readStoredPageUpdateLogBinding(page);
  if (!record) return undefined;

  try {
    await requireBoundPageUpdateLog(page, record);
    return {
      ...record,
      pageName: page.name,
    };
  } catch {
    const current = readStoredPageUpdateLogBinding(page);
    if (sameStoredBinding(current, record)) {
      page.setPluginData(PLUGIN_DATA_KEYS.pageUpdateLogBinding, "");
    }
    return undefined;
  }
}

export function readStoredPageUpdateLogBinding(
  page: PageNode,
): PageUpdateLogBindingRecord | undefined {
  const record = safeJsonParse<unknown>(
    page.getPluginData(PLUGIN_DATA_KEYS.pageUpdateLogBinding),
  );
  if (
    !isPageUpdateLogBindingRecord(record) ||
    record.pageId !== page.id
  ) {
    return undefined;
  }
  return {
    ...record,
    pageName: page.name,
  };
}

function sameStoredBinding(
  left: PageUpdateLogBindingRecord | undefined,
  right: PageUpdateLogBindingRecord | undefined,
): boolean {
  return (
    left?.nodeId === right?.nodeId &&
    left?.updatedAt === right?.updatedAt
  );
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

async function requireBoundPageUpdateLogByRecord(
  binding: PageUpdateLogBindingRecord,
): Promise<InstanceNode> {
  const node = await figma.getNodeByIdAsync(binding.nodeId);
  const page = node ? owningPage(node) : undefined;
  if (
    node?.type !== "INSTANCE" ||
    !page ||
    page.id !== binding.pageId ||
    !isProjectUpdateLogPage(page) ||
    !(await hasMainComponentKey(node, PAGE_UPDATE_LOG_COMPONENT_KEY))
  ) {
    throw new Error(
      "项目 Update Log 关联的组件实例不存在或组件已变化",
    );
  }
  return node;
}

async function findPageUpdateLogInstance(
  page: PageNode,
): Promise<InstanceNode | undefined> {
  const candidates = page.children.filter(
    (child): child is InstanceNode => child.type === "INSTANCE",
  );
  for (const instance of candidates) {
    try {
      if (await hasMainComponentKey(instance, PAGE_UPDATE_LOG_COMPONENT_KEY)) {
        return instance;
      }
    } catch {
      // Continue checking the remaining top-level instances.
    }
  }
  return undefined;
}

function makeBindingRecord(
  page: PageNode,
  node: InstanceNode,
  target: ParsedTarget,
  previous?: PageUpdateLogBindingRecord,
): PageUpdateLogBindingRecord {
  const now = new Date().toISOString();
  return {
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
    return await getLibraryComponent("page-update-log-detail");
  } catch (error) {
    throw new Error(
      `无法加载 PageUpdateLogDetail 组件。请确认组件已发布且你有访问权限。${errorDetail(error)}`,
    );
  }
}

async function importPageUpdateLogComponent(): Promise<ComponentNode> {
  try {
    return await getLibraryComponent("page-update-log");
  } catch (error) {
    throw new Error(
      `无法加载 Page Update Log 组件。请确认组件已发布且你有访问权限。${errorDetail(error)}`,
    );
  }
}

function resolveDetailFields(instance: InstanceNode): {
  frameName: TextNode;
  goTo: TextNode;
  date: TextNode;
  body: TextNode;
  creatorName: TextNode;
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
  const goTo = uniqueNamed(
    texts,
    LAYER_NAMES.goTo,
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
  const creatorName = uniqueTextInContainer(
    instance,
    texts,
    LAYER_NAMES.creatorContainer,
    LAYER_NAMES.creatorName,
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
    goTo,
    date,
    body,
    creatorName,
    referenceContainer,
    reference: referenceMatches[0],
    changelogLink,
  };
}

function isPristineDetail(detail: InstanceNode): boolean {
  const texts = detail.findAllWithCriteria({ types: ["TEXT"] });
  const expected = [
    [LAYER_NAMES.pageUpdateFrameName, "Frame Name"],
    [LAYER_NAMES.goTo, "查看原型"],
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

function isDefaultPlaceholder(detail: InstanceNode): boolean {
  try {
    return (
      !detail.getPluginData(
        PLUGIN_DATA_KEYS.pageUpdateLogDetailRecord,
      ) && isPristineDetail(detail)
    );
  } catch {
    // If the existing Slot child cannot be inspected safely, preserve it.
    return false;
  }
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

function uniqueTextInContainer(
  root: InstanceNode,
  nodes: TextNode[],
  containerName: string,
  textName: string,
  componentName: string,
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
      `${componentName} 结构已变化：${containerName} 内的“${textName}”应有且仅有一个，实际找到 ${matches.length} 个`,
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

function setHyperlinkOnCurrentText(
  node: TextNode,
  url: string,
  layerName: string,
): void {
  if (!node.characters) {
    throw new Error(`PageUpdateLogDetail 的“${layerName}”文本为空`);
  }
  node.setRangeHyperlink(0, node.characters.length, {
    type: "URL",
    value: url,
  });
}

function hasTimePrecision(value: string | undefined): value is string {
  return Boolean(value && /\d{2}:\d{2}:\d{2}$/.test(value));
}

function currentFileTarget(
  node: SceneNode,
  page: PageNode,
): ParsedTarget {
  const fileKey = figma.fileKey;
  if (!fileKey) {
    throw new Error(
      "当前插件无法读取文件 key，请重新导入启用了 Private Plugin API 的 manifest.json",
    );
  }
  return {
    url: makeFigmaNodeUrl(fileKey, node.id, page.name),
    fileKey,
    nodeId: node.id,
    fileName: page.name,
    kind: "node",
  };
}

function findTextPropertyByAliases(
  definitions: ComponentPropertyDefinitions,
  aliases: readonly string[],
): string | undefined {
  const normalizedAliases = aliases.map((name) => name.toLowerCase());
  return Object.entries(definitions).find(
    ([name, definition]) =>
      definition.type === "TEXT" &&
      normalizedAliases.includes(propertyDisplayName(name).toLowerCase()),
  )?.[0];
}

function placeAtPageEnd(node: SceneNode, page: PageNode): void {
  const siblings = page.children.filter((child) => child.id !== node.id);
  const rightEdge = siblings.reduce(
    (maximum, child) => Math.max(maximum, child.x + child.width),
    0,
  );
  node.x = rightEdge + 120;
  node.y = siblings.length
    ? Math.min(...siblings.map((child) => child.y))
    : 0;
}

function belongsToPage(node: BaseNode, page: PageNode): boolean {
  let current: BaseNode | null = node;
  while (current && current.type !== "PAGE") current = current.parent;
  return current?.id === page.id;
}

function owningPage(node: BaseNode): PageNode | undefined {
  let current: BaseNode | null = node;
  while (current && current.type !== "PAGE") current = current.parent;
  return current?.type === "PAGE" ? current : undefined;
}

function isProjectUpdateLogPage(page: PageNode): boolean {
  return isProjectUpdateLogPageName(page.name);
}

function errorDetail(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message ? ` 详细信息：${message}` : "";
}
