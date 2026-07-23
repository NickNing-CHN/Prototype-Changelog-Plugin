import type {
  AppSnapshot,
  ArchiveForm,
  BindingRecord,
  PluginToUiMessage,
  TempRecord,
  UiToPluginMessage,
} from "./shared/types";
import {
  emptyForm,
  hasFormErrors,
  parseFigmaTargetUrl,
  parseFigmaTargetUrlDetailed,
  validateForm,
} from "./shared/utils";
import { generateChangelog } from "./plugin/generator";
import {
  bindFromCandidate,
  clearTempIndex,
  clearBinding,
  clearDraft,
  findRecoverableTemp,
  getBindingIndex,
  getExactBinding,
  getFileIdentity,
  getSameNameCandidates,
  loadDraft,
  readTempRecord,
  saveBinding,
  saveDraft,
} from "./plugin/persistence";
import {
  findArchiveOwnerFrame,
  findOwningPage,
  isArchivableFrame,
  readSelection,
} from "./plugin/selection";

interface Session {
  sourceNodeId?: string;
  ownerFrameId?: string;
  form: ArchiveForm;
  binding?: BindingRecord;
  candidates: BindingRecord[];
  temp?: TempRecord;
  generating: boolean;
  notice?: string;
  error?: string;
}

const session: Session = {
  form: emptyForm(),
  candidates: [],
  generating: false,
};

figma.showUI(__html__, {
  width: 388,
  height: 660,
  themeColors: true,
  title: "Prototype Changelog",
});

figma.ui.onmessage = (message: UiToPluginMessage) => {
  void handleMessage(message);
};

figma.on("selectionchange", () => {
  void handleSelectionChange();
});

void initialize();

async function initialize(): Promise<void> {
  const fileIdentity = await getFileIdentity();
  const recoverable = await findRecoverableTemp(fileIdentity);
  if (recoverable) {
    session.temp = recoverable;
    session.sourceNodeId = recoverable.contentNodeId;
    session.ownerFrameId = recoverable.sourceNodeId;
    session.notice = "发现上次尚未处理的生成内容";
    await restoreSourceContext(
      recoverable.contentNodeId,
      recoverable.sourceNodeId,
    );
    await postSnapshot();
    return;
  }
  await syncFromCurrentSelection();
}

async function handleMessage(message: UiToPluginMessage): Promise<void> {
  try {
    switch (message.type) {
      case "UI_READY":
        await postSnapshot();
        return;
      case "SAVE_FORM":
        session.form = message.form;
        await persistCurrentDraft();
        return;
      case "BIND_TARGET":
        await bindTarget(message.targetUrl);
        return;
      case "USE_CANDIDATE":
        await useCandidate(message.archiveKey);
        return;
      case "GENERATE":
        await handleGenerate(message.form, message.targetUrl);
        return;
      case "RESELECT_TEMP":
        await reselectTemp();
        return;
      case "DELETE_TEMP":
        await deleteTemp();
        return;
      case "REGENERATE":
        await regenerate(message.form);
        return;
      case "OPEN_TARGET":
        await openTargetAndCleanUp();
        return;
      case "OPEN_BOUND_TARGET":
        openBoundTarget();
        return;
      case "CLEAR_BINDING":
        await handleClearBinding();
        return;
    }
  } catch (error) {
    session.error = errorMessage(error);
    session.generating = false;
    await postSnapshot();
  }
}

async function syncFromCurrentSelection(): Promise<void> {
  const { node, ownerFrame } = readSelection();
  session.error = undefined;
  session.notice = undefined;

  if (!node || !ownerFrame) {
    session.sourceNodeId = undefined;
    session.ownerFrameId = undefined;
    session.binding = undefined;
    session.candidates = [];
    await postSnapshot();
    return;
  }

  const selectionChanged = session.sourceNodeId !== node.id;
  session.sourceNodeId = node.id;
  session.ownerFrameId = ownerFrame.id;
  session.binding = getExactBinding(ownerFrame);
  session.candidates = getSameNameCandidates(ownerFrame);

  if (selectionChanged) {
    const fileIdentity = await getFileIdentity();
    session.form = await loadDraft(fileIdentity, node.id);
  }

  await postSnapshot();
}

async function handleSelectionChange(): Promise<void> {
  if (session.generating) return;

  if (session.temp) {
    const selected = figma.currentPage.selection[0];
    if (selected?.id !== session.temp.nodeId) {
      session.notice =
        "归档内容仍在画布中。复制前可点击“重新选中生成内容”定位。";
    } else {
      session.notice = undefined;
    }
    await postSnapshot();
    return;
  }

  await syncFromCurrentSelection();
}

async function bindTarget(targetUrl: string): Promise<void> {
  const frame = await requireOwnerFrame();
  const parsedTarget = parseFigmaTargetUrlDetailed(targetUrl);
  if (!parsedTarget.ok) {
    throw new Error(parsedTarget.error);
  }

  session.binding = await saveBinding(
    frame,
    parsedTarget.target,
    session.binding,
  );
  session.candidates = getSameNameCandidates(frame);
  session.error = undefined;
  session.notice = "Change Log 目标已关联";
  await postSnapshot();
}

async function useCandidate(archiveKey: string): Promise<void> {
  const frame = await requireOwnerFrame();
  const candidate = getBindingIndex().find(
    (record) => record.archiveKey === archiveKey,
  );
  if (!candidate) {
    throw new Error("该历史关联已不存在，请输入新的 Change Log 链接");
  }

  session.binding = await bindFromCandidate(frame, candidate);
  session.candidates = getSameNameCandidates(frame);
  session.error = undefined;
  session.notice = "已为当前 Frame 建立精确关联";
  await postSnapshot();
}

async function handleGenerate(
  form: ArchiveForm,
  targetUrl?: string,
): Promise<void> {
  if (session.generating) return;

  session.form = form;
  const errors = validateForm(form);
  if (hasFormErrors(errors)) {
    const first = Object.keys(errors)[0] as keyof typeof errors | undefined;
    if (first) postMessage({ type: "FOCUS_FIELD", field: first });
    throw new Error("请先修正表单中的问题");
  }

  const { content, ownerFrame } = requireCurrentSelection();
  if (targetUrl) {
    const parsedTarget = parseFigmaTargetUrlDetailed(targetUrl);
    if (!parsedTarget.ok) {
      throw new Error(parsedTarget.error);
    }
    session.binding = await saveBinding(
      ownerFrame,
      parsedTarget.target,
      session.binding,
    );
  }
  if (!session.binding) {
    throw new Error("请先关联 Change Log 目标");
  }
  if (session.binding.sourceFrameName !== ownerFrame.name) {
    const target = parseFigmaTargetUrl(session.binding.targetUrl);
    if (!target) {
      throw new Error("现有目标关联已损坏，请重新关联");
    }
    session.binding = await saveBinding(
      ownerFrame,
      target,
      session.binding,
    );
  }

  session.generating = true;
  session.error = undefined;
  session.notice = "正在加载组件并冻结原型内容";
  await persistCurrentDraft();
  await postSnapshot();

  try {
    const generationStartedAt = Date.now();
    const result = await generateChangelog(
      content,
      ownerFrame,
      session.binding,
      form,
    );
    const generationSeconds = (
      (Date.now() - generationStartedAt) /
      1000
    ).toFixed(1);
    session.temp = result.temp;
    session.generating = false;
    session.notice = `内容已生成并选中，用时 ${generationSeconds} 秒。请使用 Figma 原生快捷键复制`;
    await postSnapshot();
  } catch (error) {
    session.generating = false;
    throw error;
  }
}

async function regenerate(form: ArchiveForm): Promise<void> {
  await removeCurrentTemp();
  const source = await requireContentNode();
  figma.currentPage.selection = [source];
  await handleGenerate(form);
}

async function reselectTemp(): Promise<void> {
  const node = await requireTempNode();
  figma.currentPage.selection = [node];
  figma.viewport.scrollAndZoomIntoView([node]);
  session.notice = "已重新选中生成内容";
  await postSnapshot();
}

async function deleteTemp(): Promise<void> {
  await removeCurrentTemp();
  session.notice = "临时生成内容已删除，可重新生成";
  await postSnapshot();
}

async function openTargetAndCleanUp(): Promise<void> {
  await requireTempNode();
  if (!session.binding) {
    const frame = await requireOwnerFrame();
    session.binding = getExactBinding(frame);
  }
  if (!session.binding) {
    throw new Error("目标关联已丢失，请重新关联后再打开");
  }

  try {
    figma.openExternal(session.binding.targetUrl);
  } catch (error) {
    postMessage({ type: "COPY_TEXT", text: session.binding.targetUrl });
    throw new Error(
      `无法打开目标，已尝试复制链接。${errorMessage(error)}`,
    );
  }

  const sourceId = session.sourceNodeId;
  await removeCurrentTemp();
  if (sourceId) {
    const fileIdentity = await getFileIdentity();
    await clearDraft(fileIdentity, sourceId);
  }
  session.form = emptyForm();
  session.notice =
    "已发起跳转。请在目标位置粘贴并置顶，Latest 状态由你手动维护。";
  await postSnapshot();
}

function openBoundTarget(): void {
  if (!session.binding) {
    throw new Error("当前 Frame 尚未关联 Change Log 目标");
  }
  figma.openExternal(session.binding.targetUrl);
}

async function handleClearBinding(): Promise<void> {
  const frame = await requireOwnerFrame();
  clearBinding(frame);
  session.binding = undefined;
  session.candidates = getSameNameCandidates(frame);
  session.notice = "精确关联已移除，请输入新的目标链接";
  await postSnapshot();
}

async function restoreSourceContext(
  contentNodeId: string,
  ownerFrameId: string,
): Promise<void> {
  session.sourceNodeId = contentNodeId;
  session.ownerFrameId = ownerFrameId;
  const owner = await figma.getNodeByIdAsync(ownerFrameId);
  if (!owner || owner.type !== "FRAME") {
    session.binding = undefined;
    session.candidates = [];
    session.form = emptyForm();
    return;
  }

  session.binding = getExactBinding(owner);
  session.candidates = getSameNameCandidates(owner);
  const fileIdentity = await getFileIdentity();
  session.form = await loadDraft(fileIdentity, contentNodeId);
}

async function persistCurrentDraft(): Promise<void> {
  if (!session.sourceNodeId) return;
  const fileIdentity = await getFileIdentity();
  await saveDraft(fileIdentity, session.sourceNodeId, session.form);
}

function requireCurrentSelection(): {
  content: SceneNode;
  ownerFrame: FrameNode;
} {
  const { node, ownerFrame } = readSelection();
  if (
    !node ||
    !ownerFrame ||
    node.id !== session.sourceNodeId ||
    ownerFrame.id !== session.ownerFrameId
  ) {
    throw new Error("当前选择已变化，请重新选择最初的归档内容");
  }
  return { content: node, ownerFrame };
}

async function requireContentNode(): Promise<SceneNode> {
  if (!session.sourceNodeId) {
    throw new Error("请先选择需要归档的局部内容");
  }
  const node = await figma.getNodeByIdAsync(session.sourceNodeId);
  if (!isSceneNode(node)) {
    throw new Error("原归档内容已不存在");
  }
  const ownerFrame = findArchiveOwnerFrame(node);
  if (!ownerFrame || ownerFrame.id !== session.ownerFrameId) {
    throw new Error(
      "归档内容已被移动到另一个顶层原型 Frame",
    );
  }
  return node;
}

async function requireOwnerFrame(): Promise<FrameNode> {
  if (!session.ownerFrameId) {
    throw new Error("没有找到归档内容所属的顶层原型 Frame");
  }
  const node = await figma.getNodeByIdAsync(session.ownerFrameId);
  if (!node || node.type !== "FRAME" || !isArchivableFrame(node)) {
    throw new Error("用于目标关联的顶层原型 Frame 已不存在");
  }
  return node;
}

async function requireTempNode(): Promise<SceneNode> {
  if (!session.temp) {
    throw new Error("生成内容已不存在，请重新生成");
  }
  const node = await figma.getNodeByIdAsync(session.temp.nodeId);
  if (!isSceneNode(node)) {
    clearTempIndex(session.temp.nodeId);
    session.temp = undefined;
    throw new Error("生成内容已被删除，请重新生成");
  }
  const record = readTempRecord(node);
  if (!record) {
    clearTempIndex(session.temp.nodeId);
    session.temp = undefined;
    throw new Error("生成内容标识已丢失，请重新生成");
  }
  return node;
}

async function removeCurrentTemp(): Promise<void> {
  if (session.temp) {
    const node = await figma.getNodeByIdAsync(session.temp.nodeId);
    if (node && "remove" in node) node.remove();
    clearTempIndex(session.temp.nodeId);
  }
  session.temp = undefined;
}

async function postSnapshot(): Promise<void> {
  const selection = await selectionForSnapshot();
  const snapshot: AppSnapshot = {
    selection,
    form: session.form,
    binding: session.binding,
    candidates: session.candidates.map((candidate) => ({
      ...candidate,
      isExact: false,
    })),
    temp: session.temp,
    stage: session.generating
      ? "generating"
      : session.temp
        ? "ready-to-copy"
        : "editing",
    notice: session.notice,
    error: session.error,
  };
  postMessage({ type: "SNAPSHOT", snapshot });
}

async function selectionForSnapshot(): Promise<
  ReturnType<typeof readSelection>["summary"]
> {
  if (session.temp && session.sourceNodeId) {
    const source = await figma.getNodeByIdAsync(session.sourceNodeId);
    const owner = session.ownerFrameId
      ? await figma.getNodeByIdAsync(session.ownerFrameId)
      : undefined;
    if (isSceneNode(source) && owner?.type === "FRAME") {
      return {
        status: "valid",
        nodeId: source.id,
        name: source.name,
        nodeType: source.type,
        pageName: findOwningPage(owner)?.name,
        ownerFrameId: owner.id,
        ownerFrameName: owner.name,
        message: "已生成待复制内容",
      };
    }
    return {
      status: "valid",
      nodeId: session.temp.contentNodeId,
      name: session.temp.contentNodeName,
      pageName:
        owner?.type === "FRAME" ? findOwningPage(owner)?.name : undefined,
      ownerFrameId: session.temp.sourceNodeId,
      ownerFrameName: session.temp.sourceFrameName,
      message: "已生成待复制内容",
    };
  }
  return readSelection().summary;
}

function postMessage(message: PluginToUiMessage): void {
  figma.ui.postMessage(message);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isSceneNode(node: BaseNode | null): node is SceneNode {
  return Boolean(node && "visible" in node && "remove" in node);
}
