import type {
  AppSnapshot,
  ArchiveForm,
  ArchiveOwnerNode,
  BindingRecord,
  ComponentUpdateState,
  FigmaCurrentUserState,
  InitialChangelogForm,
  PageUpdateLogAutoStatus,
  PageUpdateLogBindingRecord,
  PluginSettings,
  ProjectUpdateLogAutoStatus,
  PluginToUiMessage,
  TempRecord,
  UiToPluginMessage,
} from "./shared/types";
import {
  CONFIG_BACKUP_KIND,
  CONFIG_BACKUP_MAX_BYTES,
  CONFIG_BACKUP_VERSION,
  parseConfigBackup,
  type PluginConfigBackup,
} from "./shared/config-backup";
import {
  applyComponentUpdates,
  checkComponentUpdates,
  getPendingComponentUpdateLabels,
} from "./plugin/component-library";
import {
  emptyForm,
  formatLocalDateTime,
  hasFormErrors,
  makeArchiveKey,
  parseFigmaTargetUrl,
  parseFigmaTargetUrlDetailed,
  removeFigmaNodeTarget,
  validateWecomWebhookUrl,
  validateForm,
} from "./shared/utils";
import {
  WECOM_ROBOT_LIMIT,
} from "./shared/constants";
import {
  hasDuplicateWecomWebhook,
  nextDefaultWecomRobotName,
  normalizeWecomRobots,
} from "./shared/wecom-robots";
import {
  formatWecomUpdateMessage,
  utf8ByteLength,
  WECOM_MARKDOWN_V2_MAX_BYTES,
} from "./shared/wecom-message";
import {
  generateChangelog,
  generateInitialChangelogContainer,
} from "./plugin/generator";
import {
  appendPageUpdateLogDetail,
  autoBindOrCreateProjectUpdateLog,
  bindPageUpdateLog,
  bindProjectUpdateLog,
  createAndBindPageUpdateLog,
  findAndBindPageUpdateLog,
  getPageUpdateLogBinding,
  getProjectUpdateLogBinding,
  importStoredUpdateLogBindings,
  readStoredPageUpdateLogBinding,
  readStoredPageUpdateLogBindings,
  readStoredProjectUpdateLogBinding,
  revealPageUpdateLog,
  revealProjectUpdateLog,
} from "./plugin/page-update-log";
import {
  readSelectedPageUpdateLogDetails,
  summarizePageUpdateLogSelection,
} from "./plugin/wecom-page-update-log";
import {
  bindFromCandidate,
  clearPendingTargetBinding,
  clearTempIndex,
  clearBinding,
  findRecoverableTemp,
  getBindingIndex,
  getExactBinding,
  getFileIdentity,
  getPendingTargetBindingFrameId,
  getSameNameCandidates,
  loadSharedDraft,
  loadSettings,
  loadWecomRobots,
  markPendingTargetBinding,
  mergeBindingIndex,
  readLogNamePreference,
  readTempRecord,
  saveBinding,
  saveLogNamePreference,
  saveSharedDraft,
  saveSettings,
  saveWecomRobots,
} from "./plugin/persistence";
import {
  findArchiveOwnerFrame,
  findOwningPage,
  isArchivableFrame,
  readSelection,
} from "./plugin/selection";

interface Session {
  initializing: boolean;
  sourceNodeId?: string;
  ownerFrameId?: string;
  form: ArchiveForm;
  binding?: BindingRecord;
  pageUpdateLogBinding?: PageUpdateLogBindingRecord;
  pageUpdateLogAutoStatus: PageUpdateLogAutoStatus;
  projectUpdateLogBinding?: PageUpdateLogBindingRecord;
  projectUpdateLogAutoStatus: ProjectUpdateLogAutoStatus;
  componentUpdate: ComponentUpdateState;
  settings: PluginSettings;
  wecomRobots: AppSnapshot["wecomRobots"];
  wecomSending: boolean;
  wecomSelection: AppSnapshot["wecomSelection"];
  wecomViewActive: boolean;
  candidates: BindingRecord[];
  temp?: TempRecord;
  generating: boolean;
  openingTarget: boolean;
  notice?: string;
  error?: string;
}

const session: Session = {
  initializing: true,
  form: emptyForm(),
  pageUpdateLogAutoStatus: "idle",
  projectUpdateLogAutoStatus: "idle",
  componentUpdate: {
    status: "idle",
    changedLabels: [],
  },
  settings: {
    changelogProjectUrl: "",
  },
  wecomRobots: [],
  wecomSending: false,
  wecomSelection: {
    status: "checking",
    count: 0,
    names: [],
    message: "正在检查当前选择",
  },
  wecomViewActive: false,
  candidates: [],
  generating: false,
  openingTarget: false,
};

let editorSyncRunning = false;
let selectionSyncPending = false;
let pageSyncPending = false;
let initializationComplete = false;
let currentFigmaUserStateCache: FigmaCurrentUserState | undefined;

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
  scheduleEditorSync("selection");
});

figma.on("currentpagechange", () => {
  scheduleEditorSync("page");
});

void startPlugin();

async function startPlugin(): Promise<void> {
  try {
    await initialize();
  } catch (error) {
    session.initializing = false;
    session.error = `插件初始化失败：${errorMessage(error)}`;
    try {
      await postSnapshot();
    } catch {
      figma.notify(session.error);
    }
  } finally {
    initializationComplete = true;
    if (!session.error) {
      void validateStoredBindingsInBackground().catch((error) => {
        console.warn(
          "[Prototype Changelog] background binding validation failed",
          errorMessage(error),
        );
      });
    }
    if (pageSyncPending || selectionSyncPending) {
      void drainEditorSyncQueue();
    }
  }
}

async function initialize(): Promise<void> {
  const fileIdentity = await getFileIdentity();
  const page = figma.currentPage;
  const selection = page.selection;
  const { node, ownerFrame } = readSelection(selection);
  const ownerPage = ownerFrame
    ? findOwningPage(ownerFrame)
    : page;

  session.sourceNodeId = node?.id;
  session.ownerFrameId = ownerFrame?.id;
  session.binding = ownerFrame
    ? getExactBinding(ownerFrame)
    : undefined;
  session.candidates = ownerFrame
    ? getSameNameCandidates(ownerFrame)
    : [];
  session.projectUpdateLogBinding =
    readStoredProjectUpdateLogBinding();
  session.pageUpdateLogBinding = ownerPage
    ? readStoredPageUpdateLogBinding(ownerPage)
    : undefined;
  session.wecomSelection = deferredWecomSelection(selection);

  const recoverablePromise = findRecoverableTemp(fileIdentity);
  const [
    form,
    settings,
    wecomRobots,
  ] = await Promise.all([
    loadSharedDraft(fileIdentity),
    loadSettings(),
    loadWecomRobots(),
  ]);
  session.form = formForOwnerFrame(form, ownerFrame);
  session.settings = settings;
  session.wecomRobots = wecomRobots;
  const pendingComponentUpdates =
    getPendingComponentUpdateLabels();
  if (pendingComponentUpdates.length > 0) {
    session.componentUpdate = {
      status: "update-available",
      changedLabels: pendingComponentUpdates,
    };
  }
  session.initializing = false;
  await postSnapshot();

  const recoverable = await recoverablePromise;
  if (recoverable) {
    session.temp = recoverable;
    session.sourceNodeId = recoverable.contentNodeId;
    session.ownerFrameId = recoverable.sourceNodeId;
    session.notice = "发现上次尚未处理的生成内容";
    await restoreSourceContext(
      recoverable.contentNodeId,
      recoverable.sourceNodeId,
    );
    await refreshWecomSelectionIfActive();
    await postSnapshot();
    return;
  }
  const pendingFrameId = getPendingTargetBindingFrameId();
  if (pendingFrameId) {
    const pendingFrame = await figma.getNodeByIdAsync(pendingFrameId);
    if (isArchivableFrame(pendingFrame)) {
      const pendingPage = findOwningPage(pendingFrame);
      if (pendingPage && figma.currentPage.id !== pendingPage.id) {
        await figma.setCurrentPageAsync(pendingPage);
      }
      figma.currentPage.selection = [pendingFrame];
      await restoreSourceContext(pendingFrame.id, pendingFrame.id);
      session.notice = "请粘贴新建 Change Log 容器的 selection link";
      await refreshWecomSelectionIfActive();
      await postSnapshot();
      return;
    }
    clearPendingTargetBinding();
  }

  if (!isCurrentEditorContext(page.id, selection)) {
    await syncFromCurrentSelection({ post: false });
    await postSnapshot();
  }
}

async function validateStoredBindingsInBackground(): Promise<void> {
  await new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });
  const page = figma.currentPage;
  const selection = page.selection;
  const { ownerFrame } = readSelection(selection);
  const ownerPage = ownerFrame
    ? findOwningPage(ownerFrame)
    : page;
  const projectBefore = readStoredProjectUpdateLogBinding();
  const pageBefore = ownerPage
    ? readStoredPageUpdateLogBinding(ownerPage)
    : undefined;

  const [projectValidated, pageValidated] = await Promise.all([
    getProjectUpdateLogBinding(),
    ownerPage
      ? getPageUpdateLogBinding(ownerPage)
      : Promise.resolve(undefined),
  ]);

  const projectNow = readStoredProjectUpdateLogBinding();
  session.projectUpdateLogBinding =
    sameBindingTarget(projectBefore, projectNow)
      ? projectValidated
      : projectNow;
  if (isCurrentEditorContext(page.id, selection)) {
    const pageNow = ownerPage
      ? readStoredPageUpdateLogBinding(ownerPage)
      : undefined;
    session.pageUpdateLogBinding =
      sameBindingTarget(pageBefore, pageNow)
        ? pageValidated
        : pageNow;
  }
  await postSnapshot();
}

function sameBindingTarget(
  before: PageUpdateLogBindingRecord | undefined,
  after: PageUpdateLogBindingRecord | undefined,
): boolean {
  return (
    before?.nodeId === after?.nodeId &&
    before?.updatedAt === after?.updatedAt
  );
}

function scheduleEditorSync(kind: "selection" | "page"): void {
  if (session.generating || session.openingTarget) return;
  if (kind === "page") {
    pageSyncPending = true;
  } else {
    selectionSyncPending = true;
  }
  if (initializationComplete && !editorSyncRunning) {
    void drainEditorSyncQueue();
  }
}

async function drainEditorSyncQueue(): Promise<void> {
  if (editorSyncRunning) return;
  editorSyncRunning = true;
  try {
    while (pageSyncPending || selectionSyncPending) {
      const pageChanged = pageSyncPending;
      pageSyncPending = false;
      selectionSyncPending = false;
      try {
        if (pageChanged) {
          await handleCurrentPageChange();
        } else {
          await handleSelectionChange();
        }
      } catch (error) {
        session.error = errorMessage(error);
        try {
          await postSnapshot();
        } catch {
          figma.notify(`插件状态同步失败：${session.error}`);
        }
      }
    }
  } finally {
    editorSyncRunning = false;
    if (pageSyncPending || selectionSyncPending) {
      void drainEditorSyncQueue();
    }
  }
}

async function handleMessage(message: UiToPluginMessage): Promise<void> {
  try {
    switch (message.type) {
      case "UI_READY":
        if (initializationComplete) {
          await postSnapshot();
        }
        return;
      case "SET_WECOM_VIEW_ACTIVE":
        session.wecomViewActive = message.active;
        await refreshWecomSelectionIfActive();
        await postSnapshot();
        return;
      case "EXPORT_CONFIG":
        await exportConfig();
        return;
      case "IMPORT_CONFIG":
        await importConfig(message.content);
        return;
      case "SAVE_FORM":
        if (
          !message.ownerFrameId ||
          message.ownerFrameId === session.ownerFrameId
        ) {
          session.form = message.form;
        }
        await persistFormDraft(message.form);
        if (message.persistLogName) {
          await persistLogNamePreference(
            message.form,
            message.ownerFrameId,
          );
        }
        return;
      case "BIND_TARGET":
        await bindTarget(message.targetUrl);
        return;
      case "BIND_PAGE_UPDATE_LOG":
        await bindCurrentPageUpdateLog(message.targetUrl);
        return;
      case "AUTO_BIND_PAGE_UPDATE_LOG":
        await autoBindCurrentPageUpdateLog();
        return;
      case "CREATE_PAGE_UPDATE_LOG":
        await createCurrentPageUpdateLog();
        return;
      case "BIND_PROJECT_UPDATE_LOG":
        await bindCurrentProjectUpdateLog(message.targetUrl);
        return;
      case "AUTO_BIND_PROJECT_UPDATE_LOG":
        await autoBindCurrentProjectUpdateLog();
        return;
      case "REVEAL_PROJECT_UPDATE_LOG":
        await revealBoundProjectUpdateLog();
        return;
      case "OPEN_PROJECT_UPDATE_LOG":
        await openBoundProjectUpdateLog();
        return;
      case "CHECK_COMPONENT_UPDATES":
        await handleCheckComponentUpdates();
        return;
      case "APPLY_COMPONENT_UPDATES":
        await handleApplyComponentUpdates();
        return;
      case "SAVE_SETTINGS":
        await updateSettings(message.settings);
        return;
      case "UPSERT_WECOM_ROBOT":
        await upsertWecomRobot(
          message.robotId,
          message.name,
          message.webhookUrl,
        );
        return;
      case "DELETE_WECOM_ROBOT":
        await deleteWecomRobot(message.robotId);
        return;
      case "SEND_WECOM_RICH_MESSAGE":
        await sendWecomRichMessage(message.robotIds);
        return;
      case "WECOM_SEND_RESULT":
        await handleWecomSendResult(message.ok, message.error);
        return;
      case "OPEN_CHANGELOG_PROJECT":
        openConfiguredChangelogProject();
        return;
      case "OPEN_HELP_MANUAL":
        openHelpManual();
        return;
      case "CREATE_CHANGELOG_CONTAINER":
        await createInitialChangelog(message.form);
        return;
      case "OPEN_CANDIDATE":
        openCandidate(message.archiveKey);
        return;
      case "USE_CANDIDATE":
        await useCandidate(message.archiveKey);
        return;
      case "GENERATE":
        await handleGenerate(
          message.form,
          message.targetUrl,
          message.pageUpdateLogUrl,
        );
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
      case "REVEAL_PAGE_UPDATE_LOG":
        await revealBoundPageUpdateLog();
        return;
      case "CLEAR_BINDING":
        await handleClearBinding();
        return;
    }
  } catch (error) {
    session.error = errorMessage(error);
    session.generating = false;
    session.openingTarget = false;
    if (
      message.type === "SEND_WECOM_RICH_MESSAGE" ||
      message.type === "WECOM_SEND_RESULT"
    ) {
      session.wecomSending = false;
    }
    if (session.componentUpdate.status === "checking") {
      session.componentUpdate = {
        status: "idle",
        changedLabels: [],
      };
    } else if (session.componentUpdate.status === "updating") {
      session.componentUpdate = {
        status: "update-available",
        changedLabels: getPendingComponentUpdateLabels(),
      };
    }
    if (session.projectUpdateLogAutoStatus !== "idle") {
      session.projectUpdateLogAutoStatus = "idle";
    }
    await postSnapshot();
  }
}

async function syncFromCurrentSelection(
  options: { post?: boolean } = {},
): Promise<boolean> {
  const page = figma.currentPage;
  const selection = page.selection;
  const { node, ownerFrame } = readSelection(selection);
  const ownerPage = ownerFrame
    ? findOwningPage(ownerFrame)
    : page;
  const pageUpdateLogBinding = ownerPage
    ? readStoredPageUpdateLogBinding(ownerPage)
    : undefined;
  const wecomSelection = session.wecomViewActive
    ? await summarizePageUpdateLogSelection(selection)
    : deferredWecomSelection(selection);

  if (!isCurrentEditorContext(page.id, selection)) {
    return false;
  }

  session.error = undefined;
  session.notice = undefined;
  if (ownerFrame?.id !== session.ownerFrameId) {
    session.form = formForOwnerFrame(session.form, ownerFrame);
  }
  session.sourceNodeId = node?.id;
  session.ownerFrameId = ownerFrame?.id;
  session.binding = ownerFrame
    ? getExactBinding(ownerFrame)
    : undefined;
  session.pageUpdateLogBinding = pageUpdateLogBinding;
  session.wecomSelection = session.wecomViewActive
    ? wecomSelection
    : deferredWecomSelection(selection);
  session.candidates = ownerFrame
    ? getSameNameCandidates(ownerFrame)
    : [];

  if (options.post !== false) {
    await postSnapshot();
  }
  return true;
}

function isCurrentEditorContext(
  pageId: string,
  selection: readonly SceneNode[],
): boolean {
  const currentSelection = figma.currentPage.selection;
  return (
    figma.currentPage.id === pageId &&
    currentSelection.length === selection.length &&
    currentSelection.every(
      (node, index) => node.id === selection[index]?.id,
    )
  );
}

async function handleSelectionChange(): Promise<void> {
  if (session.generating || session.openingTarget) return;

  if (session.temp) {
    const selected = figma.currentPage.selection[0];
    if (selected?.id !== session.temp.nodeId) {
      session.notice =
        "待复制内容仍保留在画布中，请确认复制的是 changelog 生成内容。";
    } else {
      session.notice = undefined;
    }
    await refreshWecomSelectionIfActive();
    await postSnapshot();
    return;
  }

  await syncFromCurrentSelection();
}

async function handleCurrentPageChange(): Promise<void> {
  if (session.generating || session.openingTarget) return;
  if (session.temp) {
    session.notice =
      "待复制的归档内容仍保留在原 Page，请返回后继续处理。";
    await refreshWecomSelectionIfActive();
    await postSnapshot();
    return;
  }
  session.pageUpdateLogAutoStatus = "idle";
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
  clearPendingTargetBinding(frame.id);
  session.candidates = getSameNameCandidates(frame);
  session.error = undefined;
  session.notice = "Change Log 目标已关联";
  await postSnapshot();
}

async function bindCurrentPageUpdateLog(
  targetUrl: string,
): Promise<void> {
  const parsedTarget = parseFigmaTargetUrlDetailed(targetUrl);
  if (!parsedTarget.ok) {
    throw new Error(parsedTarget.error);
  }
  const page = figma.currentPage;
  session.pageUpdateLogBinding = await bindPageUpdateLog(
    page,
    parsedTarget.target,
    session.pageUpdateLogBinding,
  );
  session.pageUpdateLogAutoStatus = "idle";
  session.error = undefined;
  session.notice = "已绑定当前页面的更新日志目录";
  await postSnapshot();
}

async function bindCurrentProjectUpdateLog(
  targetUrl: string,
): Promise<void> {
  const parsedTarget = parseFigmaTargetUrlDetailed(targetUrl);
  if (!parsedTarget.ok) throw new Error(parsedTarget.error);
  session.projectUpdateLogBinding = await bindProjectUpdateLog(
    parsedTarget.target,
    session.projectUpdateLogBinding,
  );
  session.projectUpdateLogAutoStatus = "idle";
  session.error = undefined;
  session.notice = "项目 Update Log 已绑定";
  await postSnapshot();
}

async function autoBindCurrentProjectUpdateLog(): Promise<void> {
  requireAcceptedComponentVersion();
  session.projectUpdateLogAutoStatus = "binding";
  session.error = undefined;
  session.notice = "正在查找 change log Page";
  await postSnapshot();

  const result = await autoBindOrCreateProjectUpdateLog(
    session.projectUpdateLogBinding,
    async (status) => {
      session.projectUpdateLogAutoStatus = status;
      session.notice =
        status === "creating-page"
          ? "未找到 change log Page，正在创建"
          : status === "creating-log"
            ? "正在创建项目 Update Log"
            : "正在查找项目 Update Log";
      await postSnapshot();
    },
  );
  session.projectUpdateLogBinding = result.binding;
  session.projectUpdateLogAutoStatus = "idle";
  session.notice = result.createdPage
    ? "已创建 Change Log Page、项目 Update Log 并完成绑定"
    : result.createdLog
      ? "已创建项目 Update Log 并完成绑定"
      : "已找到并绑定项目 Update Log";
  await postSnapshot();
}

async function revealBoundProjectUpdateLog(): Promise<void> {
  if (!session.projectUpdateLogBinding) {
    throw new Error("项目 Update Log 尚未绑定");
  }
  await revealProjectUpdateLog(session.projectUpdateLogBinding);
  session.notice = "已定位项目 Update Log";
  await postSnapshot();
}

async function openBoundProjectUpdateLog(): Promise<void> {
  session.projectUpdateLogBinding =
    await getProjectUpdateLogBinding();
  if (!session.projectUpdateLogBinding) {
    throw new Error("文件更新日志地址尚未绑定");
  }
  figma.openExternal(
    session.projectUpdateLogBinding.targetUrl,
  );
}

async function autoBindCurrentPageUpdateLog(): Promise<void> {
  const page = figma.currentPage;
  session.pageUpdateLogAutoStatus = "scanning";
  session.error = undefined;
  session.notice = "正在扫描当前 Page 的顶层图层";
  await postSnapshot();

  const binding = await findAndBindPageUpdateLog(
    page,
    session.pageUpdateLogBinding,
  );
  if (figma.currentPage.id !== page.id) {
    session.pageUpdateLogAutoStatus = "idle";
    await syncFromCurrentSelection();
    return;
  }
  if (binding) {
    session.pageUpdateLogBinding = binding;
    session.pageUpdateLogAutoStatus = "idle";
    session.notice = "已自动找到并绑定当前页面的更新日志目录";
  } else {
    session.pageUpdateLogAutoStatus = "not-found";
    session.notice = undefined;
  }
  await postSnapshot();
}

async function createCurrentPageUpdateLog(): Promise<void> {
  requireAcceptedComponentVersion();
  const page = figma.currentPage;
  session.pageUpdateLogAutoStatus = "creating";
  session.error = undefined;
  session.notice = "正在创建当前页面的更新日志目录";
  await postSnapshot();

  const result = await createAndBindPageUpdateLog(
    page,
    session.pageUpdateLogBinding,
  );
  if (figma.currentPage.id !== page.id) {
    session.pageUpdateLogAutoStatus = "idle";
    await syncFromCurrentSelection();
    return;
  }
  session.pageUpdateLogBinding = result.binding;
  session.pageUpdateLogAutoStatus = "idle";
  figma.currentPage.selection = [result.node];
  figma.viewport.scrollAndZoomIntoView([result.node]);
  session.notice = "Page Update Log 已创建并绑定到当前页面";
  await postSnapshot();
}

async function handleCheckComponentUpdates(): Promise<void> {
  if (
    session.componentUpdate.status === "checking" ||
    session.componentUpdate.status === "updating"
  ) {
    return;
  }
  session.componentUpdate = {
    status: "checking",
    changedLabels: [],
  };
  session.error = undefined;
  session.notice = undefined;
  await postSnapshot();

  const result = await checkComponentUpdates();
  session.componentUpdate =
    result.changedAssets.length > 0
      ? {
          status: "update-available",
          changedLabels: result.changedLabels,
        }
      : {
          status: "current",
          changedLabels: [],
        };
  session.notice =
    result.changedAssets.length > 0
      ? `发现 ${result.changedAssets.length} 个组件更新，请确认后更新`
      : "当前组件已是最新发布版本";
  await postSnapshot();
}

async function handleApplyComponentUpdates(): Promise<void> {
  if (session.componentUpdate.status !== "update-available") return;
  session.componentUpdate = {
    ...session.componentUpdate,
    status: "updating",
  };
  session.error = undefined;
  session.notice = undefined;
  await postSnapshot();

  const updatedLabels = await applyComponentUpdates();
  session.componentUpdate = {
    status: "current",
    changedLabels: [],
  };
  session.notice =
    updatedLabels.length > 0
      ? `组件已更新：${updatedLabels.join("、")}`
      : "当前组件已是最新发布版本";
  await postSnapshot();
}

async function updateSettings(settings: PluginSettings): Promise<void> {
  const value = settings.changelogProjectUrl.trim();
  if (!value) {
    session.settings = { changelogProjectUrl: "" };
  } else {
    const parsed = parseFigmaTargetUrlDetailed(value);
    if (!parsed.ok) throw new Error(parsed.error);
    session.settings = {
      changelogProjectUrl: removeFigmaNodeTarget(parsed.target.url),
    };
  }
  await saveSettings(session.settings);
  session.error = undefined;
  session.notice = session.settings.changelogProjectUrl
    ? "Changelog 项目跳转地址已保存"
    : "Changelog 项目跳转地址已清除";
  await postSnapshot();
}

async function exportConfig(): Promise<void> {
  const [settings, wecomRobots] = await Promise.all([
    loadSettings(),
    loadWecomRobots(),
  ]);
  const backup: PluginConfigBackup = {
    kind: CONFIG_BACKUP_KIND,
    version: CONFIG_BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    pluginId: figma.pluginId ?? "",
    settings,
    wecomRobots,
    bindingIndex: getBindingIndex(),
    projectUpdateLogBinding:
      readStoredProjectUpdateLogBinding(),
    pageUpdateLogBindings:
      readStoredPageUpdateLogBindings(),
  };
  const content = JSON.stringify(backup, null, 2);
  if (utf8ByteLength(content) > CONFIG_BACKUP_MAX_BYTES) {
    throw new Error("配置内容超过 512 KB，暂时无法导出");
  }
  postMessage({
    type: "CONFIG_EXPORT",
    filename: configBackupFilename(new Date()),
    content,
  });
}

async function importConfig(content: string): Promise<void> {
  if (utf8ByteLength(content) > CONFIG_BACKUP_MAX_BYTES) {
    throw new Error("配置文件超过 512 KB，请确认选择了正确的文件");
  }
  const parsed = parseConfigBackup(content);
  if (!parsed.ok) throw new Error(parsed.error);
  const { backup } = parsed;

  const normalizedSettings =
    normalizeImportedSettings(backup.settings);
  const wecomRobots = requireImportedWecomRobots(
    backup.wecomRobots,
  );
  for (const record of backup.bindingIndex) {
    requireImportedFigmaUrl(record.targetUrl);
  }
  if (backup.projectUpdateLogBinding) {
    requireImportedFigmaUrl(
      backup.projectUpdateLogBinding.targetUrl,
    );
  }
  for (const record of backup.pageUpdateLogBindings) {
    requireImportedFigmaUrl(record.targetUrl);
  }

  await saveSettings(normalizedSettings);
  await saveWecomRobots(wecomRobots);
  mergeBindingIndex(backup.bindingIndex);
  const bindingResult = importStoredUpdateLogBindings(
    backup.projectUpdateLogBinding,
    backup.pageUpdateLogBindings,
  );

  session.settings = await loadSettings();
  session.wecomRobots = await loadWecomRobots();
  session.projectUpdateLogBinding =
    await getProjectUpdateLogBinding();
  await syncFromCurrentSelection({ post: false });
  session.error = undefined;
  session.notice = [
    "配置导入完成",
    `恢复 ${wecomRobots.length} 个群机器人`,
    `恢复 ${backup.bindingIndex.length} 条历史绑定`,
    `导入 ${bindingResult.imported} 条日志绑定`,
    bindingResult.skipped > 0
      ? `跳过 ${bindingResult.skipped} 条不属于当前文件的页面绑定`
      : "",
  ]
    .filter(Boolean)
    .join("；");
  await postSnapshot();
}

function normalizeImportedSettings(
  settings: PluginSettings,
): PluginSettings {
  const value = settings.changelogProjectUrl.trim();
  if (!value) return { changelogProjectUrl: "" };
  const parsed = parseFigmaTargetUrlDetailed(value);
  if (!parsed.ok) throw new Error(parsed.error);
  return {
    changelogProjectUrl: removeFigmaNodeTarget(
      parsed.target.url,
    ),
  };
}

function requireImportedFigmaUrl(value: string): void {
  const parsed = parseFigmaTargetUrlDetailed(value);
  if (!parsed.ok) {
    throw new Error(`配置文件包含无效的 Figma 地址：${parsed.error}`);
  }
}

function requireImportedWecomRobots(
  robots: AppSnapshot["wecomRobots"],
): AppSnapshot["wecomRobots"] {
  if (robots.length > WECOM_ROBOT_LIMIT) {
    throw new Error(
      `配置文件中的群机器人超过 ${WECOM_ROBOT_LIMIT} 个，请减少后重新导入`,
    );
  }
  const ids = new Set(robots.map((robot) => robot.id.trim()));
  if (ids.size !== robots.length || ids.has("")) {
    throw new Error("配置文件包含重复或无效的群机器人标识");
  }
  const normalized = normalizeWecomRobots(robots);
  if (normalized.length !== robots.length) {
    throw new Error(
      "配置文件包含无效或重复的企业微信 Webhook 地址",
    );
  }
  return normalized;
}

function configBackupFilename(date: Date): string {
  const digits = (value: number) => String(value).padStart(2, "0");
  return [
    "prototype-changelog-config-",
    date.getFullYear(),
    digits(date.getMonth() + 1),
    digits(date.getDate()),
    "-",
    digits(date.getHours()),
    digits(date.getMinutes()),
    digits(date.getSeconds()),
    ".json",
  ].join("");
}

async function sendWecomRichMessage(
  robotIds: string[],
): Promise<void> {
  if (session.wecomSending) return;

  const uniqueIds = [...new Set(robotIds)];
  const robots = uniqueIds
    .map((id) =>
      session.wecomRobots.find((robot) => robot.id === id),
    )
    .filter(
      (robot): robot is AppSnapshot["wecomRobots"][number] =>
        Boolean(robot),
    );
  if (robots.length === 0) {
    throw new Error("请至少选择一个企业微信群机器人");
  }
  if (robots.length !== uniqueIds.length) {
    throw new Error("所选群机器人已发生变化，请重新选择");
  }
  const details = await readSelectedPageUpdateLogDetails(
    figma.currentPage.selection,
  );
  session.projectUpdateLogBinding =
    await getProjectUpdateLogBinding();
  if (!session.projectUpdateLogBinding) {
    throw new Error(
      "请先在插件设置中绑定“文件更新日志地址”",
    );
  }
  const content = formatWecomUpdateMessage({
    pageUrl: session.projectUpdateLogBinding.targetUrl,
    details,
    sentAt: formatLocalDateTime(),
    senderName: getCurrentFigmaUserState().name,
  });
  const messageBytes = utf8ByteLength(content);
  if (messageBytes > WECOM_MARKDOWN_V2_MAX_BYTES) {
    throw new Error(
      `格式化后的消息为 ${messageBytes} 字节，超过企微 markdown_v2 的 ${WECOM_MARKDOWN_V2_MAX_BYTES} 字节限制，请减少所选更新记录`,
    );
  }

  session.wecomSending = true;
  session.error = undefined;
  session.notice = `正在向 ${robots.length} 个群发送 ${details.length} 条更新记录`;
  await postSnapshot();

  postMessage({
    type: "SEND_WECOM_RICH_MESSAGE",
    targets: robots.map((robot) => ({
      id: robot.id,
      webhookUrl: robot.webhookUrl,
    })),
    content,
  });
}

async function upsertWecomRobot(
  robotId: string | undefined,
  nameInput: string,
  webhookInput: string,
): Promise<void> {
  const validation = validateWecomWebhookUrl(webhookInput.trim());
  if (!validation.ok) throw new Error(validation.error);
  const existing = robotId
    ? session.wecomRobots.find((robot) => robot.id === robotId)
    : undefined;
  if (robotId && !existing) {
    throw new Error("需要修改的群机器人已不存在");
  }
  if (!existing && session.wecomRobots.length >= WECOM_ROBOT_LIMIT) {
    throw new Error(`最多只能添加 ${WECOM_ROBOT_LIMIT} 个群机器人`);
  }
  if (
    hasDuplicateWecomWebhook(
      session.wecomRobots,
      validation.url,
      robotId,
    )
  ) {
    throw new Error("该 Webhook 地址已经绑定到其他群机器人");
  }

  const name =
    nameInput.trim() ||
    nextDefaultWecomRobotName(session.wecomRobots, robotId);
  const robot = {
    id: existing?.id ?? `robot-${makeArchiveKey()}`,
    name,
    webhookUrl: validation.url,
  };
  session.wecomRobots = existing
    ? session.wecomRobots.map((item) =>
        item.id === existing.id ? robot : item,
      )
    : [...session.wecomRobots, robot];
  await saveWecomRobots(session.wecomRobots);
  session.error = undefined;
  session.notice = existing
    ? "群机器人已更新"
    : "群机器人已添加";
  await postSnapshot();
}

async function deleteWecomRobot(robotId: string): Promise<void> {
  const next = session.wecomRobots.filter(
    (robot) => robot.id !== robotId,
  );
  if (next.length === session.wecomRobots.length) {
    throw new Error("需要删除的群机器人已不存在");
  }
  session.wecomRobots = next;
  await saveWecomRobots(next);
  session.error = undefined;
  session.notice = "群机器人已删除";
  await postSnapshot();
}

function readCurrentFigmaUserState(): FigmaCurrentUserState {
  const pluginId = figma.pluginId;
  try {
    const name = figma.currentUser?.name.trim();
    if (!name) {
      return { status: "unavailable", pluginId };
    }
    if (name.toLowerCase() === "anonymous") {
      return { status: "anonymous", pluginId };
    }
    return { status: "available", name, pluginId };
  } catch (error) {
    // Figma keeps the permission set from the manifest that was originally
    // imported. Keep notification sending available until the user reimports
    // the plugin with the currentuser permission.
    const message = errorMessage(error).toLowerCase();
    return {
      status: message.includes("currentuser")
        ? "permission-missing"
        : "unavailable",
      pluginId,
    };
  }
}

function getCurrentFigmaUserState(): FigmaCurrentUserState {
  currentFigmaUserStateCache ??= readCurrentFigmaUserState();
  return currentFigmaUserStateCache;
}

function requireCurrentFigmaUserName(): string {
  const state = getCurrentFigmaUserState();
  if (state.status === "available" && state.name) {
    return state.name;
  }
  if (state.status === "permission-missing") {
    throw new Error(
      "无法读取当前 Figma 账号名称，请重新导入已声明 currentuser 权限的插件",
    );
  }
  if (state.status === "anonymous") {
    throw new Error(
      "当前 Figma 用户为匿名状态，无法写入操作人名称",
    );
  }
  throw new Error(
    "暂时无法读取当前 Figma 账号名称，请确认已登录后重试",
  );
}

async function handleWecomSendResult(
  ok: boolean,
  error?: string,
): Promise<void> {
  if (!session.wecomSending) return;
  session.wecomSending = false;
  if (!ok) {
    throw new Error(error || "企微消息请求发送失败，请检查网络后重试");
  }
  session.error = undefined;
  session.notice = "企微消息已发出，请前往目标群聊确认";
  await postSnapshot();
}

function openConfiguredChangelogProject(): void {
  const targetUrl = session.settings.changelogProjectUrl.trim();
  if (!targetUrl) {
    throw new Error("尚未绑定 Changelog 项目跳转地址");
  }
  figma.openExternal(removeFigmaNodeTarget(targetUrl));
}

function openHelpManual(): void {
  figma.openExternal(
    "https://xcnkdr7a342z.feishu.cn/wiki/PK2Ywmm46iD3mwkcSd1cfqW8nCf?from=from_copylink",
  );
}

async function createInitialChangelog(
  initialForm: InitialChangelogForm,
): Promise<void> {
  requireAcceptedComponentVersion();
  if (session.generating) return;
  if (session.temp) {
    throw new Error("请先处理画布中已有的待复制内容");
  }
  const bodyText = initialForm.bodyText.trim();
  if (!bodyText) {
    throw new Error("请输入初始版本的更新内容");
  }
  const ownerFrame = await requireOwnerFrame();
  const form: ArchiveForm = {
    ...session.form,
    logNameMode: initialForm.logNameMode,
    customLogName: initialForm.customLogName,
  };
  const logFrameName = requireLogFrameName(form, ownerFrame);
  session.form = form;
  saveLogNamePreference(ownerFrame, form);
  await persistCurrentDraft();
  const creatorName = requireCurrentFigmaUserName();
  const configuredUrl = session.settings.changelogProjectUrl.trim();
  if (!configuredUrl) {
    throw new Error("请先在插件设置中配置 Changelog 项目跳转地址");
  }
  const parsed = parseFigmaTargetUrlDetailed(configuredUrl);
  if (!parsed.ok) throw new Error(parsed.error);
  const navigationUrl = removeFigmaNodeTarget(parsed.target.url);

  session.generating = true;
  session.error = undefined;
  session.notice = "正在创建初始 Change Log";
  await postSnapshot();
  try {
    const result = await generateInitialChangelogContainer(
      ownerFrame,
      navigationUrl,
      creatorName,
      logFrameName,
      bodyText,
      initialForm.insertUpdateLogs,
    );
    session.temp = result.temp;
    session.generating = false;
    session.notice =
      "初始 Change Log 已生成并选中，请使用 Figma 原生快捷键复制";
    await postSnapshot();
  } catch (error) {
    session.generating = false;
    throw error;
  }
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
  session.notice = "已为当前归档主体建立精确关联";
  await postSnapshot();
}

function openCandidate(archiveKey: string): void {
  const candidate = getBindingIndex().find(
    (record) => record.archiveKey === archiveKey,
  );
  if (!candidate) {
    throw new Error("该历史关联已不存在，请输入新的 Change Log 链接");
  }
  figma.openExternal(candidate.targetUrl);
}

async function handleGenerate(
  form: ArchiveForm,
  targetUrl?: string,
  pageUpdateLogUrl?: string,
): Promise<void> {
  requireAcceptedComponentVersion();
  if (session.generating) return;

  session.form = form;
  const errors = validateForm(form);
  if (hasFormErrors(errors)) {
    const first = Object.keys(errors)[0] as keyof typeof errors | undefined;
    if (first) postMessage({ type: "FOCUS_FIELD", field: first });
    throw new Error("请先修正表单中的问题");
  }

  const { content, ownerFrame } = requireCurrentSelection();
  const logFrameName = requireLogFrameName(form, ownerFrame);
  const ownerPage = findOwningPage(ownerFrame);
  if (!ownerPage) {
    throw new Error("无法确定当前原型所属的 Page");
  }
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
    clearPendingTargetBinding(ownerFrame.id);
  }
  if (!session.binding) {
    throw new Error("请先关联 Change Log 目标");
  }
  if (pageUpdateLogUrl) {
    const parsedPageUpdateLog = parseFigmaTargetUrlDetailed(
      pageUpdateLogUrl,
    );
    if (!parsedPageUpdateLog.ok) {
      throw new Error(parsedPageUpdateLog.error);
    }
    session.pageUpdateLogBinding = await bindPageUpdateLog(
      ownerPage,
      parsedPageUpdateLog.target,
      session.pageUpdateLogBinding,
    );
  } else {
    session.pageUpdateLogBinding =
      await getPageUpdateLogBinding(ownerPage);
  }
  if (!session.pageUpdateLogBinding) {
    throw new Error(
      "请先关联当前 Page 的 Page Update Log selection link",
    );
  }
  session.projectUpdateLogBinding =
    await getProjectUpdateLogBinding();
  if (!session.projectUpdateLogBinding) {
    throw new Error("请先在插件设置中绑定项目 Update Log");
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
  saveLogNamePreference(ownerFrame, form);
  session.error = undefined;
  session.notice =
    form.archiveMode === "image"
      ? "正在加载组件并将选中图层生成 PNG"
      : "正在加载组件并冻结原型内容";
  await persistCurrentDraft();
  await postSnapshot();

  try {
    const creatorName = requireCurrentFigmaUserName();
    const generationStartedAt = Date.now();
    const result = await generateChangelog(
      content,
      ownerFrame,
      session.binding,
      form,
      creatorName,
      logFrameName,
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
  if (session.openingTarget) return;
  session.openingTarget = true;
  await requireTempNode();
  const temp = session.temp;
  if (!temp) {
    throw new Error("生成内容已不存在，请重新生成");
  }
  if (temp.kind === "initial-container") {
    await openInitialChangelogTarget(temp);
    return;
  }
  if (!session.binding) {
    const frame = await requireOwnerFrame();
    session.binding = getExactBinding(frame);
  }
  if (!session.binding) {
    throw new Error("目标关联已丢失，请重新关联后再打开");
  }

  const ownerFrame = await requireOwnerFrame();
  const ownerPage = findOwningPage(ownerFrame);
  if (!ownerPage) {
    throw new Error("无法确定当前原型所属的 Page");
  }
  session.pageUpdateLogBinding =
    await getPageUpdateLogBinding(ownerPage);
  if (!session.pageUpdateLogBinding) {
    throw new Error(
      "当前 Page 的 Page Update Log 关联已丢失，请重新生成并绑定",
    );
  }
  session.projectUpdateLogBinding =
    await getProjectUpdateLogBinding();
  if (!session.projectUpdateLogBinding) {
    throw new Error(
      "项目 Update Log 关联已丢失，请先在插件设置中重新绑定",
    );
  }

  session.error = undefined;
  session.notice =
    "正在生成页面与项目更新日志并打开 Change Log";
  await postSnapshot();

  let pageUpdateLogCompleted = false;
  let projectUpdateLogCompleted = false;
  try {
    const detailInput = {
      page: ownerPage,
      binding: session.pageUpdateLogBinding,
      operationId: `${temp.archiveKey}:${temp.createdAt}`,
      frameId: temp.sourceNodeId,
      frameName: temp.logFrameName ?? temp.sourceFrameName,
      archiveDate: temp.archiveDate,
      createdAt: temp.createdAt,
      creatorName:
        temp.creatorName ?? requireCurrentFigmaUserName(),
      bodyText: temp.bodyText ?? session.form.bodyText.trim(),
      referenceTitle:
        temp.referenceTitle ?? session.form.linkTitle.trim(),
      referenceUrl: temp.referenceUrl ?? session.form.linkUrl.trim(),
      changelogTargetUrl: temp.targetUrl,
    };
    await appendPageUpdateLogDetail(detailInput);
    pageUpdateLogCompleted = true;
    await appendPageUpdateLogDetail({
      ...detailInput,
      page: await requirePageById(
        session.projectUpdateLogBinding.pageId,
      ),
      binding: session.projectUpdateLogBinding,
    });
    projectUpdateLogCompleted = true;
    figma.openExternal(temp.targetUrl);
  } catch (error) {
    session.openingTarget = false;
    if (pageUpdateLogCompleted || projectUpdateLogCompleted) {
      throw new Error(
        `${pageUpdateLogCompleted ? "页面更新日志已生成" : "页面更新日志未完成"}，${projectUpdateLogCompleted ? "项目更新日志已生成" : "项目更新日志未完成"}；剪贴板内容未被修改。${errorMessage(error)}`,
      );
    }
    throw error;
  }

  await removeCurrentTemp();
  session.openingTarget = false;
  session.notice =
    "页面与项目更新日志均已置顶，Change Log 跳转已发起。请在目标位置粘贴并置顶。";
  await postSnapshot();
}

async function openInitialChangelogTarget(
  temp: TempRecord,
): Promise<void> {
  const ownerFrame = await requireOwnerFrame();
  const ownerPage = findOwningPage(ownerFrame);
  if (!ownerPage) {
    session.openingTarget = false;
    throw new Error("无法确定当前原型所属的 Page");
  }
  const parsed = parseFigmaTargetUrlDetailed(temp.targetUrl);
  if (!parsed.ok) {
    session.openingTarget = false;
    throw new Error("已配置的 Changelog 项目地址无效，请重新配置");
  }

  session.error = undefined;
  session.notice = temp.insertUpdateLogs
    ? "正在生成页面与文件更新日志并打开 Changelog 项目"
    : "正在打开 Changelog 项目";
  await postSnapshot();
  let pageUpdateLogCompleted = false;
  let projectUpdateLogCompleted = false;
  try {
    if (temp.insertUpdateLogs) {
      session.pageUpdateLogBinding =
        await getPageUpdateLogBinding(ownerPage);
      if (!session.pageUpdateLogBinding) {
        throw new Error(
          "当前 Page 的功能模块更新日志关联已丢失，请重新配置",
        );
      }
      session.projectUpdateLogBinding =
        await getProjectUpdateLogBinding();
      if (!session.projectUpdateLogBinding) {
        throw new Error("文件更新日志关联已丢失，请重新配置");
      }
      const detailInput = {
        page: ownerPage,
        binding: session.pageUpdateLogBinding,
        operationId: `${temp.archiveKey}:${temp.createdAt}`,
        frameId: temp.sourceNodeId,
        frameName: temp.logFrameName ?? temp.sourceFrameName,
        archiveDate: temp.archiveDate,
        createdAt: temp.createdAt,
        creatorName:
          temp.creatorName ?? requireCurrentFigmaUserName(),
        bodyText: temp.bodyText ?? "初始版本",
        referenceTitle: "",
        referenceUrl: "",
        changelogTargetUrl: temp.targetUrl,
      };
      await appendPageUpdateLogDetail(detailInput);
      pageUpdateLogCompleted = true;
      await appendPageUpdateLogDetail({
        ...detailInput,
        page: await requirePageById(
          session.projectUpdateLogBinding.pageId,
        ),
        binding: session.projectUpdateLogBinding,
      });
      projectUpdateLogCompleted = true;
    }
    markPendingTargetBinding(ownerFrame);
    figma.openExternal(removeFigmaNodeTarget(parsed.target.url));
    await removeCurrentTemp();
    figma.currentPage.selection = [ownerFrame];
    session.openingTarget = false;
    session.binding = getExactBinding(ownerFrame);
    session.candidates = getSameNameCandidates(ownerFrame);
    session.notice = temp.insertUpdateLogs
      ? "功能模块与文件更新日志均已置顶，并已打开 Changelog 项目。粘贴后请复制新容器的 selection link，返回原型文件完成精确关联"
      : "已打开 Changelog 项目。粘贴后请复制新容器的 selection link，返回原型文件完成精确关联";
    await postSnapshot();
  } catch (error) {
    session.openingTarget = false;
    if (pageUpdateLogCompleted || projectUpdateLogCompleted) {
      throw new Error(
        `${pageUpdateLogCompleted ? "功能模块更新日志已生成" : "功能模块更新日志未完成"}，${projectUpdateLogCompleted ? "文件更新日志已生成" : "文件更新日志未完成"}；临时内容仍保留。${errorMessage(error)}`,
      );
    }
    throw error;
  }
}

function openBoundTarget(): void {
  if (!session.binding) {
    throw new Error("当前归档主体尚未关联 Change Log 目标");
  }
  figma.openExternal(session.binding.targetUrl);
}

async function revealBoundPageUpdateLog(): Promise<void> {
  const page = figma.currentPage;
  session.pageUpdateLogBinding =
    session.pageUpdateLogBinding ??
    (await getPageUpdateLogBinding(page));
  if (!session.pageUpdateLogBinding) {
    throw new Error("当前 Page 尚未关联 Page Update Log");
  }
  await revealPageUpdateLog(page, session.pageUpdateLogBinding);
  session.notice = "已定位当前 Page 的 Page Update Log";
  await postSnapshot();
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
  if (!isArchivableFrame(owner)) {
    session.binding = undefined;
    session.candidates = [];
    return;
  }

  session.binding = getExactBinding(owner);
  session.candidates = getSameNameCandidates(owner);
  session.form = formForOwnerFrame(session.form, owner);
  const ownerPage = findOwningPage(owner);
  session.pageUpdateLogBinding = ownerPage
    ? await getPageUpdateLogBinding(ownerPage)
    : undefined;
}

async function persistCurrentDraft(): Promise<void> {
  await persistFormDraft(session.form);
}

async function persistFormDraft(form: ArchiveForm): Promise<void> {
  const fileIdentity = await getFileIdentity();
  await saveSharedDraft(fileIdentity, form);
}

async function persistLogNamePreference(
  form: ArchiveForm,
  ownerFrameId?: string,
): Promise<void> {
  if (!ownerFrameId) return;
  const owner = await figma.getNodeByIdAsync(ownerFrameId);
  if (isArchivableFrame(owner)) {
    saveLogNamePreference(owner, form);
  }
}

function formForOwnerFrame(
  form: ArchiveForm,
  ownerFrame?: ArchiveOwnerNode,
): ArchiveForm {
  const preference = ownerFrame
    ? readLogNamePreference(ownerFrame)
    : { mode: "frame" as const, customName: "" };
  return {
    ...form,
    logNameMode: preference.mode,
    customLogName: preference.customName,
  };
}

function requireLogFrameName(
  form: ArchiveForm,
  ownerFrame: ArchiveOwnerNode,
): string {
  if (form.logNameMode !== "custom") return ownerFrame.name;
  const customName = form.customLogName.trim();
  if (!customName) {
    postMessage({
      type: "FOCUS_FIELD",
      field: "customLogName",
    });
    throw new Error("请输入用于日志记录的名称");
  }
  return customName;
}

function requireCurrentSelection(): {
  content: SceneNode;
  ownerFrame: ArchiveOwnerNode;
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
      "归档内容已被移动到另一个页面级归档主体",
    );
  }
  return node;
}

async function requireOwnerFrame(): Promise<ArchiveOwnerNode> {
  if (!session.ownerFrameId) {
    throw new Error(
      "没有找到归档内容所属的页面级原型、组件或组件实例",
    );
  }
  const node = await figma.getNodeByIdAsync(session.ownerFrameId);
  if (!isArchivableFrame(node)) {
    throw new Error("用于目标关联的页面级归档主体已不存在");
  }
  return node;
}

async function requireOwnerPage(): Promise<PageNode> {
  const frame = await requireOwnerFrame();
  const page = findOwningPage(frame);
  if (!page) throw new Error("无法确定当前原型所属的 Page");
  return page;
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
  const page = figma.currentPage;
  const currentSelection = page.selection;
  const selection = await selectionForSnapshot(currentSelection);
  const snapshot: AppSnapshot = {
    initializing: session.initializing,
    currentPageId: page.id,
    currentPageName: page.name,
    selection,
    form: session.form,
    binding: session.binding,
    pageUpdateLogBinding: session.pageUpdateLogBinding,
    pageUpdateLogAutoStatus: session.pageUpdateLogAutoStatus,
    projectUpdateLogBinding: session.projectUpdateLogBinding,
    projectUpdateLogAutoStatus:
      session.projectUpdateLogAutoStatus,
    componentUpdate: session.componentUpdate,
    settings: session.settings,
    wecomRobots: session.wecomRobots,
    wecomSending: session.wecomSending,
    wecomSelection: session.wecomSelection,
    figmaCurrentUser: getCurrentFigmaUserState(),
    candidates: session.candidates.map((candidate) => ({
      ...candidate,
      isExact: false,
    })),
    targetBindingRequired:
      Boolean(session.ownerFrameId) &&
      !session.binding &&
      getPendingTargetBindingFrameId() === session.ownerFrameId,
    temp: session.temp,
    stage: session.generating
      ? "generating"
      : session.temp
        ? "ready-to-copy"
        : "editing",
    openingTarget: session.openingTarget,
    notice: session.notice,
    error: session.error,
  };
  postMessage({ type: "SNAPSHOT", snapshot });
}

function deferredWecomSelection(
  selection: readonly SceneNode[],
): AppSnapshot["wecomSelection"] {
  if (selection.length === 0) {
    return {
      status: "none",
      count: 0,
      names: [],
      message: "请选择一条或多条需要发布的更新记录",
    };
  }
  return {
    status: "checking",
    count: 0,
    names: [],
    message: "正在检查当前选择",
  };
}

async function refreshWecomSelectionIfActive(): Promise<void> {
  const selection = figma.currentPage.selection;
  if (!session.wecomViewActive) {
    session.wecomSelection = deferredWecomSelection(selection);
    return;
  }
  const pageId = figma.currentPage.id;
  const summary = await summarizePageUpdateLogSelection(selection);
  if (
    session.wecomViewActive &&
    isCurrentEditorContext(pageId, selection)
  ) {
    session.wecomSelection = summary;
  }
}

async function requirePageById(pageId: string): Promise<PageNode> {
  const node = await figma.getNodeByIdAsync(pageId);
  if (node?.type !== "PAGE") {
    throw new Error("项目 Update Log 所属 Page 已不存在");
  }
  return node;
}

function requireAcceptedComponentVersion(): void {
  if (session.componentUpdate.status === "update-available") {
    throw new Error("发现组件新版本，请先在设置中完成组件更新");
  }
  if (
    session.componentUpdate.status === "checking" ||
    session.componentUpdate.status === "updating"
  ) {
    throw new Error("组件版本处理中，请稍后再试");
  }
}

async function selectionForSnapshot(
  currentSelection: readonly SceneNode[],
): Promise<
  ReturnType<typeof readSelection>["summary"]
> {
  if (session.temp && session.sourceNodeId) {
    const source = await figma.getNodeByIdAsync(session.sourceNodeId);
    const owner = session.ownerFrameId
      ? await figma.getNodeByIdAsync(session.ownerFrameId)
      : undefined;
    if (isSceneNode(source) && isArchivableFrame(owner)) {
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
        isArchivableFrame(owner)
          ? findOwningPage(owner)?.name
          : undefined,
      ownerFrameId: session.temp.sourceNodeId,
      ownerFrameName: session.temp.sourceFrameName,
      message: "已生成待复制内容",
    };
  }
  return readSelection(currentSelection).summary;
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
