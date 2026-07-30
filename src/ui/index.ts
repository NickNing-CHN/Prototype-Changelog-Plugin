import type {
  AppSnapshot,
  ArchiveForm,
  BindingCandidate,
  FormErrors,
  InitialChangelogForm,
  PluginToUiMessage,
  UiToPluginMessage,
} from "../shared/types";
import { WECOM_ROBOT_LIMIT } from "../shared/constants";
import {
  hasFormErrors,
  parseFigmaTargetUrlDetailed,
  validateForm,
  validateWecomWebhookUrl,
} from "../shared/utils";
import {
  hasDuplicateWecomWebhook,
  maskWecomWebhookUrl,
} from "../shared/wecom-robots";

const app = requireAppRoot();

let snapshot: AppSnapshot | undefined;
let form: ArchiveForm = {
  bodyText: "",
  linkTitle: "",
  linkUrl: "",
  logNameMode: "frame",
  customLogName: "",
  archiveMode: "layer",
};
let targetUrl = "";
let pageUpdateLogUrl = "";
let projectUpdateLogUrl = "";
let settingsChangelogUrl = "";
let wecomRobotName = "";
let wecomRobotWebhookUrl = "";
let editingWecomRobotId: string | undefined;
let selectedWecomRobotIds = new Set<string>();
let resourceLinkTitle = "";
let resourceLinkUrl = "";
let initialChangelogNameMode: "frame" | "custom" = "frame";
let initialChangelogCustomName = "";
let initialChangelogNameTouched = false;
let initialChangelogBodyText = "初始版本";
let initialChangelogBodyTextTouched = false;
let initialChangelogInsertUpdateLogs = false;
let activeView: "main" | "wecom" = "main";
const pageUpdateLogUrls = new Map<string, string>();
let activeSheet:
  | "changelog"
  | "changelog-project"
  | "page-update-log"
  | "page-update-log-auto"
  | "project-update-log"
  | "resource-link"
  | "initial-changelog"
  | "wecom-robots"
  | "settings"
  | undefined;
let savingSheet = false;
let sheetReturnTarget: "settings" | undefined;
let wecomRequestPending = false;
let autoOpenedTargetBindingFor: string | undefined;
let touched = new Set<keyof FormErrors>();
let resourceLinkTouched = new Set<"linkTitle" | "linkUrl">();
let saveTimer: number | undefined;
let pendingLogNameSave = false;

window.onmessage = (event: MessageEvent<{ pluginMessage?: PluginToUiMessage }>) => {
  const message = event.data.pluginMessage;
  if (!message) return;

  if (message.type === "SNAPSHOT") {
    const wasSending =
      wecomRequestPending || Boolean(snapshot?.wecomSending);
    const sourceChanged =
      snapshot?.selection.nodeId !== message.snapshot.selection.nodeId;
    const pageChanged =
      snapshot?.currentPageId !== message.snapshot.currentPageId;
    if (sourceChanged && saveTimer !== undefined) {
      saveFormImmediately();
    }
    snapshot = message.snapshot;
    form = message.snapshot.form;
    selectedWecomRobotIds = new Set(
      [...selectedWecomRobotIds].filter((id) =>
        message.snapshot.wecomRobots.some(
          (robot) => robot.id === id,
        ),
      ),
    );
    if (wasSending && !message.snapshot.wecomSending) {
      selectedWecomRobotIds = new Set();
    }
    wecomRequestPending = message.snapshot.wecomSending;
    const pendingTargetKey =
      message.snapshot.targetBindingRequired &&
      message.snapshot.selection.ownerFrameId
        ? message.snapshot.selection.ownerFrameId
        : undefined;
    if (
      pendingTargetKey &&
      autoOpenedTargetBindingFor !== pendingTargetKey &&
      !activeSheet
    ) {
      activeSheet = "changelog";
      targetUrl = "";
      autoOpenedTargetBindingFor = pendingTargetKey;
    }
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
        (activeSheet === "changelog-project" &&
          Boolean(message.snapshot.settings.changelogProjectUrl));
      if (saved && !message.snapshot.error) {
        activeSheet = sheetReturnTarget;
        sheetReturnTarget = undefined;
      }
      if (
        activeSheet === "wecom-robots" &&
        !message.snapshot.error
      ) {
        editingWecomRobotId = undefined;
        wecomRobotName = "";
        wecomRobotWebhookUrl = "";
      }
      savingSheet = false;
    }
    if (
      activeSheet === "page-update-log-auto" &&
      message.snapshot.pageUpdateLogBinding &&
      !message.snapshot.error
    ) {
      activeSheet = sheetReturnTarget;
      sheetReturnTarget = undefined;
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

  if (message.type === "CONFIG_EXPORT") {
    downloadConfigFile(message.filename, message.content);
    return;
  }

  if (message.type === "SEND_WECOM_RICH_MESSAGE") {
    void sendWecomRichMessage(
      message.targets,
      message.content,
    );
  }
};

render();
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
      ${renderTopbar()}
      <div class="content">
        ${activeView === "wecom" ? renderWecomMessages() : renderMessages()}
        ${
          activeView === "wecom"
            ? renderWecomPage()
            : `
              ${renderConfigurationWarnings()}
              ${snapshot.stage === "ready-to-copy" ? renderReadyState() : renderEditor()}
            `
        }
      </div>
      ${
        activeView === "wecom"
          ? renderWecomFooter()
          : snapshot.stage === "ready-to-copy"
            ? ""
            : renderFooter()
      }
      ${renderBottomSheet()}
    </div>
  `;
  bindEvents();
}

function renderTopbar(): string {
  if (activeView === "wecom") {
    return `
      <header class="topbar topbar-subpage">
        <button class="text-button topbar-back" type="button" data-action="close-wecom">返回</button>
        <h1>发送企微消息</h1>
        <span class="topbar-spacer" aria-hidden="true"></span>
      </header>
    `;
  }
  return `
    <header class="topbar">
      <h1>Prototype Changelog</h1>
      <div class="topbar-actions">
        ${renderActionIconButton({
          action: "open-wecom",
          icon: "wechat",
          label: "发送企微消息",
          tooltip: "发送企微消息",
          className: "topbar-action wechat-action",
        })}
        ${renderActionIconButton({
          action: "open-settings",
          icon: "settings",
          label: "插件设置",
          tooltip: "插件设置",
          className: "topbar-action",
        })}
      </div>
    </header>
  `;
}

function renderActionIconButton(options: {
  action: string;
  icon: "external-link" | "edit" | "wechat" | "settings";
  label: string;
  tooltip?: string;
  className?: string;
  disabled?: boolean;
}): string {
  const paths = {
    "external-link":
      "M10 6V8H5V19H16V14H18V20C18 20.5523 17.5523 21 17 21H4C3.44772 21 3 20.5523 3 20V7C3 6.44772 3.44772 6 4 6H10ZM21 3V11H19L18.9999 6.413L11.2071 14.2071L9.79289 12.7929L17.5849 5H13V3H21Z",
    edit: "M6.41421 15.89L16.5563 5.74785L15.1421 4.33363L5 14.4758V15.89H6.41421ZM7.24264 17.89H3V13.6473L14.435 2.21231C14.8256 1.82179 15.4587 1.82179 15.8492 2.21231L18.6777 5.04074C19.0682 5.43126 19.0682 6.06443 18.6777 6.45495L7.24264 17.89ZM3 19.89H21V21.89H3V19.89Z",
    wechat:
      "M10.0014 14.6757C10.0011 14.6551 10.001 14.6345 10.001 14.6138C10.001 12.1055 12.0175 9.99564 14.7539 9.38092C14.3904 7.07873 11.9602 5.19995 8.90098 5.19995C5.58037 5.19995 3.00098 7.41344 3.00098 9.9793C3.00098 10.9487 3.36131 11.88 4.04082 12.6781C4.0728 12.7157 4.12443 12.7717 4.19342 12.8427C4.78537 13.4517 5.13709 14.2457 5.19546 15.0805C5.90857 14.6683 6.74285 14.5123 7.55832 14.6392C7.72416 14.665 7.85986 14.6847 7.96345 14.6982C8.27111 14.7383 8.58419 14.7586 8.90098 14.7586C9.27825 14.7586 9.64595 14.7301 10.0014 14.6757ZM10.4581 16.627C9.95467 16.7133 9.43399 16.7586 8.90098 16.7586C8.49441 16.7586 8.09502 16.7323 7.70499 16.6815C7.58312 16.6656 7.4317 16.6436 7.25073 16.6154C6.87693 16.5572 6.49436 16.6321 6.1713 16.8268L4.26653 17.9745C4.12052 18.0646 3.94891 18.1057 3.77733 18.0916C3.33814 18.0554 3.01178 17.6744 3.04837 17.2405L3.19859 15.4596C3.23664 15.0086 3.07664 14.5632 2.75931 14.2367C2.66182 14.1364 2.5814 14.0491 2.51802 13.9747C1.56406 12.8542 1.00098 11.4732 1.00098 9.9793C1.00098 6.23517 4.53793 3.19995 8.90098 3.19995C12.9601 3.19995 16.3041 5.82699 16.7504 9.20788C20.1225 9.36136 22.801 11.723 22.801 14.6138C22.801 15.8068 22.3448 16.9097 21.572 17.8044C21.5206 17.8639 21.4555 17.9336 21.3765 18.0137C21.1194 18.2744 20.9898 18.6301 21.0206 18.9903L21.1423 20.4125C21.172 20.759 20.9076 21.0632 20.5518 21.0921C20.4128 21.1034 20.2738 21.0706 20.1555 20.9986L18.6124 20.0821C18.3506 19.9266 18.0407 19.8668 17.7379 19.9133C17.5913 19.9358 17.4686 19.9533 17.3699 19.966C17.0539 20.0066 16.7303 20.0277 16.401 20.0277C13.7074 20.0277 11.4025 18.6201 10.4581 16.627ZM17.4346 17.9364C18.0019 17.8494 18.5793 17.911 19.1105 18.1111C19.2492 17.5503 19.5373 17.0304 19.9524 16.6094C20.0027 16.5585 20.0388 16.5198 20.0584 16.4971C20.5467 15.9318 20.801 15.2839 20.801 14.6138C20.801 12.8095 18.8983 11.2 16.401 11.2C13.9037 11.2 12.001 12.8095 12.001 14.6138C12.001 16.4181 13.9037 18.0277 16.401 18.0277C16.6424 18.0277 16.8809 18.0124 17.115 17.9823C17.1957 17.972 17.3029 17.9566 17.4346 17.9364Z",
    settings:
      "M12 1L21.5 6.5V17.5L12 23L2.5 17.5V6.5L12 1ZM12 3.311L4.5 7.65311V16.3469L12 20.689L19.5 16.3469V7.65311L12 3.311ZM12 16C9.79086 16 8 14.2091 8 12C8 9.79086 9.79086 8 12 8C14.2091 8 16 9.79086 16 12C16 14.2091 14.2091 16 12 16ZM12 14C13.1046 14 14 13.1046 14 12C14 10.8954 13.1046 10 12 10C10.8954 10 10 10.8954 10 12C10 13.1046 10.8954 14 12 14Z",
  };
  const tooltip =
    options.tooltip ??
    (options.icon === "external-link"
      ? "前往查看"
      : options.icon === "edit"
        ? "更改"
        : options.label);
  return `
    <button
      class="action-icon-button ${options.className ?? ""}"
      type="button"
      data-action="${escapeAttribute(options.action)}"
      aria-label="${escapeAttribute(options.label)}"
      data-tooltip="${escapeAttribute(tooltip)}"
      ${options.disabled ? "disabled" : ""}
    >
      <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true">
        <path d="${paths[options.icon]}"></path>
      </svg>
    </button>
  `;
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
      <div class="selection-current ${valid ? "valid" : ""}">
        <div class="selection-name">${escapeHtml(selection.name ?? "未选择原型")}</div>
        <span class="selection-status">${valid ? "已选择" : "未选择"}</span>
      </div>
      ${renderChangelogStatus()}
    </div>
  `;
}

function renderForm(): string {
  const errors = validateForm(form);
  const resourceConfigured = Boolean(
    form.linkTitle.trim() && form.linkUrl.trim(),
  );
  return `
    ${renderLogNameField(errors.customLogName)}
    ${renderBodyTextField(errors.bodyText)}
    <div class="resource-link-entry">
      <button
        class="button resource-link-trigger"
        type="button"
        data-action="open-resource-link"
      >添加资源链接</button>
      ${
        resourceConfigured
          ? `<span class="resource-link-status">已添加：${escapeHtml(form.linkTitle.trim())}</span>`
          : `<span class="resource-link-status">可选</span>`
      }
    </div>
    ${renderArchiveModeField()}
  `;
}

function renderLogNameField(error?: string): string {
  const showError = touched.has("customLogName") && error;
  return `
    <fieldset class="log-name-field">
      <legend class="label">日志名称</legend>
      <div class="log-name-options">
        <label class="log-name-option">
          <input
            type="radio"
            name="logNameMode"
            value="frame"
            ${form.logNameMode === "frame" ? "checked" : ""}
          />
          <span>使用画板名称</span>
        </label>
        <label class="log-name-option">
          <input
            type="radio"
            name="logNameMode"
            value="custom"
            ${form.logNameMode === "custom" ? "checked" : ""}
          />
          <span>手动输入名称</span>
        </label>
      </div>
      ${
        form.logNameMode === "custom"
          ? `
            <div class="log-name-custom-field">
              <input
                id="custom-log-name"
                name="customLogName"
                type="text"
                value="${escapeAttribute(form.customLogName)}"
                placeholder="请输入这一条日志使用的名称"
                aria-invalid="${Boolean(showError)}"
              />
              <div
                class="field-error"
                data-field-error="customLogName"
                ${showError ? "" : "hidden"}
              >${showError ? escapeHtml(error ?? "") : ""}</div>
            </div>
          `
          : ""
      }
    </fieldset>
  `;
}

function renderArchiveModeField(): string {
  return `
    <fieldset class="archive-mode-field">
      <legend class="label">归档形式</legend>
      <div class="archive-mode-options">
        <label
          class="archive-mode-option"
          data-tooltip="保留可编辑的图层结构"
        >
          <input
            type="radio"
            name="archiveMode"
            value="layer"
            aria-describedby="archive-mode-layer-help"
            ${form.archiveMode === "layer" ? "checked" : ""}
          />
          <span>图层</span>
          <span id="archive-mode-layer-help" class="visually-hidden">保留可编辑的图层结构</span>
        </label>
        <label
          class="archive-mode-option"
          data-tooltip="将选中图层生成 PNG"
        >
          <input
            type="radio"
            name="archiveMode"
            value="image"
            aria-describedby="archive-mode-image-help"
            ${form.archiveMode === "image" ? "checked" : ""}
          />
          <span>图片</span>
          <span id="archive-mode-image-help" class="visually-hidden">将选中图层生成 PNG</span>
        </label>
      </div>
    </fieldset>
  `;
}

function renderBodyTextField(error?: string): string {
  const showError = touched.has("bodyText") && error;
  return `
    <div class="field">
      <div class="label-row">
        <label class="label" for="body-text">更新内容</label>
      </div>
      <div class="textarea-shell ${showError ? "invalid" : ""}">
        <textarea
          id="body-text"
          name="bodyText"
          placeholder="请输入更新内容，清晰描述本次变更点。"
          aria-invalid="${Boolean(showError)}"
        >${escapeHtml(form.bodyText)}</textarea>
        <div class="textarea-action-row">
          <button
            class="text-button textarea-clear-action"
            type="button"
            data-action="clear-body-text"
            ${form.bodyText ? "" : "disabled"}
          >一键清除</button>
        </div>
      </div>
      <div
        class="field-error"
        data-field-error="bodyText"
        ${showError ? "" : "hidden"}
      >${showError ? escapeHtml(error ?? "") : ""}</div>
    </div>
  `;
}

function renderConfigurationWarnings(): string {
  if (!snapshot) return "";
  if (snapshot.initializing) {
    return `
      <div class="alert notice startup-check" role="status">
        <span class="loading-text">正在检查插件配置</span>
      </div>
    `;
  }
  const missing = [
    !snapshot.projectUpdateLogBinding
      ? {
          title: "文件更新日志地址",
          message: "尚未配置当前项目的汇总日志目录",
        }
      : undefined,
    !snapshot.settings.changelogProjectUrl
      ? {
          title: "原型更新日志汇总外部文件",
          message: "尚未配置外部原型变更日志文件",
        }
      : undefined,
    !snapshot.pageUpdateLogBinding
      ? {
          title: "功能模块更新日志",
          message: `当前 Page“${snapshot.currentPageName}”尚未配置，归档流程尚未完整`,
        }
      : undefined,
    snapshot.componentUpdate.status === "update-available"
      ? {
          title: "功能模块组件更新",
          message: `发现新版组件：${snapshot.componentUpdate.changedLabels.join("、")}，请先在设置中完成更新`,
        }
      : undefined,
  ].filter(
    (
      item,
    ): item is {
      title: string;
      message: string;
    } => Boolean(item),
  );
  if (missing.length === 0) return "";

  return `
    <section class="configuration-reminder" aria-labelledby="configuration-reminder-title">
      <div class="configuration-reminder-head">
        <div>
          <h2 id="configuration-reminder-title">完成插件配置</h2>
          <p>生成归档前，请先完成以下配置与组件更新。</p>
        </div>
        <span class="configuration-reminder-count">${missing.length} 项待配置</span>
      </div>
      <div class="configuration-reminder-list">
        ${missing
          .map(
            (item) => `
              <div class="configuration-reminder-item">
                <div class="configuration-reminder-copy">
                  <strong>${escapeHtml(item.title)}</strong>
                  <span>${escapeHtml(item.message)}</span>
                </div>
                <button class="text-button configuration-reminder-action" type="button" data-action="open-settings">配置</button>
              </div>
            `,
          )
          .join("")}
      </div>
    </section>
  `;
}

function renderChangelogStatus(): string {
  if (!snapshot) return "";
  const validSelection = snapshot.selection.status === "valid";
  const binding = snapshot.binding;
  const title = binding
    ? "已绑定原型变更日志"
    : validSelection
      ? "当前原型未配置变更日志"
      : "选择原型后配置变更日志";
  return `
    <div class="connection-row selection-connection ${binding ? "bound" : ""}">
      <div class="connection-copy">
        <span>${title}</span>
      </div>
      <div class="connection-actions">
        ${
          binding
            ? `
              ${renderActionIconButton({
                action: "open-bound",
                icon: "external-link",
                label: "查看原型变更日志",
                disabled: !validSelection,
              })}
              ${renderActionIconButton({
                action: "configure-changelog",
                icon: "edit",
                label: "更改原型变更日志",
                disabled: !validSelection,
              })}
            `
            : `
              <button class="text-button" type="button" data-action="configure-changelog" ${validSelection ? "" : "disabled"}>配置已有目录</button>
              <button class="button small" type="button" data-action="create-changelog" ${validSelection ? "" : "disabled"}>创建初始版本</button>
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
      <span class="label-row"><span class="label">功能模块更新日志地址</span></span>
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
  const candidates = snapshot.targetBindingRequired
    ? []
    : snapshot.candidates;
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
    <div class="field">
      <span class="label-row">
        <label class="label" for="changelog-target-url">目标链接</label>
        <button
          class="text-button field-label-action"
          type="button"
          data-action="clear-changelog-binding"
          ${snapshot.binding || targetUrl ? "" : "disabled"}
        >清除</button>
      </span>
      <input
        id="changelog-target-url"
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
    </div>
  `;
}

function renderResourceLinkSheet(): string {
  const errors = validateForm({
    ...form,
    linkTitle: resourceLinkTitle,
    linkUrl: resourceLinkUrl,
  });
  const showTitleError =
    resourceLinkTouched.has("linkTitle") && errors.linkTitle;
  const showUrlError =
    resourceLinkTouched.has("linkUrl") && errors.linkUrl;
  return `
    <label class="field">
      <span class="label-row"><span class="label">标题文字</span></span>
      <input
        name="resourceLinkTitle"
        type="text"
        value="${escapeAttribute(resourceLinkTitle)}"
        placeholder="例如 PRD 文档"
        aria-invalid="${Boolean(showTitleError)}"
      />
      <div
        class="field-error"
        data-resource-link-title-error
        ${showTitleError ? "" : "hidden"}
      >${showTitleError ? escapeHtml(errors.linkTitle ?? "") : ""}</div>
    </label>
    <label class="field">
      <span class="label-row"><span class="label">资源 link</span></span>
      <input
        name="resourceLinkUrl"
        type="url"
        value="${escapeAttribute(resourceLinkUrl)}"
        placeholder="https://"
        aria-invalid="${Boolean(showUrlError)}"
      />
      <div
        class="field-error"
        data-resource-link-url-error
        ${showUrlError ? "" : "hidden"}
      >${showUrlError ? escapeHtml(errors.linkUrl ?? "") : ""}</div>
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
  return `
    <input
      class="visually-hidden"
      name="configImportFile"
      type="file"
      accept=".json,application/json"
    />
    <p class="settings-backup-note">
      导出文件包含企微 Webhook 等敏感配置，请妥善保管。
    </p>
    <div class="settings-list" aria-label="插件设置">
      ${renderProjectUpdateLogSettings(true)}
      ${renderPageUpdateLogSettings()}
      ${renderChangelogProjectSettings()}
      ${renderComponentUpdateSettings()}
    </div>
  `;
}

function renderWecomPage(): string {
  if (!snapshot) return "";
  const robots = snapshot.wecomRobots;
  const selection = snapshot.wecomSelection;
  const selectionClass =
    selection.status === "valid"
      ? "valid"
      : selection.status === "invalid"
        ? "invalid"
        : selection.status === "checking"
          ? "checking"
          : "empty";
  const selectionNames =
    selection.status === "valid"
      ? `
        <div class="wecom-selection-list">
          ${selection.names
            .map(
              (name) =>
                `<span>${escapeHtml(name)}</span>`,
            )
            .join("")}
        </div>
      `
      : "";
  const userState = snapshot.figmaCurrentUser;
  const senderDescription =
    userState?.status === "available"
      ? escapeHtml(userState.name ?? "")
      : userState?.status === "permission-missing"
        ? "账号权限未生效"
        : userState?.status === "anonymous"
          ? "当前未登录 Figma"
          : "暂时无法读取账号";

  return `
    <div class="wecom-page">
      <section class="wecom-block" aria-labelledby="wecom-connection-title">
        <div class="wecom-block-head">
          <div>
            <h2 id="wecom-connection-title">接收群聊</h2>
            <p>每次发送前请选择一个或多个群机器人。</p>
          </div>
          <button
            class="button small"
            type="button"
            data-action="manage-wecom-robots"
          >管理</button>
        </div>
        ${
          robots.length > 0
            ? `
              <div class="wecom-robot-options">
                ${robots
                  .map(
                    (robot) => `
                      <label class="wecom-robot-option">
                        <input
                          type="checkbox"
                          name="wecomRobotSelection"
                          value="${escapeAttribute(robot.id)}"
                          ${selectedWecomRobotIds.has(robot.id) ? "checked" : ""}
                        />
                        <span>${escapeHtml(robot.name)}</span>
                      </label>
                    `,
                  )
                  .join("")}
              </div>
            `
            : `
              <div class="wecom-empty-robots">
                <strong>尚未配置群机器人</strong>
                <span>请先添加企业微信群机器人 Webhook。</span>
              </div>
            `
        }
      </section>

      <section class="wecom-block" aria-labelledby="wecom-selection-title">
        <div class="wecom-block-head">
          <div>
            <h2 id="wecom-selection-title">发布内容</h2>
            <p>支持选择一条或多条 Page Update Log Detail。</p>
          </div>
        </div>
        <div class="wecom-selection-state ${selectionClass}">
          <strong>${escapeHtml(selection.message)}</strong>
          ${
            selection.status === "checking"
              ? "<span>正在读取所选图层，无需重新选择。</span>"
              : selection.status === "none"
              ? "<span>请返回画布完成选择，插件会自动同步当前状态。</span>"
              : selection.status === "invalid"
                ? "<span>可以选择更新记录本身，也可以选择记录内部的任意图层。</span>"
                : `<span>将按画布中的顺序生成通知内容。</span>`
          }
          ${selectionNames}
        </div>
      </section>

      <section class="wecom-meta ${snapshot.projectUpdateLogBinding ? "" : "attention"}" aria-label="完整变更记录跳转地址">
        <span>完整变更记录跳转地址</span>
        ${
          snapshot.projectUpdateLogBinding
            ? `<button class="button small" type="button" data-action="open-project-update-log">查看</button>`
            : "<strong>请先绑定文件更新日志地址</strong>"
        }
      </section>

      <section class="wecom-meta" aria-label="发送信息">
        <span>发送人</span>
        <strong>${senderDescription}</strong>
      </section>
    </div>
  `;
}

function renderWecomFooter(): string {
  if (!snapshot) return "";
  const busy =
    wecomRequestPending || Boolean(snapshot.wecomSending);
  const disabled =
    busy ||
    selectedWecomRobotIds.size === 0 ||
    !snapshot.projectUpdateLogBinding ||
    snapshot.wecomSelection.status !== "valid";
  return `
    <div class="footer">
      <button
        class="button primary"
        type="button"
        data-action="confirm-wecom-send"
        ${disabled ? "disabled" : ""}
      >${
        busy
          ? "正在发送"
          : selectedWecomRobotIds.size > 0
            ? `确认发送至 ${selectedWecomRobotIds.size} 个群`
            : "确认发送"
      }</button>
      ${renderHelpManualLink()}
    </div>
  `;
}

function renderWecomRobotsSheet(): string {
  if (!snapshot) return "";
  const robots = snapshot.wecomRobots;
  const editing = editingWecomRobotId !== undefined;
  const value = wecomRobotWebhookUrl.trim();
  const validation = value
    ? validateWecomWebhookUrl(value)
    : undefined;
  const error =
    validation && !validation.ok ? validation.error : "";
  if (!editing) {
    return `
      <div class="wecom-robot-manager">
        ${
          snapshot.error
            ? `<div class="alert error" role="alert">${escapeHtml(snapshot.error)}</div>`
            : ""
        }
        <div class="wecom-robot-manager-summary">
          <span>已添加 ${robots.length} / ${WECOM_ROBOT_LIMIT}</span>
          <button
            class="button small primary"
            type="button"
            data-action="add-wecom-robot"
            ${robots.length >= WECOM_ROBOT_LIMIT || savingSheet ? "disabled" : ""}
          >添加机器人</button>
        </div>
        <div class="wecom-robot-list">
          ${
            robots.length > 0
              ? robots
                  .map(
                    (robot) => `
                      <div class="wecom-robot-row">
                        <div class="wecom-robot-copy">
                          <strong>${escapeHtml(robot.name)}</strong>
                          <span>${escapeHtml(maskWecomWebhookUrl(robot.webhookUrl))}</span>
                        </div>
                        <div class="wecom-robot-actions">
                          <button
                            class="text-button"
                            type="button"
                            data-action="edit-wecom-robot"
                            data-robot-id="${escapeAttribute(robot.id)}"
                            ${savingSheet ? "disabled" : ""}
                          >编辑</button>
                          <button
                            class="text-button danger"
                            type="button"
                            data-action="delete-wecom-robot"
                            data-robot-id="${escapeAttribute(robot.id)}"
                            ${savingSheet ? "disabled" : ""}
                          >删除</button>
                        </div>
                      </div>
                    `,
                  )
                  .join("")
              : `<div class="sheet-empty">尚未添加群机器人</div>`
          }
        </div>
      </div>
    `;
  }
  return `
    <div class="wecom-robot-editor">
      ${
        snapshot.error
          ? `<div class="alert error" role="alert">${escapeHtml(snapshot.error)}</div>`
          : ""
      }
      <label class="field">
        <span class="label-row">
          <span class="label">机器人名称</span>
          <span class="hint">选填</span>
        </span>
        <input
          name="wecomRobotName"
          type="text"
          value="${escapeAttribute(wecomRobotName)}"
          placeholder="未填写时使用默认群机器人"
        />
      </label>
    <label class="field">
      <span class="label-row">
        <span class="label">Webhook 地址</span>
      </span>
      <input
        name="wecomRobotWebhookUrl"
        type="password"
        value="${escapeAttribute(wecomRobotWebhookUrl)}"
        placeholder="粘贴企业微信群机器人 Webhook"
        autocomplete="off"
        spellcheck="false"
        aria-invalid="${Boolean(error)}"
      />
      <div class="field-error" data-wecom-robot-webhook-error ${error ? "" : "hidden"}>${escapeHtml(error)}</div>
      <p class="hint field-hint">地址仅保存在当前用户的本机 Figma 环境中。</p>
    </label>
      <div class="sheet-inline-actions">
        <button class="button" type="button" data-action="cancel-wecom-robot-edit">取消</button>
        <button
          class="button primary"
          type="button"
          data-action="save-wecom-robot"
          ${savingSheet ? "disabled" : ""}
        >${savingSheet ? "正在保存" : "保存机器人"}</button>
      </div>
    </div>
  `;
}

function renderChangelogProjectSettings(): string {
  const configuredUrl =
    snapshot?.settings.changelogProjectUrl.trim() ?? "";
  const parsed = configuredUrl
    ? parseFigmaTargetUrlDetailed(configuredUrl)
    : undefined;
  const targetName =
    parsed?.ok ? parsed.target.fileName : configuredUrl;
  return `
    <div class="settings-block">
      <div class="settings-block-main">
        <div class="settings-block-title">
          <strong>原型更新日志汇总外部文件</strong>
          <span class="settings-status ${configuredUrl ? "bound" : ""}">${configuredUrl ? "已绑定" : "未配置"}</span>
        </div>
        <p class="settings-description">另一个 Figma 文件的地址，用来汇总每一个原型的变更日志</p>
        ${targetName ? `<p class="settings-target">${escapeHtml(targetName)}</p>` : ""}
      </div>
      <div class="settings-block-actions">
        ${
          configuredUrl
            ? `
              ${renderActionIconButton({
                action: "open-changelog-project",
                icon: "external-link",
                label: "查看原型更新日志汇总外部文件",
              })}
              ${renderActionIconButton({
                action: "configure-changelog-project",
                icon: "edit",
                label: "更改原型更新日志汇总外部文件",
              })}
            `
            : ""
        }
        ${
          configuredUrl
            ? ""
            : `<button class="button primary small" type="button" data-action="configure-changelog-project">绑定地址</button>`
        }
      </div>
    </div>
  `;
}

function renderChangelogProjectSheet(): string {
  const validation = validateRequiredFigmaUrl(settingsChangelogUrl);
  const showError =
    settingsChangelogUrl.length > 0 && !validation.ok;
  return `
    <label class="field">
      <span class="label-row">
        <span class="label">原型更新日志汇总外部文件</span>
      </span>
      <input
        name="settingsChangelogUrl"
        type="url"
        value="${escapeAttribute(settingsChangelogUrl)}"
        placeholder="粘贴原型变更日志文件的 Figma URL"
        aria-invalid="${showError}"
      />
      <div class="field-error" data-settings-error ${showError ? "" : "hidden"}>${
        showError ? escapeHtml(validation.ok ? "" : validation.error) : ""
      }</div>
    </label>
  `;
}

function renderPageUpdateLogSettings(): string {
  const binding = snapshot?.pageUpdateLogBinding;
  const status = snapshot?.pageUpdateLogAutoStatus ?? "idle";
  const busy = status !== "idle";
  const statusText =
    status === "scanning"
      ? "正在自动查找"
      : status === "creating"
        ? "正在创建"
        : "处理中";
  return `
    <div class="settings-block">
      <div class="settings-block-main">
        <div class="settings-block-title">
          <strong>功能模块更新日志</strong>
          <span class="settings-status ${binding ? "bound" : ""}">${binding ? "已绑定" : "未配置"}</span>
        </div>
        <p class="settings-description">功能模块整体的更新日志</p>
        <p class="settings-target">${
          binding
            ? escapeHtml(binding.pageName)
            : `当前 Page：${escapeHtml(snapshot?.currentPageName ?? "")}`
        }</p>
      </div>
      <div class="settings-block-actions">
        ${
          binding
            ? `
              ${renderActionIconButton({
                action: "reveal-page-update-log",
                icon: "external-link",
                label: "查看功能模块更新日志",
              })}
              ${renderActionIconButton({
                action: "configure-page-update-log",
                icon: "edit",
                label: "更改功能模块更新日志",
              })}
              <button class="text-button" type="button" data-action="auto-bind-page-update-log" ${busy ? "disabled" : ""}>${busy ? statusText : "重新自动绑定"}</button>
            `
            : `
              <button class="button primary small" type="button" data-action="auto-bind-page-update-log" ${busy ? "disabled" : ""}>${busy ? statusText : "自动绑定"}</button>
              <button class="button small" type="button" data-action="configure-page-update-log" ${busy ? "disabled" : ""}>手动绑定</button>
            `
        }
      </div>
    </div>
  `;
}

function renderProjectUpdateLogSettings(first = false): string {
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
        ? "正在创建项目更新日志"
        : "正在自动查找";
  return `
    <div class="settings-block ${first ? "settings-block-first" : ""}">
      <div class="settings-block-main">
        <div class="settings-block-title">
          <strong>文件更新日志地址</strong>
          <span class="settings-status ${binding ? "bound" : ""}">${binding ? "已绑定" : "未配置"}</span>
        </div>
        <p class="settings-description">当前 Figma 文件更新总日志地址</p>
        ${binding ? `<p class="settings-target">${escapeHtml(binding.pageName)}</p>` : ""}
      </div>
      <div class="settings-block-actions">
        ${
          binding
            ? `
              ${renderActionIconButton({
                action: "reveal-project-update-log",
                icon: "external-link",
                label: "查看文件更新日志地址",
              })}
              ${renderActionIconButton({
                action: "configure-project-update-log",
                icon: "edit",
                label: "更改文件更新日志地址",
              })}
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
      <span class="label-row"><span class="label">文件更新日志地址</span></span>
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
    <div class="settings-block component-update-card ${available ? "update-available" : ""}">
      <div class="component-update-copy">
        <div class="settings-block-title">
          <strong>组件版本</strong>
          <span class="settings-status ${available ? "attention" : current ? "bound" : ""}">${
            available ? "可更新" : current ? "已是最新" : "按需检查"
          }</span>
        </div>
        <p class="settings-description">${description}</p>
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
  if (activeSheet === "initial-changelog") {
    return renderInitialChangelogSheet();
  }
  const isPageUpdateLog = activeSheet === "page-update-log";
  const isChangelogProject =
    activeSheet === "changelog-project";
  const isProjectUpdateLog =
    activeSheet === "project-update-log";
  const isAutoPageUpdateLog = activeSheet === "page-update-log-auto";
  const isResourceLink = activeSheet === "resource-link";
  const isWecomRobots = activeSheet === "wecom-robots";
  const isSettings = activeSheet === "settings";
  const title = isSettings
    ? "插件设置"
    : isResourceLink
      ? "添加资源链接"
      : isWecomRobots
      ? "管理企业微信群机器人"
      : isChangelogProject
        ? snapshot?.settings.changelogProjectUrl
          ? "更改原型更新日志汇总外部文件"
          : "绑定原型更新日志汇总外部文件"
        : isProjectUpdateLog
      ? snapshot?.projectUpdateLogBinding
        ? "更改文件更新日志地址"
        : "手动绑定文件更新日志地址"
      : isAutoPageUpdateLog
        ? "自动绑定功能模块更新日志"
        : isPageUpdateLog
          ? snapshot?.pageUpdateLogBinding
            ? "更改功能模块更新日志"
            : "配置功能模块更新日志"
          : snapshot?.targetBindingRequired
            ? "绑定原型变更日志地址"
            : snapshot?.binding
              ? "更改原型变更日志"
              : "配置原型变更日志";
  const hint = isSettings
    ? "配置当前 Figma 项目使用的日志地址"
    : isResourceLink
      ? "为本次更新补充相关文档或外部资源"
      : isWecomRobots
      ? `最多添加 ${WECOM_ROBOT_LIMIT} 个，所有 Figma 文件共用`
      : isChangelogProject
        ? "粘贴用于汇总原型变更日志的 Figma 文件地址"
        : isProjectUpdateLog
      ? "粘贴当前 Figma 文件的更新总日志地址"
      : isAutoPageUpdateLog
        ? "仅扫描当前 Page 的顶层组件实例"
        : isPageUpdateLog
          ? "粘贴当前 Page 内功能模块更新日志实例的 selection link"
          : snapshot?.targetBindingRequired
            ? "粘贴刚刚创建并放入 Changelog 项目的容器 selection link"
          : "粘贴原型变更日志目标容器的 Figma selection link";
  const body = isSettings
    ? renderSettingsSheet()
    : isResourceLink
      ? renderResourceLinkSheet()
      : isWecomRobots
      ? renderWecomRobotsSheet()
      : isChangelogProject
        ? renderChangelogProjectSheet()
        : isProjectUpdateLog
      ? renderProjectUpdateLogSheet()
      : isAutoPageUpdateLog
        ? renderPageUpdateLogAutoSheet()
        : isPageUpdateLog
          ? renderPageUpdateLogSheet()
          : renderChangelogSheet();
  const showSaveActions =
    !isAutoPageUpdateLog && !isSettings && !isWecomRobots;
  const saveButtonLabel = savingSheet
    ? "正在保存"
    : isResourceLink
      ? "保存资源链接"
      : "保存关联";
  return `
    <div class="sheet-backdrop" data-action="close-sheet" aria-hidden="true"></div>
    <section class="bottom-sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
      <div class="sheet-handle" aria-hidden="true"></div>
      <div class="sheet-head">
        <div class="sheet-head-main">
          <div class="sheet-title-row">
            <h2 id="sheet-title">${title}</h2>
            ${
              isSettings
                ? `
                  <div class="settings-transfer-actions" aria-label="配置备份">
                    <button class="text-button" type="button" data-action="export-config">导出配置</button>
                    <button class="text-button" type="button" data-action="import-config">导入配置</button>
                  </div>
                `
                : ""
            }
          </div>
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
                ${saveButtonLabel}
              </button>
            </div>
          `
          : ""
      }
    </section>
  `;
}

function renderInitialChangelogSheet(): string {
  const customName = initialChangelogCustomName.trim();
  const showNameError =
    initialChangelogNameTouched && !customName;
  const showBodyTextError =
    initialChangelogBodyTextTouched &&
    !initialChangelogBodyText.trim();
  const frameName =
    snapshot?.selection.ownerFrameName ??
    snapshot?.selection.name ??
    "当前画板";
  return `
    <div class="sheet-backdrop" data-action="close-sheet" aria-hidden="true"></div>
    <section class="bottom-sheet initial-changelog-sheet" role="dialog" aria-modal="true" aria-labelledby="initial-changelog-sheet-title">
      <div class="sheet-handle" aria-hidden="true"></div>
      <div class="sheet-head">
        <div class="sheet-head-main">
          <h2 id="initial-changelog-sheet-title">创建初始版本</h2>
          <p class="hint">设置日志名称、更新内容与插入方式</p>
        </div>
        <button class="icon-button" type="button" data-action="close-sheet" aria-label="关闭"><span class="visually-hidden">关闭</span></button>
      </div>
      <div class="sheet-body">
        <fieldset class="log-name-field initial-log-name-field">
          <legend class="label">日志名称</legend>
          <div class="log-name-options">
            <label class="log-name-option">
              <input
                type="radio"
                name="initialChangelogNameMode"
                value="frame"
                ${initialChangelogNameMode === "frame" ? "checked" : ""}
              />
              <span>使用画板名称</span>
            </label>
            <label class="log-name-option">
              <input
                type="radio"
                name="initialChangelogNameMode"
                value="custom"
                ${initialChangelogNameMode === "custom" ? "checked" : ""}
              />
              <span>手动输入名称</span>
            </label>
          </div>
          <div class="initial-log-name-input">
            ${
              initialChangelogNameMode === "custom"
                ? `
                  <input
                    name="initialChangelogCustomName"
                    type="text"
                    value="${escapeAttribute(initialChangelogCustomName)}"
                    placeholder="请输入这一条日志使用的名称"
                    aria-invalid="${showNameError}"
                  />
                  <div class="field-error" data-initial-changelog-name-error ${showNameError ? "" : "hidden"}>${showNameError ? "请输入用于日志记录的名称" : ""}</div>
                `
                : `
                  <input
                    type="text"
                    value="${escapeAttribute(frameName)}"
                    aria-label="当前画板名称"
                    readonly
                  />
                `
            }
          </div>
        </fieldset>
        <label class="field initial-changelog-body-field">
          <span class="label">更新内容</span>
          <textarea
            name="initialChangelogBodyText"
            placeholder="请输入初始版本的更新内容"
            aria-invalid="${showBodyTextError}"
          >${escapeHtml(initialChangelogBodyText)}</textarea>
          <div class="field-error" data-initial-changelog-body-error ${showBodyTextError ? "" : "hidden"}>${showBodyTextError ? "请输入初始版本的更新内容" : ""}</div>
        </label>
        <fieldset class="archive-mode-field initial-update-log-field">
          <legend class="label">是否插入功能模块更新日志和文件更新日志</legend>
          <div class="archive-mode-options">
            <label class="archive-mode-option">
              <input
                type="radio"
                name="initialChangelogInsertUpdateLogs"
                value="false"
                ${initialChangelogInsertUpdateLogs ? "" : "checked"}
              />
              <span>不插入</span>
            </label>
            <label class="archive-mode-option">
              <input
                type="radio"
                name="initialChangelogInsertUpdateLogs"
                value="true"
                ${initialChangelogInsertUpdateLogs ? "checked" : ""}
              />
              <span>插入</span>
            </label>
          </div>
          <p class="hint field-hint">确认复制后，同时写入两类更新日志。</p>
        </fieldset>
      </div>
      <div class="sheet-actions">
        <button class="button" type="button" data-action="close-sheet">取消</button>
        <button class="button primary" type="button" data-action="confirm-create-initial-changelog">创建初始版本</button>
      </div>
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
        <div class="candidate-actions">
          <button
            class="button small"
            type="button"
            data-action="open-candidate"
            data-archive-key="${escapeAttribute(candidate.archiveKey)}"
          >查看</button>
          <button
            class="button small"
            type="button"
            data-action="use-candidate"
            data-archive-key="${escapeAttribute(candidate.archiveKey)}"
          >使用</button>
        </div>
      </div>
    </div>
  `;
}

function renderReadyState(): string {
  const isInitialContainer =
    snapshot?.temp?.kind === "initial-container";
  const initialInsertsUpdateLogs =
    isInitialContainer &&
    Boolean(snapshot?.temp?.insertUpdateLogs);
  return `
    <section class="ready-card">
      <h2>${isInitialContainer ? "初始 Change Log 已准备好" : "归档内容已准备好"}</h2>
      <p class="hint">${
        isInitialContainer
          ? "插件已生成并选中完整的 Changelog 容器。"
          : "插件已在画布中选中名为 changelog 的内容。"
      }</p>
      <div class="ready-copy">
        <strong>手动复制生成内容</strong>
        <ol>
          <li>先在画布上点击完整的${
            isInitialContainer ? " Changelog 容器" : " changelog 记录"
          }，让键盘焦点离开插件面板</li>
          <li>确认选中的是最外层图层，再按 <span class="shortcut">⌘ C</span> 或 <span class="shortcut">Ctrl C</span></li>
          <li>回到插件，点击底部按钮${
            isInitialContainer
              ? initialInsertsUpdateLogs
                ? "生成两类更新日志并打开目标项目"
                : "删除临时内容并打开目标项目"
              : "生成页面日志并打开目标"
          }</li>
        </ol>
        <p class="ready-copy-warning">插件不会自动复制或改写剪贴板；仅自动选中图层并不代表画布已经获得键盘焦点。</p>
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
              ? initialInsertsUpdateLogs
                ? "正在生成更新日志并打开项目"
                : "正在打开 Changelog 项目"
              : "正在生成页面日志并跳转"
            : isInitialContainer
              ? initialInsertsUpdateLogs
                ? "已复制，生成更新日志并去粘贴"
                : "已复制，去粘贴"
              : "已复制，生成日志并打开 Change Log"
        }
      </button>
      ${renderHelpManualLink()}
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
    snapshot.initializing ||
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
      : snapshot.initializing
        ? `<span class="loading-text">正在检查插件配置</span>`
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
      ${renderHelpManualLink()}
    </div>
  `;
}

function renderHelpManualLink(): string {
  return `
    <button class="text-button help-manual-link" type="button" data-action="open-help-manual">
      查看帮助手册
    </button>
  `;
}

function renderMessages(): string {
  if (!snapshot) return "";
  const updateAvailable =
    snapshot.componentUpdate.status === "update-available";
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
  `;
}

function renderWecomMessages(): string {
  if (!snapshot) return "";
  const relevantNotice =
    snapshot.notice &&
    /企微|Webhook/.test(snapshot.notice)
      ? snapshot.notice
      : undefined;
  return `
    ${snapshot.error ? `<div class="alert error" role="alert">${escapeHtml(snapshot.error)}</div>` : ""}
    ${relevantNotice ? `<div class="alert notice">${escapeHtml(relevantNotice)}</div>` : ""}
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
  document
    .querySelector<HTMLInputElement>(
      'input[name="configImportFile"]',
    )
    ?.addEventListener("change", handleConfigImportFile);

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
  if (input.name === "wecomRobotName") {
    wecomRobotName = input.value;
    return;
  }
  if (input.name === "wecomRobotWebhookUrl") {
    wecomRobotWebhookUrl = input.value;
    updateWecomRobotWebhookValidation();
    return;
  }
  if (input.name === "initialChangelogCustomName") {
    initialChangelogCustomName = input.value;
    updateInitialChangelogNameValidation();
    return;
  }
  if (input.name === "initialChangelogNameMode") {
    initialChangelogNameMode =
      input.value === "custom" ? "custom" : "frame";
    initialChangelogNameTouched = false;
    render();
    return;
  }
  if (input.name === "initialChangelogBodyText") {
    initialChangelogBodyText = input.value;
    updateInitialChangelogBodyTextValidation();
    return;
  }
  if (input.name === "initialChangelogInsertUpdateLogs") {
    initialChangelogInsertUpdateLogs =
      input.value === "true";
    return;
  }
  if (input.name === "wecomRobotSelection") {
    if ((input as HTMLInputElement).checked) {
      selectedWecomRobotIds.add(input.value);
    } else {
      selectedWecomRobotIds.delete(input.value);
    }
    updateWecomSendButton();
    return;
  }
  if (input.name === "projectUpdateLogUrl") {
    projectUpdateLogUrl = input.value;
    updateProjectUpdateLogValidation();
    return;
  }
  if (input.name === "resourceLinkTitle") {
    resourceLinkTitle = input.value;
    updateResourceLinkValidation();
    return;
  }
  if (input.name === "resourceLinkUrl") {
    resourceLinkUrl = input.value;
    updateResourceLinkValidation();
    return;
  }
  if (input.name === "initialChangelogBodyText") {
    initialChangelogBodyTextTouched = true;
    updateInitialChangelogBodyTextValidation();
    return;
  }
  if (input.name === "archiveMode") {
    form = {
      ...form,
      archiveMode: input.value === "image" ? "image" : "layer",
    };
    scheduleSave();
    return;
  }
  if (input.name === "logNameMode") {
    form = {
      ...form,
      logNameMode:
        input.value === "custom" ? "custom" : "frame",
    };
    if (form.logNameMode === "frame") {
      touched.delete("customLogName");
    }
    scheduleSave(true);
    render();
    return;
  }

  if (isFormKey(input.name)) {
    const value = input.value;
    form = { ...form, [input.name]: value };
    if (input.name === "bodyText") {
      updateBodyTextClearButton();
    }
    scheduleSave(input.name === "customLogName");
    updateVisibleFormErrors();
    updateGenerateButton();
  }
}

function handleBlur(event: Event): void {
  const input = event.currentTarget as HTMLInputElement | HTMLTextAreaElement;
  if (input.name === "resourceLinkTitle") {
    resourceLinkTouched.add("linkTitle");
    updateResourceLinkValidation();
    return;
  }
  if (input.name === "resourceLinkUrl") {
    resourceLinkTouched.add("linkUrl");
    updateResourceLinkValidation();
    return;
  }
  if (isFormKey(input.name)) {
    touched.add(input.name);
    updateVisibleFormErrors();
  }
}

function handleAction(element: HTMLElement): void {
  const action = element.dataset.action;
  switch (action) {
    case "generate":
      touched = new Set([
        "bodyText",
        "linkTitle",
        "linkUrl",
        "customLogName",
      ]);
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
    case "open-candidate":
      if (element.dataset.archiveKey) {
        post({
          type: "OPEN_CANDIDATE",
          archiveKey: element.dataset.archiveKey,
        });
      }
      return;
    case "configure-changelog":
      activeSheet = "changelog";
      targetUrl = snapshot?.binding?.targetUrl ?? "";
      render();
      return;
    case "clear-changelog-binding":
      targetUrl = "";
      if (snapshot?.binding) {
        post({ type: "CLEAR_BINDING" });
      }
      render();
      return;
    case "open-resource-link":
      resourceLinkTitle = form.linkTitle;
      resourceLinkUrl = form.linkUrl;
      resourceLinkTouched = new Set();
      activeSheet = "resource-link";
      render();
      return;
    case "clear-body-text":
      form = { ...form, bodyText: "" };
      touched.delete("bodyText");
      saveFormImmediately();
      render();
      return;
    case "create-changelog":
      if (!snapshot?.settings.changelogProjectUrl) {
        activeSheet = "settings";
        settingsChangelogUrl = "";
        render();
        return;
      }
      initialChangelogNameMode = form.logNameMode;
      initialChangelogCustomName = form.customLogName;
      initialChangelogNameTouched = false;
      initialChangelogBodyText = "初始版本";
      initialChangelogBodyTextTouched = false;
      initialChangelogInsertUpdateLogs = false;
      activeSheet = "initial-changelog";
      render();
      return;
    case "confirm-create-initial-changelog":
      initialChangelogNameTouched = true;
      initialChangelogBodyTextTouched = true;
      if (
        initialChangelogNameMode === "custom" &&
        !initialChangelogCustomName.trim()
      ) {
        updateInitialChangelogNameValidation();
        return;
      }
      if (!initialChangelogBodyText.trim()) {
        updateInitialChangelogBodyTextValidation();
        return;
      }
      createInitialChangelog();
      return;
    case "open-bound":
      post({ type: "OPEN_BOUND_TARGET" });
      return;
    case "reveal-page-update-log":
      post({ type: "REVEAL_PAGE_UPDATE_LOG" });
      return;
    case "configure-page-update-log":
      sheetReturnTarget =
        activeSheet === "settings" ? "settings" : undefined;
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
      sheetReturnTarget =
        activeSheet === "settings" ? "settings" : sheetReturnTarget;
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
      sheetReturnTarget = undefined;
      activeSheet = "settings";
      settingsChangelogUrl =
        snapshot?.settings.changelogProjectUrl ?? "";
      render();
      return;
    case "export-config":
      post({ type: "EXPORT_CONFIG" });
      return;
    case "import-config":
      document
        .querySelector<HTMLInputElement>(
          'input[name="configImportFile"]',
        )
        ?.click();
      return;
    case "open-wecom":
      activeView = "wecom";
      activeSheet = undefined;
      sheetReturnTarget = undefined;
      selectedWecomRobotIds = new Set();
      post({ type: "SET_WECOM_VIEW_ACTIVE", active: true });
      render();
      return;
    case "close-wecom":
      activeView = "main";
      activeSheet = undefined;
      sheetReturnTarget = undefined;
      selectedWecomRobotIds = new Set();
      post({ type: "SET_WECOM_VIEW_ACTIVE", active: false });
      render();
      return;
    case "manage-wecom-robots":
      activeSheet = "wecom-robots";
      editingWecomRobotId = undefined;
      wecomRobotName = "";
      wecomRobotWebhookUrl = "";
      render();
      return;
    case "add-wecom-robot":
      editingWecomRobotId = "";
      wecomRobotName = "";
      wecomRobotWebhookUrl = "";
      render();
      return;
    case "edit-wecom-robot": {
      const robot = snapshot?.wecomRobots.find(
        (item) => item.id === element.dataset.robotId,
      );
      if (!robot) return;
      editingWecomRobotId = robot.id;
      wecomRobotName = robot.name;
      wecomRobotWebhookUrl = robot.webhookUrl;
      render();
      return;
    }
    case "cancel-wecom-robot-edit":
      editingWecomRobotId = undefined;
      wecomRobotName = "";
      wecomRobotWebhookUrl = "";
      render();
      return;
    case "save-wecom-robot": {
      const validation = validateWecomWebhookUrl(
        wecomRobotWebhookUrl,
      );
      if (!validation.ok) {
        updateWecomRobotWebhookValidation();
        return;
      }
      const duplicate = snapshot
        ? hasDuplicateWecomWebhook(
            snapshot.wecomRobots,
            validation.url,
            editingWecomRobotId,
          )
        : false;
      if (duplicate) {
        window.alert("该 Webhook 地址已经绑定到其他群机器人。");
        return;
      }
      savingSheet = true;
      post({
        type: "UPSERT_WECOM_ROBOT",
        robotId: editingWecomRobotId || undefined,
        name: wecomRobotName,
        webhookUrl: validation.url,
      });
      render();
      return;
    }
    case "delete-wecom-robot": {
      const robot = snapshot?.wecomRobots.find(
        (item) => item.id === element.dataset.robotId,
      );
      if (
        !robot ||
        !window.confirm(
          `确认删除“${robot.name}”吗？删除后需要重新录入 Webhook 才能恢复。`,
        )
      ) {
        return;
      }
      savingSheet = true;
      post({
        type: "DELETE_WECOM_ROBOT",
        robotId: robot.id,
      });
      render();
      return;
    }
    case "open-changelog-project":
      post({ type: "OPEN_CHANGELOG_PROJECT" });
      return;
    case "open-help-manual":
      post({ type: "OPEN_HELP_MANUAL" });
      return;
    case "configure-changelog-project":
      sheetReturnTarget =
        activeSheet === "settings" ? "settings" : undefined;
      activeSheet = "changelog-project";
      settingsChangelogUrl =
        snapshot?.settings.changelogProjectUrl ?? "";
      render();
      return;
    case "configure-project-update-log":
      sheetReturnTarget =
        activeSheet === "settings" ? "settings" : undefined;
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
    case "open-project-update-log":
      post({ type: "OPEN_PROJECT_UPDATE_LOG" });
      return;
    case "check-component-updates":
      post({ type: "CHECK_COMPONENT_UPDATES" });
      return;
    case "confirm-wecom-send": {
      if (
        selectedWecomRobotIds.size === 0 ||
        !snapshot ||
        snapshot.wecomSelection.status !== "valid"
      ) {
        return;
      }
      wecomRequestPending = true;
      post({
        type: "SEND_WECOM_RICH_MESSAGE",
        robotIds: [...selectedWecomRobotIds],
      });
      render();
      return;
    }
    case "apply-component-updates":
      post({ type: "APPLY_COMPONENT_UPDATES" });
      return;
    case "close-sheet":
      activeSheet = undefined;
      savingSheet = false;
      sheetReturnTarget = undefined;
      editingWecomRobotId = undefined;
      initialChangelogNameTouched = false;
      initialChangelogBodyTextTouched = false;
      render();
      return;
    case "save-sheet":
      if (activeSheet === "resource-link") {
        const nextForm = {
          ...form,
          linkTitle: resourceLinkTitle,
          linkUrl: resourceLinkUrl,
        };
        const errors = validateForm(nextForm);
        if (errors.linkTitle || errors.linkUrl) {
          resourceLinkTouched = new Set(["linkTitle", "linkUrl"]);
          render();
          return;
        }
        form = nextForm;
        touched.delete("linkTitle");
        touched.delete("linkUrl");
        saveFormImmediately();
        activeSheet = undefined;
        render();
      } else if (activeSheet === "changelog") {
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
      } else if (activeSheet === "changelog-project") {
        const validation = validateRequiredFigmaUrl(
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

function updateResourceLinkValidation(): void {
  const errors = validateForm({
    ...form,
    linkTitle: resourceLinkTitle,
    linkUrl: resourceLinkUrl,
  });
  const titleInput = document.querySelector<HTMLInputElement>(
    '[name="resourceLinkTitle"]',
  );
  const urlInput = document.querySelector<HTMLInputElement>(
    '[name="resourceLinkUrl"]',
  );
  const titleError = document.querySelector<HTMLElement>(
    "[data-resource-link-title-error]",
  );
  const urlError = document.querySelector<HTMLElement>(
    "[data-resource-link-url-error]",
  );
  const titleMessage = resourceLinkTouched.has("linkTitle")
    ? errors.linkTitle ?? ""
    : "";
  const urlMessage = resourceLinkTouched.has("linkUrl")
    ? errors.linkUrl ?? ""
    : "";

  if (titleInput) {
    titleInput.setAttribute(
      "aria-invalid",
      String(Boolean(titleMessage)),
    );
  }
  if (urlInput) {
    urlInput.setAttribute(
      "aria-invalid",
      String(Boolean(urlMessage)),
    );
  }
  if (titleError) {
    titleError.textContent = titleMessage;
    titleError.hidden = !titleMessage;
  }
  if (urlError) {
    urlError.textContent = urlMessage;
    urlError.hidden = !urlMessage;
  }
}

function updateBodyTextClearButton(): void {
  const button = document.querySelector<HTMLButtonElement>(
    '[data-action="clear-body-text"]',
  );
  if (button) {
    button.disabled = form.bodyText.length === 0;
  }
}

function updateInitialChangelogNameValidation(): void {
  const error = document.querySelector<HTMLElement>(
    "[data-initial-changelog-name-error]",
  );
  const input = document.querySelector<HTMLInputElement>(
    '[name="initialChangelogCustomName"]',
  );
  if (!error || !input) return;
  const message =
    initialChangelogNameTouched && !initialChangelogCustomName.trim()
      ? "请输入用于日志记录的名称"
      : "";
  error.textContent = message;
  error.hidden = !message;
  input.setAttribute("aria-invalid", String(Boolean(message)));
}

function updateInitialChangelogBodyTextValidation(): void {
  const error = document.querySelector<HTMLElement>(
    "[data-initial-changelog-body-error]",
  );
  const input = document.querySelector<HTMLTextAreaElement>(
    '[name="initialChangelogBodyText"]',
  );
  if (!error || !input) return;
  const message =
    initialChangelogBodyTextTouched &&
    !initialChangelogBodyText.trim()
      ? "请输入初始版本的更新内容"
      : "";
  error.textContent = message;
  error.hidden = !message;
  input.setAttribute("aria-invalid", String(Boolean(message)));
}

function createInitialChangelog(): void {
  const initialForm: InitialChangelogForm = {
    logNameMode: initialChangelogNameMode,
    customLogName:
      initialChangelogNameMode === "custom"
        ? initialChangelogCustomName.trim()
        : "",
    bodyText: initialChangelogBodyText.trim(),
    insertUpdateLogs: initialChangelogInsertUpdateLogs,
  };
  form = {
    ...form,
    logNameMode: initialForm.logNameMode,
    customLogName: initialForm.customLogName,
  };
  touched.delete("customLogName");
  saveFormImmediately();
  activeSheet = undefined;
  initialChangelogNameTouched = false;
  initialChangelogBodyTextTouched = false;
  post({
    type: "CREATE_CHANGELOG_CONTAINER",
    form: initialForm,
  });
  render();
}

function scheduleSave(persistLogName = false): void {
  if (saveTimer !== undefined) window.clearTimeout(saveTimer);
  pendingLogNameSave ||= persistLogName;
  const ownerFrameId = snapshot?.selection.ownerFrameId;
  const formToSave = form;
  saveTimer = window.setTimeout(() => {
    saveTimer = undefined;
    const shouldPersistLogName = pendingLogNameSave;
    pendingLogNameSave = false;
    post({
      type: "SAVE_FORM",
      form: formToSave,
      ownerFrameId,
      persistLogName: shouldPersistLogName,
    });
  }, 300);
}

function saveFormImmediately(): void {
  const shouldPersistLogName = pendingLogNameSave;
  pendingLogNameSave = false;
  if (saveTimer !== undefined) {
    window.clearTimeout(saveTimer);
    saveTimer = undefined;
  }
  post({
    type: "SAVE_FORM",
    form,
    ownerFrameId: snapshot?.selection.ownerFrameId,
    persistLogName: shouldPersistLogName,
  });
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

function downloadConfigFile(
  filename: string,
  content: string,
): void {
  const blob = new Blob([content], {
    type: "application/json;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

async function handleConfigImportFile(event: Event): Promise<void> {
  const input = event.currentTarget as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;
  if (file.size > 512 * 1024) {
    window.alert("配置文件超过 512 KB，请确认选择了正确的文件。");
    return;
  }
  const confirmed = window.confirm(
    "导入会覆盖当前基础设置和企微 Webhook，并合并日志绑定记录。确认继续吗？",
  );
  if (!confirmed) return;

  try {
    post({
      type: "IMPORT_CONFIG",
      content: await file.text(),
    });
  } catch {
    window.alert("无法读取配置文件，请重新选择。");
  }
}

function isFormKey(
  value: string,
): value is
  | "bodyText"
  | "linkTitle"
  | "linkUrl"
  | "customLogName" {
  return [
    "bodyText",
    "linkTitle",
    "linkUrl",
    "customLogName",
  ].includes(value);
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
    snapshot.initializing ||
    snapshot.selection.status !== "valid" ||
    hasFormErrors(validateForm(form)) ||
    !targetReady ||
    !pageUpdateLogReady;
}

function updateWecomSendButton(): void {
  const button = document.querySelector<HTMLButtonElement>(
    '[data-action="confirm-wecom-send"]',
  );
  if (!button || !snapshot) return;
  const busy =
    wecomRequestPending || Boolean(snapshot.wecomSending);
  button.disabled =
    busy ||
    selectedWecomRobotIds.size === 0 ||
    !snapshot.projectUpdateLogBinding ||
    snapshot.wecomSelection.status !== "valid";
  button.textContent = busy
    ? "正在发送"
    : selectedWecomRobotIds.size > 0
      ? `确认发送至 ${selectedWecomRobotIds.size} 个群`
      : "确认发送";
}

function updateVisibleFormErrors(): void {
  const errors = validateForm(form);
  const keys: Array<keyof FormErrors> = [
    "bodyText",
    "linkTitle",
    "linkUrl",
    "customLogName",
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
  const validation = validateRequiredFigmaUrl(settingsChangelogUrl);
  const message = validation.ok ? "" : validation.error;
  input.setAttribute("aria-invalid", String(Boolean(message)));
  errorElement.textContent = message;
  errorElement.hidden = !message;
}

function updateWecomRobotWebhookValidation(): void {
  const errorElement = document.querySelector<HTMLElement>(
    "[data-wecom-robot-webhook-error]",
  );
  const input = document.querySelector<HTMLInputElement>(
    '[name="wecomRobotWebhookUrl"]',
  );
  if (!errorElement || !input) return;

  const value = wecomRobotWebhookUrl.trim();
  const validation = validateWecomWebhookUrl(value);
  const message = validation.ok ? "" : validation.error;
  input.setAttribute("aria-invalid", String(Boolean(message)));
  errorElement.textContent = message;
  errorElement.hidden = !message;
}

async function sendWecomRichMessage(
  targets: Array<{ id: string; webhookUrl: string }>,
  content: string,
): Promise<void> {
  try {
    const results = await Promise.allSettled(
      targets.map((target) =>
        sendWecomPayload(target.webhookUrl, {
          msgtype: "markdown_v2",
          markdown_v2: { content },
        }),
      ),
    );
    const failure = results.find(
      (result): result is PromiseRejectedResult =>
        result.status === "rejected",
    );
    if (failure) throw failure.reason;
    post({ type: "WECOM_SEND_RESULT", ok: true });
  } catch (error) {
    post({
      type: "WECOM_SEND_RESULT",
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "浏览器未能发出企微消息请求",
    });
  }
}

async function sendWecomPayload(
  webhookUrl: string,
  payload: unknown,
): Promise<void> {
  await fetch(webhookUrl, {
    method: "POST",
    mode: "no-cors",
    headers: {
      "Content-Type": "text/plain;charset=UTF-8",
    },
    body: JSON.stringify(payload),
  });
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
        "请复制功能模块更新日志组件实例的 selection link，链接中需要包含 node-id",
    };
  }
  return { ok: true };
}

function validateRequiredFigmaUrl(
  value: string,
):
  | { ok: true }
  | { ok: false; error: string } {
  if (!value.trim()) {
    return {
      ok: false,
      error: "请粘贴原型变更日志文件的 Figma URL",
    };
  }
  const result = parseFigmaTargetUrlDetailed(value);
  return result.ok ? { ok: true } : result;
}

function requireAppRoot(): HTMLDivElement {
  const element = document.querySelector<HTMLDivElement>("#app");
  if (!element) throw new Error("Missing app root");
  return element;
}
