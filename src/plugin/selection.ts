import type { SelectionSummary } from "../shared/types";
import {
  findArchiveOwnerFrameIndex,
  isSupportedFrameAncestorPath,
} from "../shared/utils";

export function readSelection(): {
  summary: SelectionSummary;
  node?: SceneNode;
  ownerFrame?: FrameNode;
} {
  const selection = figma.currentPage.selection;

  if (selection.length === 0) {
    return {
      summary: {
        status: "none",
        message: "请选择原型 Frame 内需要归档的局部图层",
      },
    };
  }

  if (selection.length > 1) {
    return {
      summary: {
        status: "multiple",
        message: "MVP 每次只能归档一个图层",
      },
    };
  }

  const node = selection[0];
  if (!node) {
    return {
      summary: {
        status: "wrong-type",
        message: "请选择需要归档的图层",
      },
    };
  }

  const ownerFrame = findArchiveOwnerFrame(node);
  if (!ownerFrame) {
    return {
      summary: {
        status: "nested",
        nodeId: node.id,
        name: node.name,
        nodeType: node.type,
        pageName: findOwningPage(node)?.name,
        message:
          "没有找到该图层所属的页面级原型 Frame",
      },
    };
  }

  const page = findOwningPage(node);
  return {
    node,
    ownerFrame,
    summary: {
      status: "valid",
      nodeId: node.id,
      name: node.name,
      nodeType: node.type,
      pageName: page?.name,
      ownerFrameId: ownerFrame.id,
      ownerFrameName: ownerFrame.name,
      message: "已选择可归档的原型",
    },
  };
}

export function findArchiveOwnerFrame(
  node: SceneNode,
): FrameNode | undefined {
  const ancestry: BaseNode[] = [];
  let current: BaseNode | null = node;
  while (current && current.type !== "DOCUMENT") {
    ancestry.push(current);
    if (current.type === "PAGE") break;
    current = current.parent;
  }
  const ownerIndex = findArchiveOwnerFrameIndex(
    ancestry.map((ancestor) => ancestor.type),
  );
  const owner = ancestry[ownerIndex];
  return owner?.type === "FRAME" ? owner : undefined;
}

export function isArchivableFrame(node: BaseNode | null): boolean {
  if (!node || node.type !== "FRAME") return false;

  const ancestorTypes: string[] = [];
  let current = node.parent;
  while (current && current.type !== "DOCUMENT") {
    ancestorTypes.push(current.type);
    if (current.type === "PAGE") break;
    current = current.parent;
  }
  return isSupportedFrameAncestorPath(ancestorTypes);
}

export function findOwningPage(node: BaseNode): PageNode | undefined {
  let current: BaseNode | null = node;
  while (current) {
    if (current.type === "PAGE") return current;
    current = current.parent;
  }
  return undefined;
}

export function getArchiveContainer(
  frame: FrameNode,
): PageNode | SectionNode {
  const parent = frame.parent;
  if (parent?.type === "PAGE" || parent?.type === "SECTION") {
    return parent;
  }
  throw new Error("原型 Frame 不在可归档的 Page 或 Section 层级中");
}
