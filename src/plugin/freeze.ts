const TEXT_VARIABLE_FIELDS: VariableBindableTextField[] = [
  "fontFamily",
  "fontSize",
  "fontStyle",
  "fontWeight",
  "letterSpacing",
  "lineHeight",
  "paragraphSpacing",
  "paragraphIndent",
];

const COMPOSITE_VARIABLE_FIELDS = new Set([
  "fills",
  "strokes",
  "effects",
  "layoutGrids",
  "componentProperties",
  "textRangeFills",
  ...TEXT_VARIABLE_FIELDS,
]);

const MATERIALIZE_CONCURRENCY = 16;
const loadedFontRequests = new Map<string, Promise<void>>();

export function materializeComponentNodes(root: SceneNode): SceneNode {
  const normalizedRoot = materializeComponentNode(root);
  materializeNestedComponentNodes(normalizedRoot);
  return normalizedRoot;
}

export async function freezePrototypeClone(root: SceneNode): Promise<void> {
  detachNestedInstances(root);
  materializeDetachedSlots(root);
  await loadFontsInTree(root, textNeedsFontLoad);

  const nodes: SceneNode[] = [
    root,
    ...("findAll" in root
      ? root.findAll((node) => node.type !== "INSTANCE")
      : []),
  ];

  const failures: string[] = [];
  for (let start = 0; start < nodes.length; start += MATERIALIZE_CONCURRENCY) {
    const batch = nodes.slice(start, start + MATERIALIZE_CONCURRENCY);
    await Promise.all(
      batch.map(async (node) => {
        try {
          await materializeNode(node);
        } catch (error) {
          failures.push(`${node.name}: ${errorMessage(error)}`);
        }
      }),
    );
  }

  if (failures.length > 0) {
    throw new Error(
      `以下图层无法完成样式或变量冻结：${failures.slice(0, 5).join("；")}`,
    );
  }
}

function materializeNestedComponentNodes(
  container: SceneNode,
): void {
  if (!hasChildren(container) || container.type === "INSTANCE") return;

  for (const originalChild of [...container.children]) {
    const child = materializeComponentNode(originalChild);
    materializeNestedComponentNodes(child);
  }
}

function materializeComponentNode(node: SceneNode): SceneNode {
  if (node.type !== "COMPONENT" && node.type !== "COMPONENT_SET") {
    return node;
  }

  const parent = node.parent;
  if (!parent || !("children" in parent)) {
    throw new Error(`无法实体化组件主节点“${node.name}”`);
  }
  const index = parent.children.indexOf(node);
  if (index < 0) {
    throw new Error(`无法确定组件主节点“${node.name}”的位置`);
  }

  const sourceComponent =
    node.type === "COMPONENT" ? node : node.defaultVariant;
  const instance = sourceComponent.createInstance();
  const frame = instance.detachInstance();
  frame.name = node.name;

  parent.insertChild(index, frame);
  copyPlacement(node, frame);
  node.remove();
  return frame;
}

function copyPlacement(
  source: ComponentNode | ComponentSetNode,
  target: FrameNode,
): void {
  try {
    target.layoutPositioning = source.layoutPositioning;
    target.layoutAlign = source.layoutAlign;
    target.layoutGrow = source.layoutGrow;
  } catch {
    // Parent layout may not support all child layout values.
  }
  try {
    target.constraints = source.constraints;
    target.rotation = source.rotation;
    target.x = source.x;
    target.y = source.y;
  } catch {
    // Auto-layout can own position and constraints after insertion.
  }
}

export async function loadFontsInTree(
  root: SceneNode,
  shouldLoad: (text: TextNode) => boolean = () => true,
): Promise<void> {
  const textNodes = collectTextNodes(root).filter(shouldLoad);
  const fonts = new Map<string, FontName>();

  for (const text of textNodes) {
    const names =
      text.characters.length > 0
        ? text.getRangeAllFontNames(0, text.characters.length)
        : text.fontName === figma.mixed
          ? []
          : [text.fontName];
    for (const font of names) {
      fonts.set(`${font.family}\u0000${font.style}`, font);
    }
  }

  await Promise.all([...fonts.values()].map(loadFontOnce));
}

function loadFontOnce(font: FontName): Promise<void> {
  const key = `${font.family}\u0000${font.style}`;
  const activeRequest = loadedFontRequests.get(key);
  if (activeRequest) return activeRequest;

  const request = figma.loadFontAsync(font);
  loadedFontRequests.set(key, request);
  void request.catch(() => {
    if (loadedFontRequests.get(key) === request) {
      loadedFontRequests.delete(key);
    }
  });
  return request;
}

async function materializeNode(node: SceneNode): Promise<void> {
  await clearStyles(node);
  unbindScalarVariables(node);
  await materializePaints(node);
  materializeEffects(node);
  materializeLayoutGrids(node);
  if (node.type === "TEXT") {
    await unbindTextRanges(node);
  }
}

function detachNestedInstances(root: SceneNode): void {
  if (hasChildren(root)) {
    detachInstancesInContainer(root);
  }
}

function materializeDetachedSlots(root: SceneNode): void {
  if (!hasChildren(root)) return;

  const slots = root.findAllWithCriteria({ types: ["SLOT"] });
  for (const slot of slots.reverse()) {
    const parent = slot.parent;
    if (!parent || !("children" in parent)) continue;

    const index = parent.children.indexOf(slot);
    if (index < 0) continue;

    const frame = slot.clone();
    frame.name = slot.name;
    parent.insertChild(index, frame);
    slot.remove();
  }
}

function detachInstancesInContainer(container: SceneNode & ChildrenMixin): void {
  for (const originalChild of [...container.children]) {
    const child =
      originalChild.type === "INSTANCE"
        ? originalChild.detachInstance()
        : originalChild;
    if (hasChildren(child)) {
      detachInstancesInContainer(child);
    }
  }
}

async function clearStyles(node: SceneNode): Promise<void> {
  if (node.type === "TEXT") {
    const end = node.characters.length;
    if (end > 0) {
      const textStyleId = node.getRangeTextStyleId(0, end);
      if (textStyleId === figma.mixed || textStyleId) {
        await node.setRangeTextStyleIdAsync(0, end, "");
      }
      const fillStyleId = node.getRangeFillStyleId(0, end);
      if (fillStyleId === figma.mixed || fillStyleId) {
        await node.setRangeFillStyleIdAsync(0, end, "");
      }
    }
  } else if (
    "fillStyleId" in node &&
    typeof node.fillStyleId === "string" &&
    node.fillStyleId
  ) {
    await node.setFillStyleIdAsync("");
  }

  if (
    "strokeStyleId" in node &&
    typeof node.strokeStyleId === "string" &&
    node.strokeStyleId
  ) {
    await node.setStrokeStyleIdAsync("");
  }
  if ("effectStyleId" in node && node.effectStyleId) {
    await node.setEffectStyleIdAsync("");
  }
  if ("gridStyleId" in node && node.gridStyleId) {
    await node.setGridStyleIdAsync("");
  }
}

function unbindScalarVariables(node: SceneNode): void {
  const bindings = node.boundVariables;
  if (!bindings) return;

  const currentValues = new Map<VariableBindableNodeField, unknown>();
  for (const key of Object.keys(bindings)) {
    if (COMPOSITE_VARIABLE_FIELDS.has(key)) continue;
    const value = bindings[key as keyof typeof bindings];
    if (value && !Array.isArray(value)) {
      const field = key as VariableBindableNodeField;
      currentValues.set(
        field,
        (node as unknown as Record<string, unknown>)[field],
      );
      node.setBoundVariable(field, null);
    }
  }

  for (const [field, value] of currentValues) {
    if (field === "width" || field === "height") continue;
    (node as unknown as Record<string, unknown>)[field] = value;
  }

  if (
    (currentValues.has("width") || currentValues.has("height")) &&
    "resizeWithoutConstraints" in node
  ) {
    const width = currentValues.get("width");
    const height = currentValues.get("height");
    node.resizeWithoutConstraints(
      typeof width === "number" ? width : node.width,
      typeof height === "number" ? height : node.height,
    );
  }
}

async function materializePaints(node: SceneNode): Promise<void> {
  if ("fills" in node) {
    if (node.type === "TEXT") {
      await materializeTextFills(node);
    } else if (
      node.fills !== figma.mixed &&
      containsBindings(node.fills)
    ) {
      await node.setFillsAsync(stripBindings(node.fills));
    }
  }

  if ("strokes" in node && containsBindings(node.strokes)) {
    await node.setStrokesAsync(stripBindings(node.strokes));
  }
}

async function materializeTextFills(text: TextNode): Promise<void> {
  const end = text.characters.length;
  if (end === 0) return;

  const segments = text.getStyledTextSegments(["fills"]);
  for (const segment of segments) {
    if (!containsBindings(segment.fills)) continue;
    text.setRangeFills(
      segment.start,
      segment.end,
      stripBindings(segment.fills),
    );
  }
}

function materializeEffects(node: SceneNode): void {
  if ("effects" in node && containsBindings(node.effects)) {
    node.effects = stripBindings(node.effects);
  }
}

function materializeLayoutGrids(node: SceneNode): void {
  if ("layoutGrids" in node && containsBindings(node.layoutGrids)) {
    node.layoutGrids = stripBindings(node.layoutGrids);
  }
}

async function unbindTextRanges(text: TextNode): Promise<void> {
  const end = text.characters.length;
  if (end === 0 || !text.boundVariables) return;

  for (const field of TEXT_VARIABLE_FIELDS) {
    if (text.boundVariables[field]) {
      const values = captureTextRangeValues(text, field);
      text.setRangeBoundVariable(0, end, field, null);
      applyTextRangeValues(text, field, values);
    }
  }
}

type TextRangeValue = FontName | number | LetterSpacing | LineHeight;

interface CapturedTextRange {
  start: number;
  end: number;
  value: TextRangeValue;
}

function captureTextRangeValues(
  text: TextNode,
  field: VariableBindableTextField,
): CapturedTextRange[] {
  const captured: CapturedTextRange[] = [];

  for (let index = 0; index < text.characters.length; index += 1) {
    const value = getTextRangeValue(text, index, index + 1, field);
    if (value === figma.mixed) continue;

    const previous = captured.at(-1);
    if (previous && sameTextValue(previous.value, value)) {
      previous.end = index + 1;
    } else {
      captured.push({ start: index, end: index + 1, value });
    }
  }

  return captured;
}

function getTextRangeValue(
  text: TextNode,
  start: number,
  end: number,
  field: VariableBindableTextField,
): TextRangeValue | PluginAPI["mixed"] {
  switch (field) {
    case "fontFamily":
    case "fontStyle":
    case "fontWeight":
      return text.getRangeFontName(start, end);
    case "fontSize":
      return text.getRangeFontSize(start, end);
    case "letterSpacing":
      return text.getRangeLetterSpacing(start, end);
    case "lineHeight":
      return text.getRangeLineHeight(start, end);
    case "paragraphSpacing":
      return text.getRangeParagraphSpacing(start, end);
    case "paragraphIndent":
      return text.getRangeParagraphIndent(start, end);
  }
}

function applyTextRangeValues(
  text: TextNode,
  field: VariableBindableTextField,
  values: CapturedTextRange[],
): void {
  for (const range of values) {
    switch (field) {
      case "fontFamily":
      case "fontStyle":
      case "fontWeight":
        text.setRangeFontName(
          range.start,
          range.end,
          range.value as FontName,
        );
        break;
      case "fontSize":
        text.setRangeFontSize(
          range.start,
          range.end,
          range.value as number,
        );
        break;
      case "letterSpacing":
        text.setRangeLetterSpacing(
          range.start,
          range.end,
          range.value as LetterSpacing,
        );
        break;
      case "lineHeight":
        text.setRangeLineHeight(
          range.start,
          range.end,
          range.value as LineHeight,
        );
        break;
      case "paragraphSpacing":
        text.setRangeParagraphSpacing(
          range.start,
          range.end,
          range.value as number,
        );
        break;
      case "paragraphIndent":
        text.setRangeParagraphIndent(
          range.start,
          range.end,
          range.value as number,
        );
        break;
    }
  }
}

function sameTextValue(left: TextRangeValue, right: TextRangeValue): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function stripBindings<T>(value: ReadonlyArray<T>): T[] {
  return value.map((item) => stripBindingObject(item));
}

function containsBindings(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(containsBindings);
  if (!value || typeof value !== "object") return false;

  return Object.entries(value).some(([key, child]) => {
    if (key === "boundVariables") {
      return Boolean(
        child &&
          typeof child === "object" &&
          Object.keys(child).length > 0,
      );
    }
    return containsBindings(child);
  });
}

function stripBindingObject<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map(stripBindingObject) as T;
  }
  if (!value || typeof value !== "object") return value;

  const result: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    if (key === "boundVariables") continue;
    result[key] = stripBindingObject(child);
  }
  return result as T;
}

function collectTextNodes(root: SceneNode): TextNode[] {
  const self = root.type === "TEXT" ? [root] : [];
  if (!("findAllWithCriteria" in root)) return self;
  return [...self, ...root.findAllWithCriteria({ types: ["TEXT"] })];
}

function textNeedsFontLoad(text: TextNode): boolean {
  if (text.characters.length === 0) return false;
  if (
    text.boundVariables &&
    Object.keys(text.boundVariables).length > 0
  ) {
    return true;
  }

  const end = text.characters.length;
  const textStyleId = text.getRangeTextStyleId(0, end);
  if (textStyleId === figma.mixed || Boolean(textStyleId)) return true;
  const fillStyleId = text.getRangeFillStyleId(0, end);
  return fillStyleId === figma.mixed || Boolean(fillStyleId);
}

function hasChildren(
  node: SceneNode,
): node is SceneNode & ChildrenMixin {
  return "children" in node;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
