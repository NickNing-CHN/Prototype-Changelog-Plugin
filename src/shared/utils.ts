import {
  type ArchiveForm,
  type FormErrors,
  type ParsedTarget,
  type PluginSettings,
} from "./types";
import { PROJECT_UPDATE_LOG_PAGE_NAME } from "./constants";

const FIGMA_HOSTS = new Set(["figma.com", "www.figma.com"]);
const SUPPORTED_FIGMA_FILE_TYPES = new Set(["design", "file", "proto"]);

export type FigmaTargetParseResult =
  | { ok: true; target: ParsedTarget }
  | { ok: false; error: string };

export type WecomWebhookValidationResult =
  | { ok: true; url: string }
  | { ok: false; error: string };

export function emptyForm(): ArchiveForm {
  return {
    bodyText: "",
    linkTitle: "",
    linkUrl: "",
    logNameMode: "frame",
    customLogName: "",
    archiveMode: "layer",
  };
}

export function emptySettings(): PluginSettings {
  return {
    changelogProjectUrl: "",
  };
}

export function isProjectUpdateLogPageName(value: string): boolean {
  return (
    value.trim().toLowerCase() === PROJECT_UPDATE_LOG_PAGE_NAME
  );
}

export function validateForm(form: ArchiveForm): FormErrors {
  const errors: FormErrors = {};
  const body = form.bodyText.trim();
  const title = form.linkTitle.trim();
  const url = form.linkUrl.trim();
  const customLogName = form.customLogName.trim();

  if (!body) {
    errors.bodyText = "请输入本次更新内容";
  }

  if (form.logNameMode === "custom" && !customLogName) {
    errors.customLogName = "请输入用于日志记录的名称";
  }

  if (title && !url) {
    errors.linkUrl = "填写链接标题后，也需要填写地址";
  } else if (!title && url) {
    errors.linkTitle = "填写链接地址后，也需要填写标题";
  }

  if (url && !isHttpUrl(url)) {
    errors.linkUrl = "请输入以 http:// 或 https:// 开头的有效地址";
  }

  return errors;
}

export function hasFormErrors(errors: FormErrors): boolean {
  return Object.keys(errors).length > 0;
}

export function parseFigmaTargetUrl(input: string): ParsedTarget | undefined {
  const result = parseFigmaTargetUrlDetailed(input);
  return result.ok ? result.target : undefined;
}

export function parseFigmaTargetUrlDetailed(
  input: string,
): FigmaTargetParseResult {
  const normalizedInput = normalizeFigmaTargetInput(input);
  if (!normalizedInput) {
    return { ok: false, error: "请粘贴 Figma Change Log 目标链接" };
  }

  const urlParts = normalizedInput.match(
    /^([a-z][a-z\d+.-]*):\/\/([^/?#]+)(\/[^?#]*)?(?:\?([^#]*))?(?:#.*)?$/i,
  );
  if (!urlParts) {
    return {
      ok: false,
      error: "无法识别链接格式，请重新复制 Figma 链接",
    };
  }

  const protocol = urlParts[1]?.toLowerCase();
  const hostname = urlParts[2]?.toLowerCase();
  const pathname = urlParts[3] ?? "/";
  const query = urlParts[4] ?? "";
  if (
    !protocol ||
    !["http", "https"].includes(protocol) ||
    !hostname ||
    !FIGMA_HOSTS.has(hostname)
  ) {
    return {
      ok: false,
      error: "目标必须是 figma.com 的文件链接",
    };
  }

  const parts = pathname.split("/").filter(Boolean);
  const fileType = parts[0]?.toLowerCase();
  if (!fileType || !SUPPORTED_FIGMA_FILE_TYPES.has(fileType)) {
    return {
      ok: false,
      error: "请选择 Figma Design 文件链接，不支持 FigJam、Slides 或社区页面",
    };
  }
  if (!parts[1]) {
    return {
      ok: false,
      error: "链接中缺少 Figma file key，请重新复制文件链接",
    };
  }

  const fileKey = parts[1];
  const fileName = safeDecodeURIComponent(
    parts.length >= 3 ? (parts.at(-1) ?? "Figma Design") : "Figma Design",
  );
  const rawNodeId = (
    readQueryParameter(query, "node-id") ??
    readQueryParameter(query, "node_id")
  )?.trim();
  const nodeId = rawNodeId ? normalizeNodeId(rawNodeId) : undefined;
  const kind = nodeId ? inferTargetKind(nodeId) : "file";

  const normalizedPathname =
    fileType === "proto"
      ? pathname.replace(/^\/proto(?=\/)/i, "/design")
      : pathname;
  const normalizedUrl = `https://${hostname}${normalizedPathname}${
    query ? `?${query}` : ""
  }`;

  return {
    ok: true,
    target: {
      url: normalizedUrl,
      fileKey,
      nodeId,
      fileName,
      kind,
    },
  };
}

export function validateWecomWebhookUrl(
  input: string,
): WecomWebhookValidationResult {
  const value = input.trim();
  if (!value) {
    return { ok: false, error: "请粘贴企业微信群机器人的 Webhook 地址" };
  }

  const match = value.match(
    /^https:\/\/qyapi\.weixin\.qq\.com\/cgi-bin\/webhook\/send\?([^#\s]+)$/i,
  );
  if (!match?.[1]) {
    return {
      ok: false,
      error: "请输入 qyapi.weixin.qq.com 的群机器人 Webhook 地址",
    };
  }

  const key = readQueryParameter(match[1], "key")?.trim();
  if (!key) {
    return { ok: false, error: "Webhook 地址中缺少 key 参数" };
  }

  return { ok: true, url: value };
}

export function removeFigmaNodeTarget(targetUrl: string): string {
  const hashIndex = targetUrl.indexOf("#");
  const withoutHash =
    hashIndex === -1 ? targetUrl : targetUrl.slice(0, hashIndex);
  const queryIndex = withoutHash.indexOf("?");
  if (queryIndex === -1) return withoutHash;

  const pathname = withoutHash.slice(0, queryIndex);
  const retained = withoutHash
    .slice(queryIndex + 1)
    .split("&")
    .filter(Boolean)
    .filter((parameter) => {
      const name = parameter.split("=", 1)[0]?.toLowerCase();
      return name !== "node-id" && name !== "node_id";
    });

  return retained.length > 0
    ? `${pathname}?${retained.join("&")}`
    : pathname;
}

export function normalizeNodeId(value: string): string {
  return value.replaceAll("-", ":");
}

export function formatLocalDateTime(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  const seconds = String(date.getSeconds()).padStart(2, "0");
  return `${year}/${month}/${day} ${hours}:${minutes}:${seconds}`;
}

export function replaceFigmaTargetNodeId(
  targetUrl: string,
  nodeId: string,
): string {
  const normalizedNodeId = nodeId.replaceAll(":", "-");
  const nodeParameter = /([?&])node(?:-|_)id=[^&#]*/i;
  if (nodeParameter.test(targetUrl)) {
    return targetUrl.replace(
      nodeParameter,
      `$1node-id=${normalizedNodeId}`,
    );
  }
  const separator = targetUrl.includes("?") ? "&" : "?";
  return `${targetUrl}${separator}node-id=${normalizedNodeId}`;
}

export function makeFigmaNodeUrl(
  fileKey: string,
  nodeId: string,
  fileName = "Prototype",
): string {
  const safeFileName = encodeURIComponent(fileName.trim() || "Prototype");
  return `https://www.figma.com/design/${fileKey}/${safeFileName}?node-id=${nodeId.replaceAll(":", "-")}`;
}

export function propertyDisplayName(propertyName: string): string {
  const marker = propertyName.lastIndexOf("#");
  return marker === -1 ? propertyName : propertyName.slice(0, marker);
}

export function makeArchiveKey(): string {
  const cryptoApi = globalThis.crypto;
  if (cryptoApi && "randomUUID" in cryptoApi) {
    return cryptoApi.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

export function safeJsonParse<T>(value: string): T | undefined {
  if (!value) return undefined;
  try {
    return JSON.parse(value) as T;
  } catch {
    return undefined;
  }
}

export function dedupeByTargetUrl<T extends { targetUrl: string }>(
  records: T[],
): T[] {
  const seen = new Set<string>();
  return records.filter((record) => {
    if (seen.has(record.targetUrl)) return false;
    seen.add(record.targetUrl);
    return true;
  });
}

export function isSupportedFrameAncestorPath(types: string[]): boolean {
  if (types.length === 0 || types.at(-1) !== "PAGE") return false;
  return types
    .slice(0, -1)
    .every((type) => type === "SECTION");
}

export function findArchiveOwnerFrameIndex(types: string[]): number {
  const supportedOwnerTypes = new Set([
    "FRAME",
    "COMPONENT",
    "INSTANCE",
  ]);
  return types.findIndex(
    (type, index) =>
      supportedOwnerTypes.has(type) &&
      isSupportedFrameAncestorPath(types.slice(index + 1)),
  );
}

function isHttpUrl(input: string): boolean {
  const value = input.trim();
  return /^https?:\/\/[^/?#\s]+(?:[/?#]\S*)?$/i.test(value);
}

function normalizeFigmaTargetInput(input: string): string {
  let value = input.trim();
  if (!value) return "";

  if (/^(?:www\.)?figma\.com\//i.test(value)) {
    value = `https://${value}`;
  }

  return value;
}

function safeDecodeURIComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function readQueryParameter(
  query: string,
  requestedName: string,
): string | undefined {
  for (const entry of query.split("&")) {
    if (!entry) continue;
    const separator = entry.indexOf("=");
    const rawName = separator === -1 ? entry : entry.slice(0, separator);
    const rawValue = separator === -1 ? "" : entry.slice(separator + 1);
    if (safeDecodeURIComponent(rawName) === requestedName) {
      return safeDecodeURIComponent(rawValue.replaceAll("+", " "));
    }
  }
  return undefined;
}

function inferTargetKind(nodeId: string): "page" | "node" {
  return nodeId.startsWith("0:") ? "page" : "node";
}
