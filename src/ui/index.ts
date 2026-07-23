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
const pageUpdateLogUrls = new Map<string, string>();
let activeSheet: "changelog" | "page-update-log" | undefined;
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
          Boolean(message.snapshot.pageUpdateLogBinding));
      if (saved && !message.snapshot.error) activeSheet = undefined;
      savingSheet = false;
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
      label: "资源链接",
      value: form.linkTitle,
      placeholder: "例如 PRD 文档",
      optional: true,
      error: errors.linkTitle,
    })}
    ${field({
      name: "linkUrl",
      label: "Link URL",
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
        <span>${binding ? "已绑定更新日志容器" : "当前页面未配置更新日志容器"}</span>
      </div>
      <div class="connection-actions">
        ${
          binding
            ? `
              <button class="text-button" type="button" data-action="reveal-page-update-log">查看</button>
              <button class="text-button" type="button" data-action="configure-page-update-log">更改</button>
            `
            : `<button class="button small" type="button" data-action="configure-page-update-log">去配置</button>`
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
            : `<button class="button small" type="button" data-action="configure-changelog" ${validSelection ? "" : "disabled"}>去配置</button>`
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

function renderBottomSheet(): string {
  if (!activeSheet) return "";
  const isPageUpdateLog = activeSheet === "page-update-log";
  const title = isPageUpdateLog
    ? snapshot?.pageUpdateLogBinding
      ? "更改更新日志容器"
      : "配置更新日志容器"
    : snapshot?.binding
      ? "更改 Change Log 容器"
      : "配置 Change Log 容器";
  return `
    <div class="sheet-backdrop" data-action="close-sheet" aria-hidden="true"></div>
    <section class="bottom-sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
      <div class="sheet-handle" aria-hidden="true"></div>
      <div class="sheet-head">
        <div>
          <h2 id="sheet-title">${title}</h2>
          <p class="hint">${
            isPageUpdateLog
              ? "粘贴当前 Page 内 Page Update Log 实例的 selection link"
              : "粘贴 Change Log 目标容器的 Figma selection link"
          }</p>
        </div>
        <button class="text-button" type="button" data-action="close-sheet">关闭</button>
      </div>
      <div class="sheet-body">
        ${isPageUpdateLog ? renderPageUpdateLogSheet() : renderChangelogSheet()}
      </div>
      <div class="sheet-actions">
        <button class="button" type="button" data-action="close-sheet">取消</button>
        <button class="button primary" type="button" data-action="save-sheet" ${savingSheet ? "disabled" : ""}>
          ${savingSheet ? "正在保存" : "保存关联"}
        </button>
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
  return `
    <section class="ready-card">
      <h2>归档内容已准备好</h2>
      <p class="hint">插件已在画布中选中名为 changelog 的内容。</p>
      <div class="ready-copy">
        <strong>先手动复制</strong>
        <ol>
          <li>确认画布中的生成内容处于选中状态</li>
          <li>按 <span class="shortcut">⌘ C</span> 或 <span class="shortcut">Ctrl C</span></li>
          <li>回到插件，点击底部按钮生成页面日志并打开目标</li>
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
            ? "正在生成页面日志并跳转"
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
  const disabled =
    snapshot.stage === "generating" ||
    !selectionValid ||
    hasFormErrors(errors) ||
    !targetReady ||
    !pageUpdateLogReady;
  const label =
    snapshot.stage === "generating"
      ? `<span class="loading-text">正在生成</span>`
      : snapshot.binding && snapshot.pageUpdateLogBinding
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
  return `
    ${snapshot.error ? `<div class="alert error" role="alert">${escapeHtml(snapshot.error)}</div>` : ""}
    ${snapshot.notice ? `<div class="alert notice">${escapeHtml(snapshot.notice)}</div>` : ""}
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
    case "close-sheet":
      activeSheet = undefined;
      savingSheet = false;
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

function requireAppRoot(): HTMLDivElement {
  const element = document.querySelector<HTMLDivElement>("#app");
  if (!element) throw new Error("Missing app root");
  return element;
}
