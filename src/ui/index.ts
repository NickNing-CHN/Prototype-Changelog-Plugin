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
  parseFigmaTargetUrl,
  parseFigmaTargetUrlDetailed,
  sanitizeVersionInput,
  validateForm,
} from "../shared/utils";

const app = requireAppRoot();

let snapshot: AppSnapshot | undefined;
let form: ArchiveForm = {
  number: "",
  bodyText: "",
  linkTitle: "",
  linkUrl: "",
};
let targetUrl = "";
let replacingBinding = false;
let pageUpdateLogUrl = "";
let replacingPageUpdateLogBinding = false;
let touched = new Set<keyof FormErrors>();
let saveTimer: number | undefined;

window.onmessage = (event: MessageEvent<{ pluginMessage?: PluginToUiMessage }>) => {
  const message = event.data.pluginMessage;
  if (!message) return;

  if (message.type === "SNAPSHOT") {
    const sourceChanged =
      snapshot?.selection.nodeId !== message.snapshot.selection.nodeId;
    snapshot = message.snapshot;
    form = message.snapshot.form;
    if (sourceChanged) {
      targetUrl = "";
      replacingBinding = false;
      pageUpdateLogUrl = "";
      replacingPageUpdateLogBinding = false;
      touched = new Set();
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
    app.innerHTML = `<div class="shell"><div class="content"><div class="empty-card">正在读取当前选择...</div></div></div>`;
    return;
  }

  const step = snapshot.stage === "ready-to-copy" ? 2 : 1;
  app.innerHTML = `
    <div class="shell">
      <header class="topbar">
        <div class="title-row">
          <h1>Prototype Changelog</h1>
          <span class="stage">步骤 ${step} / 3</span>
        </div>
        <div class="steps" aria-hidden="true">
          <span class="step active"></span>
          <span class="step ${step >= 2 ? "active" : ""}"></span>
          <span class="step"></span>
        </div>
      </header>
      <div class="content">
        ${renderMessages()}
        ${snapshot.stage === "ready-to-copy" ? renderReadyState() : renderEditor()}
      </div>
      ${snapshot.stage === "ready-to-copy" ? "" : renderFooter()}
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
    <section class="section">
      ${renderTarget()}
    </section>
    <section class="section">
      ${renderPageUpdateLogTarget()}
    </section>
  `;
}

function renderSelection(): string {
  if (!snapshot) return "";
  const selection = snapshot.selection;
  const valid = selection.status === "valid";
  return `
    <div class="section-head">
      <h2>当前选择</h2>
    </div>
    <div class="selection-card ${valid ? "" : "invalid"}">
      <div class="selection-row">
        <div class="selection-name">${escapeHtml(selection.name ?? "未选择原型")}</div>
        <span class="status-dot ${valid ? "valid" : ""}" aria-hidden="true"></span>
      </div>
      <div class="meta">
        ${
          valid
            ? `
              图层类型：${escapeHtml(selection.nodeType ?? "图层")}
            `
            : escapeHtml(selection.message)
        }
      </div>
    </div>
  `;
}

function renderForm(): string {
  const errors = validateForm(form);
  return `
    ${field({
      name: "number",
      label: "Version",
      value: form.number,
      placeholder: "例如 2.0.1",
      error: errors.number,
      inputMode: "decimal",
      pattern: "[0-9.]*",
    })}
    ${field({
      name: "bodyText",
      label: "更新内容",
      value: form.bodyText,
      placeholder: "说明本次原型的主要变化",
      error: errors.bodyText,
      textarea: true,
    })}
    ${field({
      name: "linkTitle",
      label: "关联文档（例如 PRD）",
      value: form.linkTitle,
      placeholder: "例如 需求文档",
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
  `;
}

function renderTarget(): string {
  if (!snapshot) return "";
  const hasBinding = Boolean(snapshot.binding) && !replacingBinding;
  return `
    <div class="section-head">
      <h2>Change Log 目标粘贴容器</h2>
      <p class="hint">推荐粘贴目标容器的 selection link</p>
    </div>
    ${
      hasBinding && snapshot.binding
        ? renderBinding(snapshot.binding)
        : renderUnboundTarget()
    }
  `;
}

function renderBinding(binding: NonNullable<AppSnapshot["binding"]>): string {
  return `
    <div class="binding-card">
      <div class="binding-name">${escapeHtml(binding.targetFileName)}</div>
      <div class="binding-actions">
        <button class="button small" type="button" data-action="open-bound">跳转查看</button>
        <button class="button small ghost" type="button" data-action="replace-binding">更换关联地址</button>
      </div>
    </div>
  `;
}

function renderPageUpdateLogTarget(): string {
  if (!snapshot) return "";
  const hasBinding =
    Boolean(snapshot.pageUpdateLogBinding) &&
    !replacingPageUpdateLogBinding;
  return `
    <div class="section-head">
      <h2>当前 Page 的 Page Update Log</h2>
      <p class="hint">首次使用时粘贴该组件实例的 selection link</p>
    </div>
    ${
      hasBinding && snapshot.pageUpdateLogBinding
        ? renderPageUpdateLogBinding(snapshot.pageUpdateLogBinding)
        : renderUnboundPageUpdateLogTarget()
    }
  `;
}

function renderPageUpdateLogBinding(
  binding: NonNullable<AppSnapshot["pageUpdateLogBinding"]>,
): string {
  return `
    <div class="binding-card">
      <div class="binding-name">${escapeHtml(binding.nodeName)}</div>
      <div class="binding-url">已关联到 Page「${escapeHtml(binding.pageName)}」</div>
      <div class="binding-actions">
        <button class="button small" type="button" data-action="reveal-page-update-log">定位查看</button>
        <button class="button small ghost" type="button" data-action="replace-page-update-log">更换关联地址</button>
      </div>
    </div>
  `;
}

function renderUnboundPageUpdateLogTarget(): string {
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
    ${
      replacingPageUpdateLogBinding
        ? `<button class="button small ghost" type="button" data-action="cancel-page-update-log-replace">取消更换</button>`
        : ""
    }
  `;
}

function renderUnboundTarget(): string {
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
    ${
      replacingBinding
        ? `<button class="button small ghost" type="button" data-action="cancel-replace">取消更换</button>`
        : ""
    }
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
      <div class="reminder">
        <strong>到达 Change Log 后</strong>
        <ul>
          <li>PageUpdateLogDetail 会自动插入当前 Page 日志的最上方</li>
          <li>在目标容器中粘贴记录</li>
          <li>把新记录移动到历史列表最上方</li>
          <li>Latest 状态由你按需手动维护</li>
        </ul>
      </div>
      <div class="ready-actions">
        <button class="button" type="button" data-action="reselect-temp">重新选中生成内容</button>
        <button class="button" type="button" data-action="regenerate">重新生成</button>
        <button class="button ghost" type="button" data-action="delete-temp">删除临时内容</button>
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
  const targetReady =
    (Boolean(snapshot.binding) && !replacingBinding) ||
    Boolean(parseFigmaTargetUrl(targetUrl));
  const pageUpdateLogReady =
    (Boolean(snapshot.pageUpdateLogBinding) &&
      !replacingPageUpdateLogBinding) ||
    validatePageUpdateLogUrl(pageUpdateLogUrl).ok;
  const disabled =
    snapshot.stage === "generating" ||
    !selectionValid ||
    hasFormErrors(errors) ||
    !targetReady ||
    !pageUpdateLogReady;
  const label =
    snapshot.stage === "generating"
      ? `<span class="loading-text">正在生成</span>`
      : snapshot.binding &&
          !replacingBinding &&
          snapshot.pageUpdateLogBinding &&
          !replacingPageUpdateLogBinding
        ? "生成归档内容"
        : "关联并生成";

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
    updatePageUpdateLogValidation();
    updateGenerateButton();
    return;
  }

  if (isFormKey(input.name)) {
    const value =
      input.name === "number"
        ? sanitizeVersionInput(input.value)
        : input.value;
    if (value !== input.value) input.value = value;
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
      touched = new Set(["number", "bodyText", "linkTitle", "linkUrl"]);
      post({
        type: "GENERATE",
        form,
        targetUrl: replacingBinding || !snapshot?.binding ? targetUrl : undefined,
        pageUpdateLogUrl:
          replacingPageUpdateLogBinding ||
          !snapshot?.pageUpdateLogBinding
            ? pageUpdateLogUrl
            : undefined,
      });
      return;
    case "use-candidate":
      if (element.dataset.archiveKey) {
        post({
          type: "USE_CANDIDATE",
          archiveKey: element.dataset.archiveKey,
        });
      }
      return;
    case "replace-binding":
      replacingBinding = true;
      targetUrl = snapshot?.binding?.targetUrl ?? "";
      render();
      return;
    case "cancel-replace":
      replacingBinding = false;
      targetUrl = "";
      render();
      return;
    case "open-bound":
      post({ type: "OPEN_BOUND_TARGET" });
      return;
    case "reveal-page-update-log":
      post({ type: "REVEAL_PAGE_UPDATE_LOG" });
      return;
    case "replace-page-update-log":
      replacingPageUpdateLogBinding = true;
      pageUpdateLogUrl =
        snapshot?.pageUpdateLogBinding?.targetUrl ?? "";
      render();
      return;
    case "cancel-page-update-log-replace":
      replacingPageUpdateLogBinding = false;
      pageUpdateLogUrl = "";
      render();
      return;
    case "reselect-temp":
      post({ type: "RESELECT_TEMP" });
      return;
    case "regenerate":
      if (
        window.confirm(
          "重新生成会删除当前临时内容，并使用现有表单创建一份新内容。是否继续？",
        )
      ) {
        post({ type: "REGENERATE", form });
      }
      return;
    case "delete-temp":
      if (window.confirm("只删除原型文件中的临时生成内容。是否继续？")) {
        post({ type: "DELETE_TEMP" });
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
  return ["number", "bodyText", "linkTitle", "linkUrl"].includes(value);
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

  const targetReady =
    (Boolean(snapshot.binding) && !replacingBinding) ||
    Boolean(parseFigmaTargetUrl(targetUrl));
  const pageUpdateLogReady =
    (Boolean(snapshot.pageUpdateLogBinding) &&
      !replacingPageUpdateLogBinding) ||
    validatePageUpdateLogUrl(pageUpdateLogUrl).ok;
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
    "number",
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
