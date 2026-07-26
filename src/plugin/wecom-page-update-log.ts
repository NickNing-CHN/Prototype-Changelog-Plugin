import {
  LAYER_NAMES,
  PAGE_UPDATE_LOG_DETAIL_COMPONENT_KEY,
} from "../shared/constants";
import type { WecomUpdateDetail } from "../shared/wecom-message";
import type { WecomSelectionSummary } from "../shared/types";
import { makeFigmaNodeUrl } from "../shared/utils";

export async function readSelectedPageUpdateLogDetails(
  selection: readonly SceneNode[],
): Promise<WecomUpdateDetail[]> {
  if (selection.length === 0) {
    throw new Error(
      "请先选择一条或多条 Page Update Log Detail",
    );
  }

  const resolved = await Promise.all(
    selection.map((node) => findOwningDetail(node)),
  );
  const details = new Map<string, InstanceNode>();
  for (const detail of resolved) {
    if (!detail) {
      throw new Error(
        "所选内容中包含非 Page Update Log Detail 图层，请重新选择",
      );
    }
    details.set(detail.id, detail);
  }

  const ordered = [...details.values()].sort(compareCanvasPosition);
  return ordered.map(readDetail);
}

export async function summarizePageUpdateLogSelection(
  selection: readonly SceneNode[],
): Promise<WecomSelectionSummary> {
  if (selection.length === 0) {
    return {
      status: "none",
      count: 0,
      names: [],
      message: "请选择一条或多条需要发布的更新记录",
    };
  }

  const resolved = await Promise.all(
    selection.map((node) => findOwningDetail(node)),
  );
  if (resolved.some((detail) => !detail)) {
    return {
      status: "invalid",
      count: 0,
      names: [],
      message:
        "当前选择不是 Page Update Log Detail，请重新选择更新记录",
    };
  }

  const details = new Map<string, InstanceNode>();
  for (const detail of resolved) {
    if (detail) details.set(detail.id, detail);
  }
  const ordered = [...details.values()].sort(compareCanvasPosition);
  const names = ordered.map((detail) => {
    const frameName = detail
      .findAllWithCriteria({ types: ["TEXT"] })
      .find((node) => node.name === LAYER_NAMES.pageUpdateFrameName)
      ?.characters.trim();
    return frameName || detail.name;
  });

  return {
    status: "valid",
    count: ordered.length,
    names,
    message: `已选择 ${ordered.length} 条更新记录`,
  };
}

async function findOwningDetail(
  node: SceneNode,
): Promise<InstanceNode | undefined> {
  let current: BaseNode | null = node;
  while (current && current.type !== "PAGE") {
    if (current.type === "INSTANCE") {
      if (current.name === LAYER_NAMES.pageUpdateLogDetail) {
        return current;
      }
      try {
        const main = await current.getMainComponentAsync();
        if (main?.key === PAGE_UPDATE_LOG_DETAIL_COMPONENT_KEY) {
          return current;
        }
      } catch {
        // Continue looking through the ancestors when an instance is detached
        // or its library component is temporarily unavailable.
      }
    }
    current = current.parent;
  }
  return undefined;
}

function readDetail(instance: InstanceNode): WecomUpdateDetail {
  const textNodes = instance.findAllWithCriteria({ types: ["TEXT"] });
  const frameNameNode = requireUniqueText(
    textNodes,
    LAYER_NAMES.pageUpdateFrameName,
  );
  const bodyNode = requireUniqueText(
    textNodes,
    LAYER_NAMES.pageUpdateBody,
  );
  const goToNode = findOptionalUniqueText(
    textNodes,
    LAYER_NAMES.goTo,
  );
  const frameName = frameNameNode.characters.trim();
  const content = readBodyTextWithLists(bodyNode);

  if (!frameName) {
    throw new Error("所选更新记录的 Frame Name 为空");
  }
  if (!content) {
    throw new Error(`“${frameName}”的 Body text 为空`);
  }
  const frameUrl =
    readTextHyperlink(goToNode) ??
    readTextHyperlink(frameNameNode);
  if (!frameUrl) {
    throw new Error(
      `“${frameName}”的 go-to 没有绑定唯一的跳转链接`,
    );
  }

  return {
    // The component's Title and Content are container frames. Their actual
    // dynamic text values are Frame Name and Body text respectively.
    title: frameName,
    content,
    frameName,
    frameUrl,
  };
}

function readBodyTextWithLists(node: TextNode): string {
  const characters = node.characters;
  const lines: string[] = [];
  let start = 0;
  let orderedIndex = 0;

  for (const line of characters.split("\n")) {
    const end = start + line.length;
    const rangeEnd = Math.min(
      characters.length,
      Math.max(start + 1, end),
    );
    const listOptions =
      start < characters.length
        ? node.getRangeListOptions(start, rangeEnd)
        : undefined;

    if (
      listOptions !== undefined &&
      listOptions !== figma.mixed &&
      listOptions.type === "UNORDERED"
    ) {
      orderedIndex = 0;
      lines.push(`• ${line}`);
    } else if (
      listOptions !== undefined &&
      listOptions !== figma.mixed &&
      listOptions.type === "ORDERED"
    ) {
      orderedIndex += 1;
      lines.push(`${orderedIndex}. ${line}`);
    } else {
      orderedIndex = 0;
      lines.push(line);
    }
    start = end + 1;
  }

  return lines.join("\n").trim();
}

function readTextHyperlink(
  node: TextNode | undefined,
): string | undefined {
  if (!node?.characters.length) return undefined;
  const target = node.getRangeHyperlink(0, node.characters.length);
  if (!target || target === figma.mixed) {
    return undefined;
  }
  if (target.type === "URL") return target.value;

  const fileKey = figma.fileKey;
  if (!fileKey) {
    throw new Error("当前插件无法读取 Figma 文件 key");
  }
  return makeFigmaNodeUrl(
    fileKey,
    target.value,
    figma.currentPage.name,
  );
}

function requireUniqueText(
  nodes: TextNode[],
  name: string,
): TextNode {
  const matches = nodes.filter((node) => node.name === name);
  if (matches.length !== 1 || !matches[0]) {
    throw new Error(
      `PageUpdateLogDetail 结构已变化：文本图层“${name}”应有且仅有一个，实际找到 ${matches.length} 个`,
    );
  }
  return matches[0];
}

function findOptionalUniqueText(
  nodes: TextNode[],
  name: string,
): TextNode | undefined {
  const matches = nodes.filter((node) => node.name === name);
  if (matches.length > 1) {
    throw new Error(
      `PageUpdateLogDetail 结构已变化：文本图层“${name}”最多只能有一个，实际找到 ${matches.length} 个`,
    );
  }
  return matches[0];
}

function compareCanvasPosition(
  left: InstanceNode,
  right: InstanceNode,
): number {
  const leftBox = left.absoluteBoundingBox;
  const rightBox = right.absoluteBoundingBox;
  if (!leftBox || !rightBox) return left.id.localeCompare(right.id);
  return (
    leftBox.y - rightBox.y ||
    leftBox.x - rightBox.x ||
    left.id.localeCompare(right.id)
  );
}
