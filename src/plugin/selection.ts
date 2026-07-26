import type {
  ArchiveOwnerNode,
  SelectionSummary,
} from "../shared/types";
import {
  findArchiveOwnerFrameIndex,
  isSupportedFrameAncestorPath,
} from "../shared/utils";

export function readSelection(
  selection: readonly SceneNode[] = figma.currentPage.selection,
): {
  summary: SelectionSummary;
  node?: SceneNode;
  ownerFrame?: ArchiveOwnerNode;
} {
  if (selection.length === 0) {
    return {
      summary: {
        status: "none",
        message:
          "请选择页面级原型、组件、组件实例或其内部需要归档的图层",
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
          "没有找到该图层所属的页面级原型、组件或组件实例",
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
): ArchiveOwnerNode | undefined {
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
  return isArchiveOwnerNode(owner) ? owner : undefined;
}

export function isArchivableFrame(
  node: BaseNode | null | undefined,
): node is ArchiveOwnerNode {
  if (!isArchiveOwnerNode(node)) return false;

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
  frame: ArchiveOwnerNode,
): PageNode | SectionNode {
  const parent = frame.parent;
  if (parent?.type === "PAGE" || parent?.type === "SECTION") {
    return parent;
  }
  throw new Error(
    "归档主体不在可归档的 Page 或 Section 层级中",
  );
}

function isArchiveOwnerNode(
  node: BaseNode | undefined | null,
): node is ArchiveOwnerNode {
  return Boolean(
    node &&
      (node.type === "FRAME" ||
        node.type === "COMPONENT" ||
        node.type === "INSTANCE"),
  );
}
