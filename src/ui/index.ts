import type {
  AppSnapshot,
  ArchiveForm,
  BindingCandidate,
  FormErrors,
  PluginToUiMessage,
  UiToPluginMessage,
} from "../shared/types";
import {
  hasFormErrors,
  isFormDirty,
  parseFigmaTargetUrlDetailed,
  validateForm,
} from "../shared/utils";

const app = requireAppRoot();

let snapshot: AppSnapshot | undefined;
let form: ArchiveForm = {
  bodyText: "",
  linkTitle: "",
  linkUrl: "",
};
let targetUrl = "";
let pageUpdateLogUrl = "";
let projectUpdateLogUrl = "";
let settingsChangelogUrl = "";
let editingSettingsChangelogUrl = false;
const pageUpdateLogUrls = new Map<string, string>();
let activeSheet:
  | "changelog"
  | "page-update-log"
  | "page-update-log-auto"
  | "project-update-log"
  | "settings"
  | undefined;
let savingSheet = false;
let touched = new Set<keyof FormErrors>();
let saveTimer: number | undefined;

window.onmessage = (event: MessageEvent<{ pluginMessage?: PluginToUiMessage }>) => {
  const message = event.data.pluginMessage;
  if (!message) return;

  if (message.type === "SNAPSHOT") {
    const sourceChanged =
      snapshot?.selection.nodeId !== message.snapshot.selection.nodeId;
    const pageChanged =
      snapshot?.currentPageId !== message.snapshot.currentPageId;
    snapshot = message.snapshot;
    form = message.snapshot.form;
    if (sourceChanged) {
      if (activeSheet !== "changelog") targetUrl = "";
    }
    if (pageChanged) {
      pageUpdateLogUrl =
        pageUpdateLogUrls.get(message.snapshot.currentPageId) ?? "";
      if (activeSheet === "page-update-log") activeSheet = undefined;
    }
    if (savingSheet) {
      const saved =
        (activeSheet === "changelog" &&
          Boolean(message.snapshot.binding)) ||
        (activeSheet === "page-update-log" &&
          Boolean(message.snapshot.pageUpdateLogBinding)) ||
        (activeSheet === "project-update-log" &&
          Boolean(message.snapshot.projectUpdateLogBinding)) ||
        activeSheet === "settings";
      if (saved && !message.snapshot.error) activeSheet = undefined;
      savingSheet = false;
    }
    if (
      activeSheet === "page-update-log-auto" &&
      message.snapshot.pageUpdateLogBinding &&
      !message.snapshot.error
    ) {
      activeSheet = undefined;
    }
    render();
    return;
  }

  if (message.type === "FOCUS_FIELD") {
    touched.add(message.field);
    render();
    requestAnimationFrame(() => {
      document
        .querySelector<HTMLInputElement | HTMLTextAreaElement>(
          `[name="${message.field}"]`,
        )
        ?.focus();
    });
    return;
  }

  if (message.type === "COPY_TEXT") {
    void copyPlainText(message.text);
  }
};

post({ type: "UI_READY" });

function render(): void {
  if (!snapshot) {
    app.innerHTML = `
      <div class="shell">
        <header class="topbar">
          <h1>Prototype Changelog</h1>
        </header>
        <div class="content">
          <div class="loading-state" role="status" aria-live="polite">
            <span class="loading-label">正在读取插件状态</span>
            <span class="loading-block loading-block-wide" aria-hidden="true"></span>
            <span class="loading-block" aria-hidden="true"></span>
            <span class="loading-block loading-block-field" aria-hidden="true"></span>
          </div>
        </div>
      </div>
    `;
    return;
  }

  app.innerHTML = `
    <div class="shell">
      <header class="topbar">
        <h1>Prototype Changelog</h1>
        <button class="text-button topbar-action" type="button" data-action="open-settings">设置</button>
      </header>
      <div class="content">
        ${renderMessages()}
        ${renderConnectionStatus()}
        ${snapshot.stage === "ready-to-copy" ? renderReadyState() : renderEditor()}
      </div>
      ${snapshot.stage === "ready-to-copy" ? "" : renderFooter()}
      ${renderBottomSheet()}
    </div>
  `;
  bindEvents();
}

function renderEditor(): string {
  return `
    <section class="section">
      ${renderSelection()}
    </section>
    <section class="section">
      ${renderForm()}
    </section>
  `;
}

function renderSelection(): string {
  if (!snapshot) return "";
  const selection = snapshot.selection;
  const valid = selection.status === "valid";
  return `
    <div class="selection-summary">
      <h2>当前选择</h2>
      <div class="selection-current ${valid ? "valid" : ""}">
        <div class="selection-name">${escapeHtml(selection.name ?? "未选择原型")}</div>
        <span class="selection-status">${valid ? "已选择" : "未选择"}</span>
      </div>
    </div>
  `;
}

function renderForm(): string {
  const errors = validateForm(form);
  return `
    ${field({
      name: "bodyText",
      label: "更新内容",
      value: form.bodyText,
      placeholder: "请输入更新内容，清晰描述本次变更点。",
      error: errors.bodyText,
      textarea: true,
    })}
    ${field({
      name: "linkTitle",
      label: "资源链接文字标题",
      value: form.linkTitle,
      placeholder: "例如 PRD 文档",
      optional: true,
      error: errors.linkTitle,
    })}
    ${field({
      name: "linkUrl",
      label: "资源 Link",
      value: form.linkUrl,
      placeholder: "https://",
      optional: true,
      error: errors.linkUrl,
    })}
    <div class="form-actions">
      <button
        class="text-button danger"
        type="button"
        data-action="clear-form"
        ${isFormDirty(form) ? "" : "disabled"}
      >一键清除</button>
    </div>
  `;
}

function renderConnectionStatus(): string {
  if (!snapshot) return "";
  return `
    <section class="connection-panel" aria-label="关联配置">
      ${renderPageUpdateLogStatus()}
      ${renderChangelogStatus()}
    </section>
  `;
}

function renderPageUpdateLogStatus(): string {
  if (!snapshot) return "";
  const binding = snapshot.pageUpdateLogBinding;
  return `
    <div class="connection-row ${binding ? "bound" : ""}">
      <div class="connection-copy">
        <strong>Page Update Log</strong>
        <span>${binding ? "已绑定更新日志目录" : "当前页面未配置更新日志目录"}</span>
      </div>
      <div class="connection-actions">
        ${
          binding
            ? `
              <button class="text-button" type="button" data-action="reveal-page-update-log">查看</button>
              <button class="text-button" type="button" data-action="configure-page-update-log">更改</button>
            `
            : `
              <button class="text-button" type="button" data-action="auto-bind-page-update-log">自动绑定</button>
              <button class="button small" type="button" data-action="configure-page-update-log">配置</button>
            `
        }
      </div>
    </div>
  `;
}

function renderChangelogStatus(): string {
  if (!snapshot) return "";
  const validSelection = snapshot.selection.status === "valid";
  const binding = snapshot.binding;
  const title = binding
    ? "已绑定 Change Log 容器"
    : validSelection
      ? "当前原型未配置 Change Log 容器"
      : "选择原型后配置 Change Log 容器";
  return `
    <div class="connection-row ${binding ? "bound" : ""}">
      <div class="connection-copy">
        <strong>Changelog</strong>
        <span>${title}</span>
      </div>
      <div class="connection-actions">
        ${
          binding
            ? `
              <button class="text-button" type="button" data-action="open-bound">查看</button>
              <button class="text-button" type="button" data-action="configure-changelog">更改</button>
            `
            : `
              <button class="text-button" type="button" data-action="configure-changelog" ${validSelection ? "" : "disabled"}>配置</button>
              <button class="button small" type="button" data-action="create-changelog" ${validSelection ? "" : "disabled"}>创建</button>
            `
        }
      </div>
    </div>
  `;
}

function renderPageUpdateLogSheet(): string {
  const validation = validatePageUpdateLogUrl(pageUpdateLogUrl);
  const showError = pageUpdateLogUrl.length > 0 && !validation.ok;
  return `
    <label class="field">
      <span class="label-row"><span class="label">Page Update Log 链接</span></span>
      <input
        name="pageUpdateLogUrl"
        type="url"
        value="${escapeAttribute(pageUpdateLogUrl)}"
        placeholder="粘贴当前 Page 内组件实例的 Figma URL"
        aria-invalid="${showError}"
      />
      <div
        class="field-error"
        data-page-update-log-error
        ${showError ? "" : "hidden"}
      >${showError ? escapeHtml(validation.ok ? "" : validation.error) : ""}</div>
    </label>
  `;
}

function renderChangelogSheet(): string {
  if (!snapshot) return "";
  const candidates = snapshot.candidates;
  const targetValidation = parseFigmaTargetUrlDetailed(targetUrl);
  const showTargetError = targetUrl.length > 0 && !targetValidation.ok;
  return `
    ${
      candidates.length
        ? `
          <div class="candidates">
            ${candidates.map(renderCandidate).join("")}
          </div>
          <div class="divider-label">或使用新链接</div>
        `
        : ""
    }
    <label class="field">
      <span class="label-row"><span class="label">目标链接</span></span>
      <input
        name="targetUrl"
        type="url"
        value="${escapeAttribute(targetUrl)}"
        placeholder="粘贴 Figma URL"
        aria-invalid="${showTargetError}"
      />
      ${
        `<div class="field-error" data-target-error ${showTargetError ? "" : "hidden"}>${
          showTargetError
            ? escapeHtml(targetValidation.ok ? "" : targetValidation.error)
            : ""
        }</div>`
      }
    </label>
  `;
}

function renderPageUpdateLogAutoSheet(): string {
  const status = snapshot?.pageUpdateLogAutoStatus ?? "idle";
  if (status === "idle" || status === "scanning") {
    return `
      <div class="sheet-result" role="status">
        <strong>正在扫描当前 Page</strong>
        <p class="hint">只检查当前页面的顶层图层，不会扫描任何子图层。</p>
      </div>
    `;
  }
  if (status === "creating") {
    return `
      <div class="sheet-result" role="status">
        <strong>正在创建更新日志目录</strong>
        <p class="hint">组件将插入当前 Page，并自动写入页面名称。</p>
      </div>
    `;
  }
  return `
    <div class="sheet-result">
      <strong>当前 Page 未找到更新日志目录</strong>
      <p class="hint">你可以自动插入指定组件，或返回手动粘贴 selection link。</p>
      <div class="sheet-result-actions">
        <button class="button primary" type="button" data-action="create-page-update-log">创建更新日志目录</button>
        <button class="button" type="button" data-action="manual-page-update-log">手动创建</button>
      </div>
    </div>
  `;
}

function renderSettingsSheet(): string {
  const configuredUrl =
    snapshot?.settings.changelogProjectUrl.trim() ?? "";
  if (configuredUrl && !editingSettingsChangelogUrl) {
    const parsed = parseFigmaTargetUrlDetailed(configuredUrl);
    const targetName = parsed.ok
      ? parsed.target.fileName
      : configuredUrl;
    return `
      <div class="settings-block settings-block-first">
        <div class="settings-block-head">
          <div>
            <strong>Changelog 项目跳转地址</strong>
            <p class="hint">已绑定：${escapeHtml(targetName)}</p>
          </div>
        </div>
        <div class="settings-block-actions">
          <button class="button small" type="button" data-action="open-changelog-project">查看</button>
          <button class="button small" type="button" data-action="edit-changelog-project">更改</button>
        </div>
      </div>
      ${renderProjectUpdateLogSettings()}
      ${renderComponentUpdateSettings()}
    `;
  }

  const validation = validateOptionalFigmaUrl(settingsChangelogUrl);
  const showError = !validation.ok;
  return `
    <label class="field">
      <span class="label-row"><span class="label">Changelog 项目跳转地址</span></span>
      <input
        name="settingsChangelogUrl"
        type="url"
        value="${escapeAttribute(settingsChangelogUrl)}"
        placeholder="粘贴另一个 Changelog 项目的 Figma URL"
        aria-invalid="${showError}"
      />
      <div class="field-error" data-settings-error ${showError ? "" : "hidden"}>${
        showError ? escapeHtml(validation.ok ? "" : validation.error) : ""
      }</div>
      <p class="hint field-hint">“创建”完成复制后，将打开此地址并把它记录为当前 Frame 的 Changelog 关联。</p>
    </label>
    ${renderProjectUpdateLogSettings()}
    ${renderComponentUpdateSettings()}
  `;
}

function renderProjectUpdateLogSettings(): string {
  const binding = snapshot?.projectUpdateLogBinding;
  const status = snapshot?.projectUpdateLogAutoStatus ?? "idle";
  const componentBlocked =
    snapshot?.componentUpdate.status === "checking" ||
    snapshot?.componentUpdate.status === "updating" ||
    snapshot?.componentUpdate.status === "update-available";
  const busy = status !== "idle" || componentBlocked;
  const statusText = componentBlocked
    ? "请先处理组件版本"
    : status === "creating-page"
      ? "正在创建 Change Log Page"
      : status === "creating-log"
        ? "正在创建项目 Update Log"
        : "正在自动查找";
  return `
    <div class="settings-block">
      <div class="settings-block-head">
        <div>
          <strong>项目 Update Log</strong>
          <p class="hint">${
            binding
              ? `已绑定：${escapeHtml(binding.pageName)}`
              : "汇总当前文件内所有 Page 的变更记录"
          }</p>
        </div>
      </div>
      <div class="settings-block-actions">
        ${
          binding
            ? `
              <button class="button small" type="button" data-action="reveal-project-update-log">查看</button>
              <button class="button small" type="button" data-action="configure-project-update-log">更改</button>
              <button class="text-button" type="button" data-action="auto-bind-project-update-log" ${busy ? "disabled" : ""}>${busy ? statusText : "重新自动绑定"}</button>
            `
            : `
              <button class="button primary small" type="button" data-action="auto-bind-project-update-log" ${busy ? "disabled" : ""}>${busy ? statusText : "自动绑定"}</button>
              <button class="button small" type="button" data-action="configure-project-update-log" ${busy ? "disabled" : ""}>手动绑定</button>
            `
        }
      </div>
    </div>
  `;
}

function renderProjectUpdateLogSheet(): string {
  const validation = validatePageUpdateLogUrl(projectUpdateLogUrl);
  const showError =
    projectUpdateLogUrl.length > 0 && !validation.ok;
  return `
    <label class="field">
      <span class="label-row"><span class="label">项目 Update Log 链接</span></span>
      <input
        name="projectUpdateLogUrl"
        type="url"
        value="${escapeAttribute(projectUpdateLogUrl)}"
        placeholder="粘贴 Change Log Page 内组件实例的 selection link"
        aria-invalid="${showError}"
      />
      <div class="field-error" data-project-update-log-error ${showError ? "" : "hidden"}>${
        showError ? escapeHtml(validation.ok ? "" : validation.error) : ""
      }</div>
      <p class="hint field-hint">目标必须位于当前文件名为“change log”的 Page 中。</p>
    </label>
  `;
}

function renderComponentUpdateSettings(): string {
  const state = snapshot?.componentUpdate;
  if (!state) return "";
  const checking = state.status === "checking";
  const updating = state.status === "updating";
  const available = state.status === "update-available";
  const current = state.status === "current";
  const description = available
    ? `发现新版：${escapeHtml(state.changedLabels.join("、"))}`
    : current
      ? "当前缓存与最新发布版本一致"
      : checking
        ? "正在读取已发布组件并比较结构"
        : updating
          ? "正在切换到已确认的新组件"
          : "正常生成只使用本地缓存，不会访问组件库";

  return `
    <div class="component-update-card ${available ? "update-available" : ""}">
      <div class="component-update-copy">
        <strong>组件版本</strong>
        <p class="hint">${description}</p>
      </div>
      ${
        available
          ? `
            <button class="button primary small" type="button" data-action="apply-component-updates">
              更新组件
            </button>
          `
          : `
            <button
              class="button small"
              type="button"
              data-action="check-component-updates"
              ${checking || updating ? "disabled" : ""}
            >${checking ? "正在检查" : updating ? "正在更新" : current ? "重新检查" : "检查更新"}</button>
          `
      }
    </div>
  `;
}

function renderBottomSheet(): string {
  if (!activeSheet) return "";
  const isPageUpdateLog = activeSheet === "page-update-log";
  const isProjectUpdateLog =
    activeSheet === "project-update-log";
  const isAutoPageUpdateLog = activeSheet === "page-update-log-auto";
  const isSettings = activeSheet === "settings";
  const title = isSettings
    ? "插件设置"
    : isProjectUpdateLog
      ? snapshot?.projectUpdateLogBinding
        ? "更改项目 Update Log"
        : "手动绑定项目 Update Log"
      : isAutoPageUpdateLog
        ? "自动绑定 Page Update Log"
        : isPageUpdateLog
          ? snapshot?.pageUpdateLogBinding
            ? "更改更新日志目录"
            : "配置更新日志目录"
          : snapshot?.binding
            ? "更改 Change Log 容器"
            : "配置 Change Log 容器";
  const hint = isSettings
    ? "预先配置创建完成后需要打开的目标项目"
    : isProjectUpdateLog
      ? "粘贴项目 Change Log Page 内 Page Update Log 实例的链接"
      : isAutoPageUpdateLog
        ? "仅扫描当前 Page 的顶层组件实例"
        : isPageUpdateLog
          ? "粘贴当前 Page 内 Page Update Log 实例的 selection link"
          : "粘贴 Change Log 目标容器的 Figma selection link";
  const body = isSettings
    ? renderSettingsSheet()
    : isProjectUpdateLog
      ? renderProjectUpdateLogSheet()
      : isAutoPageUpdateLog
        ? renderPageUpdateLogAutoSheet()
        : isPageUpdateLog
          ? renderPageUpdateLogSheet()
          : renderChangelogSheet();
  const showSettingsSave =
    !snapshot?.settings.changelogProjectUrl ||
    editingSettingsChangelogUrl;
  const showSaveActions =
    !isAutoPageUpdateLog && (!isSettings || showSettingsSave);
  return `
    <div class="sheet-backdrop" data-action="close-sheet" aria-hidden="true"></div>
    <section class="bottom-sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
      <div class="sheet-handle" aria-hidden="true"></div>
      <div class="sheet-head">
        <div>
          <h2 id="sheet-title">${title}</h2>
          <p class="hint">${hint}</p>
        </div>
        <button class="icon-button" type="button" data-action="close-sheet" aria-label="关闭"><span class="visually-hidden">关闭</span></button>
      </div>
      <div class="sheet-body">
        ${body}
      </div>
      ${
        showSaveActions
          ? `
            <div class="sheet-actions">
              <button class="button" type="button" data-action="close-sheet">取消</button>
              <button class="button primary" type="button" data-action="save-sheet" ${savingSheet ? "disabled" : ""}>
                ${savingSheet ? "正在保存" : isSettings ? "保存设置" : "保存关联"}
              </button>
            </div>
          `
          : ""
      }
    </section>
  `;
}

function renderCandidate(candidate: BindingCandidate): string {
  return `
    <div class="candidate">
      <div class="candidate-head">
        <div>
          <div class="candidate-name">${escapeHtml(candidate.targetFileName)}</div>
          <div class="candidate-meta">
            ${escapeHtml(targetLocation(candidate.targetNodeId))} · ${formatUpdatedAt(candidate.updatedAt)}
          </div>
        </div>
        <button
          class="button small"
          type="button"
          data-action="use-candidate"
          data-archive-key="${escapeAttribute(candidate.archiveKey)}"
        >使用</button>
      </div>
    </div>
  `;
}

function renderReadyState(): string {
  const isInitialContainer =
    snapshot?.temp?.kind === "initial-container";
  return `
    <section class="ready-card">
      <h2>${isInitialContainer ? "初始 Change Log 已准备好" : "归档内容已准备好"}</h2>
      <p class="hint">${
        isInitialContainer
          ? "插件已生成并选中完整的 Changelog 容器。"
          : "插件已在画布中选中名为 changelog 的内容。"
      }</p>
      <div class="ready-copy">
        <strong>先手动复制</strong>
        <ol>
          <li>确认画布中的生成内容处于选中状态</li>
          <li>按 <span class="shortcut">⌘ C</span> 或 <span class="shortcut">Ctrl C</span></li>
          <li>回到插件，点击底部按钮${
            isInitialContainer
              ? "删除临时内容并打开目标项目"
              : "生成页面日志并打开目标"
          }</li>
        </ol>
      </div>
    </section>
    <div class="footer">
      <button
        class="button primary"
        type="button"
        data-action="open-target"
        ${snapshot?.openingTarget ? "disabled" : ""}
      >
        ${
          snapshot?.openingTarget
            ? isInitialContainer
              ? "正在打开 Changelog 项目"
              : "正在生成页面日志并跳转"
            : isInitialContainer
              ? "已复制，去粘贴"
              : "已复制，生成日志并打开 Change Log"
        }
      </button>
    </div>
  `;
}

function renderFooter(): string {
  if (!snapshot) return "";
  const errors = validateForm(form);
  const selectionValid = snapshot.selection.status === "valid";
  const targetReady = Boolean(snapshot.binding);
  const pageUpdateLogReady = Boolean(snapshot.pageUpdateLogBinding);
  const projectUpdateLogReady = Boolean(
    snapshot.projectUpdateLogBinding,
  );
  const componentBusy =
    snapshot.componentUpdate.status === "checking" ||
    snapshot.componentUpdate.status === "updating";
  const componentUpdatePending =
    snapshot.componentUpdate.status === "update-available";
  const disabled =
    snapshot.stage === "generating" ||
    componentBusy ||
    componentUpdatePending ||
    !selectionValid ||
    hasFormErrors(errors) ||
    !targetReady ||
    !pageUpdateLogReady ||
    !projectUpdateLogReady;
  const label =
    snapshot.stage === "generating"
      ? `<span class="loading-text">正在生成</span>`
      : componentBusy
        ? "组件版本处理中"
        : componentUpdatePending
          ? "请先确认组件更新"
          : snapshot.binding &&
              snapshot.pageUpdateLogBinding &&
              snapshot.projectUpdateLogBinding
            ? "生成归档内容"
            : "请先完成关联配置";

  return `
    <div class="footer">
      <button
        class="button primary"
        type="button"
        data-action="generate"
        ${disabled ? "disabled" : ""}
      >${label}</button>
    </div>
  `;
}

function renderMessages(): string {
  if (!snapshot) return "";
  const updateAvailable =
    snapshot.componentUpdate.status === "update-available";
  const projectUpdateLogMissing =
    !snapshot.projectUpdateLogBinding;
  return `
    ${snapshot.error ? `<div class="alert error" role="alert">${escapeHtml(snapshot.error)}</div>` : ""}
    ${snapshot.notice ? `<div class="alert notice">${escapeHtml(snapshot.notice)}</div>` : ""}
    ${
      updateAvailable
        ? `
          <div class="alert component-update-alert" role="status">
            <span>检测到组件新版本，确认更新后再继续生成。</span>
            <button class="text-button" type="button" data-action="open-settings">查看</button>
          </div>
        `
        : ""
    }
    ${
      projectUpdateLogMissing
        ? `
          <div class="alert component-update-alert" role="status">
            <span>项目 Update Log 尚未绑定。</span>
            <button class="text-button" type="button" data-action="open-settings">配置</button>
          </div>
        `
        : ""
    }
  `;
}

function field(options: {
  name: keyof ArchiveForm;
  label: string;
  value: string;
  placeholder: string;
  optional?: boolean;
  error?: string;
  textarea?: boolean;
  inputMode?: string;
  pattern?: string;
}): string {
  const showError = touched.has(options.name) && options.error;
  const control = options.textarea
    ? `<textarea name="${options.name}" placeholder="${escapeAttribute(options.placeholder)}" aria-invalid="${Boolean(showError)}">${escapeHtml(options.value)}</textarea>`
    : `<input
        name="${options.name}"
        type="text"
        value="${escapeAttribute(options.value)}"
        placeholder="${escapeAttribute(options.placeholder)}"
        aria-invalid="${Boolean(showError)}"
        ${options.inputMode ? `inputmode="${escapeAttribute(options.inputMode)}"` : ""}
        ${options.pattern ? `pattern="${escapeAttribute(options.pattern)}"` : ""}
      />`;

  return `
    <label class="field">
      <span class="label-row">
        <span class="label">${escapeHtml(options.label)}</span>
        ${options.optional ? `<span class="optional">可选</span>` : ""}
      </span>
      ${control}
      <div
        class="field-error"
        data-field-error="${options.name}"
        ${showError ? "" : "hidden"}
      >${showError ? escapeHtml(options.error ?? "") : ""}</div>
    </label>
  `;
}

function bindEvents(): void {
  document
    .querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
      "input[name], textarea[name]",
    )
    .forEach((input) => {
      input.addEventListener("input", handleInput);
      input.addEventListener("blur", handleBlur);
    });

  document.querySelectorAll<HTMLElement>("[data-action]").forEach((element) => {
    element.addEventListener("click", () => handleAction(element));
  });
}

function handleInput(event: Event): void {
  const input = event.currentTarget as HTMLInputElement | HTMLTextAreaElement;
  if (input.name === "targetUrl") {
    targetUrl = input.value;
    updateTargetValidation();
    updateGenerateButton();
    return;
  }
  if (input.name === "pageUpdateLogUrl") {
    pageUpdateLogUrl = input.value;
    if (snapshot) {
      pageUpdateLogUrls.set(snapshot.currentPageId, pageUpdateLogUrl);
    }
    updatePageUpdateLogValidation();
    updateGenerateButton();
    return;
  }
  if (input.name === "settingsChangelogUrl") {
    settingsChangelogUrl = input.value;
    updateSettingsValidation();
    return;
  }
  if (input.name === "projectUpdateLogUrl") {
    projectUpdateLogUrl = input.value;
    updateProjectUpdateLogValidation();
    return;
  }

  if (isFormKey(input.name)) {
    const value = input.value;
    form = { ...form, [input.name]: value };
    scheduleSave();
    updateVisibleFormErrors();
    updateGenerateButton();
  }
}

function handleBlur(event: Event): void {
  const input = event.currentTarget as HTMLInputElement | HTMLTextAreaElement;
  if (isFormKey(input.name)) {
    touched.add(input.name);
    updateVisibleFormErrors();
  }
}

function handleAction(element: HTMLElement): void {
  const action = element.dataset.action;
  switch (action) {
    case "generate":
      touched = new Set(["bodyText", "linkTitle", "linkUrl"]);
      post({
        type: "GENERATE",
        form,
      });
      return;
    case "use-candidate":
      if (element.dataset.archiveKey) {
        savingSheet = true;
        post({
          type: "USE_CANDIDATE",
          archiveKey: element.dataset.archiveKey,
        });
        render();
      }
      return;
    case "configure-changelog":
      activeSheet = "changelog";
      targetUrl = snapshot?.binding?.targetUrl ?? "";
      render();
      return;
    case "create-changelog":
      if (!snapshot?.settings.changelogProjectUrl) {
        activeSheet = "settings";
        settingsChangelogUrl = "";
        render();
        return;
      }
      post({ type: "CREATE_CHANGELOG_CONTAINER" });
      return;
    case "open-bound":
      post({ type: "OPEN_BOUND_TARGET" });
      return;
    case "reveal-page-update-log":
      post({ type: "REVEAL_PAGE_UPDATE_LOG" });
      return;
    case "configure-page-update-log":
      activeSheet = "page-update-log";
      pageUpdateLogUrl =
        snapshot?.pageUpdateLogBinding?.targetUrl ??
        (snapshot
          ? pageUpdateLogUrls.get(snapshot.currentPageId) ?? ""
          : "");
      if (snapshot) {
        pageUpdateLogUrls.set(snapshot.currentPageId, pageUpdateLogUrl);
      }
      render();
      return;
    case "auto-bind-page-update-log":
      activeSheet = "page-update-log-auto";
      post({ type: "AUTO_BIND_PAGE_UPDATE_LOG" });
      render();
      return;
    case "create-page-update-log":
      post({ type: "CREATE_PAGE_UPDATE_LOG" });
      return;
    case "manual-page-update-log":
      activeSheet = "page-update-log";
      pageUpdateLogUrl =
        snapshot?.pageUpdateLogBinding?.targetUrl ??
        (snapshot
          ? pageUpdateLogUrls.get(snapshot.currentPageId) ?? ""
          : "");
      render();
      return;
    case "open-settings":
      activeSheet = "settings";
      editingSettingsChangelogUrl = false;
      settingsChangelogUrl =
        snapshot?.settings.changelogProjectUrl ?? "";
      render();
      return;
    case "open-changelog-project":
      post({ type: "OPEN_CHANGELOG_PROJECT" });
      return;
    case "edit-changelog-project":
      editingSettingsChangelogUrl = true;
      settingsChangelogUrl =
        snapshot?.settings.changelogProjectUrl ?? "";
      render();
      return;
    case "configure-project-update-log":
      activeSheet = "project-update-log";
      projectUpdateLogUrl =
        snapshot?.projectUpdateLogBinding?.targetUrl ?? "";
      render();
      return;
    case "auto-bind-project-update-log":
      post({ type: "AUTO_BIND_PROJECT_UPDATE_LOG" });
      return;
    case "reveal-project-update-log":
      post({ type: "REVEAL_PROJECT_UPDATE_LOG" });
      return;
    case "check-component-updates":
      post({ type: "CHECK_COMPONENT_UPDATES" });
      return;
    case "apply-component-updates":
      post({ type: "APPLY_COMPONENT_UPDATES" });
      return;
    case "close-sheet":
      activeSheet = undefined;
      savingSheet = false;
      editingSettingsChangelogUrl = false;
      render();
      return;
    case "save-sheet":
      if (activeSheet === "changelog") {
        const parsed = parseFigmaTargetUrlDetailed(targetUrl);
        if (!parsed.ok) {
          updateTargetValidation();
          return;
        }
        savingSheet = true;
        post({ type: "BIND_TARGET", targetUrl });
        render();
      } else if (activeSheet === "page-update-log") {
        const validation = validatePageUpdateLogUrl(pageUpdateLogUrl);
        if (!validation.ok) {
          updatePageUpdateLogValidation();
          return;
        }
        savingSheet = true;
        post({
          type: "BIND_PAGE_UPDATE_LOG",
          targetUrl: pageUpdateLogUrl,
        });
        render();
      } else if (activeSheet === "settings") {
        const validation = validateOptionalFigmaUrl(
          settingsChangelogUrl,
        );
        if (!validation.ok) {
          updateSettingsValidation();
          return;
        }
        savingSheet = true;
        post({
          type: "SAVE_SETTINGS",
          settings: {
            changelogProjectUrl: settingsChangelogUrl,
          },
        });
        render();
      } else if (activeSheet === "project-update-log") {
        const validation = validatePageUpdateLogUrl(
          projectUpdateLogUrl,
        );
        if (!validation.ok) {
          updateProjectUpdateLogValidation();
          return;
        }
        savingSheet = true;
        post({
          type: "BIND_PROJECT_UPDATE_LOG",
          targetUrl: projectUpdateLogUrl,
        });
        render();
      }
      return;
    case "clear-form":
      if (
        window.confirm(
          "确认清除更新内容和资源链接吗？此操作不会删除已生成的画布内容。",
        )
      ) {
        if (saveTimer !== undefined) {
          window.clearTimeout(saveTimer);
          saveTimer = undefined;
        }
        form = {
          bodyText: "",
          linkTitle: "",
          linkUrl: "",
        };
        touched = new Set();
        post({ type: "CLEAR_FORM" });
        render();
      }
      return;
    case "open-target":
      post({ type: "OPEN_TARGET" });
      return;
  }
}

function updateProjectUpdateLogValidation(): void {
  const errorElement = document.querySelector<HTMLElement>(
    "[data-project-update-log-error]",
  );
  const input = document.querySelector<HTMLInputElement>(
    '[name="projectUpdateLogUrl"]',
  );
  if (!errorElement || !input) return;
  const validation = validatePageUpdateLogUrl(projectUpdateLogUrl);
  const message = validation.ok ? "" : validation.error;
  input.setAttribute("aria-invalid", String(Boolean(message)));
  errorElement.textContent = message;
  errorElement.hidden = !message;
}

function scheduleSave(): void {
  if (saveTimer !== undefined) window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    post({ type: "SAVE_FORM", form });
  }, 300);
}

function post(message: UiToPluginMessage): void {
  parent.postMessage({ pluginMessage: message }, "*");
}

function targetLocation(nodeId?: string): string {
  return nodeId ? `定位节点 ${nodeId}` : "文件首页";
}

function formatUpdatedAt(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "更新时间未知";
  return `${date.getFullYear()}/${String(date.getMonth() + 1).padStart(2, "0")}/${String(date.getDate()).padStart(2, "0")}`;
}

async function copyPlainText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    document.execCommand("copy");
    textarea.remove();
  }
}

function isFormKey(value: string): value is keyof ArchiveForm {
  return ["bodyText", "linkTitle", "linkUrl"].includes(value);
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function escapeAttribute(value: string): string {
  return escapeHtml(value);
}

function updateGenerateButton(): void {
  const button = document.querySelector<HTMLButtonElement>(
    '[data-action="generate"]',
  );
  if (!button || !snapshot) return;

  const targetReady = Boolean(snapshot.binding);
  const pageUpdateLogReady = Boolean(snapshot.pageUpdateLogBinding);
  button.disabled =
    snapshot.stage === "generating" ||
    snapshot.selection.status !== "valid" ||
    hasFormErrors(validateForm(form)) ||
    !targetReady ||
    !pageUpdateLogReady;
}

function updateVisibleFormErrors(): void {
  const errors = validateForm(form);
  const keys: Array<keyof ArchiveForm> = [
    "bodyText",
    "linkTitle",
    "linkUrl",
  ];

  keys.forEach((key) => {
    const element = document.querySelector<HTMLElement>(
      `[data-field-error="${key}"]`,
    );
    if (!element) return;

    const message = touched.has(key) ? errors[key] : undefined;
    element.textContent = message ?? "";
    element.hidden = !message;
  });
}

function updateTargetValidation(): void {
  const errorElement =
    document.querySelector<HTMLElement>("[data-target-error]");
  const input = document.querySelector<HTMLInputElement>('[name="targetUrl"]');
  if (!errorElement || !input) return;

  const validation = parseFigmaTargetUrlDetailed(targetUrl);
  const message =
    targetUrl.length > 0 && !validation.ok ? validation.error : "";
  input.setAttribute("aria-invalid", String(Boolean(message)));
  errorElement.textContent = message;
  errorElement.hidden = !message;
}

function updatePageUpdateLogValidation(): void {
  const errorElement = document.querySelector<HTMLElement>(
    "[data-page-update-log-error]",
  );
  const input = document.querySelector<HTMLInputElement>(
    '[name="pageUpdateLogUrl"]',
  );
  if (!errorElement || !input) return;

  const validation = validatePageUpdateLogUrl(pageUpdateLogUrl);
  const message =
    pageUpdateLogUrl.length > 0 && !validation.ok
      ? validation.error
      : "";
  input.setAttribute("aria-invalid", String(Boolean(message)));
  errorElement.textContent = message;
  errorElement.hidden = !message;
}

function updateSettingsValidation(): void {
  const errorElement =
    document.querySelector<HTMLElement>("[data-settings-error]");
  const input = document.querySelector<HTMLInputElement>(
    '[name="settingsChangelogUrl"]',
  );
  if (!errorElement || !input) return;
  const validation = validateOptionalFigmaUrl(settingsChangelogUrl);
  const message = validation.ok ? "" : validation.error;
  input.setAttribute("aria-invalid", String(Boolean(message)));
  errorElement.textContent = message;
  errorElement.hidden = !message;
}

function validatePageUpdateLogUrl(
  value: string,
):
  | { ok: true }
  | { ok: false; error: string } {
  const result = parseFigmaTargetUrlDetailed(value);
  if (!result.ok) return result;
  if (!result.target.nodeId) {
    return {
      ok: false,
      error:
        "请复制 Page Update Log 组件实例的 selection link，链接中需要包含 node-id",
    };
  }
  return { ok: true };
}

function validateOptionalFigmaUrl(
  value: string,
):
  | { ok: true }
  | { ok: false; error: string } {
  if (!value.trim()) return { ok: true };
  const result = parseFigmaTargetUrlDetailed(value);
  return result.ok ? { ok: true } : result;
}

function requireAppRoot(): HTMLDivElement {
  const element = document.querySelector<HTMLDivElement>("#app");
  if (!element) throw new Error("Missing app root");
  return element;
}
