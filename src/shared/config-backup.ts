import {
  SCHEMA_VERSION,
  type BindingRecord,
  type PageUpdateLogBindingRecord,
  type PluginSettings,
} from "./types";

export const CONFIG_BACKUP_KIND =
  "prototype-changelog-config" as const;
export const CONFIG_BACKUP_VERSION = 1 as const;
export const CONFIG_BACKUP_MAX_BYTES = 512 * 1024;

export interface PluginConfigBackup {
  kind: typeof CONFIG_BACKUP_KIND;
  version: typeof CONFIG_BACKUP_VERSION;
  exportedAt: string;
  pluginId: string;
  settings: PluginSettings;
  wecomWebhook: string;
  bindingIndex: BindingRecord[];
  projectUpdateLogBinding?: PageUpdateLogBindingRecord;
  pageUpdateLogBindings: PageUpdateLogBindingRecord[];
}

export type ConfigBackupParseResult =
  | { ok: true; backup: PluginConfigBackup }
  | { ok: false; error: string };

export function parseConfigBackup(
  content: string,
): ConfigBackupParseResult {
  let value: unknown;
  try {
    value = JSON.parse(content);
  } catch {
    return { ok: false, error: "配置文件不是有效的 JSON 文件" };
  }

  if (!value || typeof value !== "object") {
    return { ok: false, error: "配置文件结构无效" };
  }
  const backup = value as Partial<PluginConfigBackup>;
  if (backup.kind !== CONFIG_BACKUP_KIND) {
    return { ok: false, error: "这不是 Prototype Changelog 配置文件" };
  }
  if (backup.version !== CONFIG_BACKUP_VERSION) {
    return {
      ok: false,
      error: `暂不支持此配置文件版本：${String(backup.version)}`,
    };
  }
  if (
    typeof backup.exportedAt !== "string" ||
    typeof backup.pluginId !== "string" ||
    !isPluginSettings(backup.settings) ||
    typeof backup.wecomWebhook !== "string" ||
    !Array.isArray(backup.bindingIndex) ||
    !backup.bindingIndex.every(isBindingRecord) ||
    !Array.isArray(backup.pageUpdateLogBindings) ||
    !backup.pageUpdateLogBindings.every(isPageUpdateLogBindingRecord) ||
    (backup.projectUpdateLogBinding !== undefined &&
      !isPageUpdateLogBindingRecord(
        backup.projectUpdateLogBinding,
      ))
  ) {
    return { ok: false, error: "配置文件内容不完整或已损坏" };
  }

  return { ok: true, backup: backup as PluginConfigBackup };
}

export function isBindingRecord(
  value: unknown,
): value is BindingRecord {
  if (!value || typeof value !== "object") return false;
  const record = value as Partial<BindingRecord>;
  return (
    record.schemaVersion === SCHEMA_VERSION &&
    typeof record.archiveKey === "string" &&
    typeof record.sourceFileIdentity === "string" &&
    typeof record.sourceNodeId === "string" &&
    typeof record.sourceFrameName === "string" &&
    typeof record.targetUrl === "string" &&
    typeof record.targetFileKey === "string" &&
    (record.targetNodeId === undefined ||
      typeof record.targetNodeId === "string") &&
    typeof record.targetFileName === "string" &&
    typeof record.createdAt === "string" &&
    typeof record.updatedAt === "string"
  );
}

export function isPageUpdateLogBindingRecord(
  value: unknown,
): value is PageUpdateLogBindingRecord {
  if (!value || typeof value !== "object") return false;
  const record = value as Partial<PageUpdateLogBindingRecord>;
  return (
    record.schemaVersion === SCHEMA_VERSION &&
    typeof record.pageId === "string" &&
    typeof record.pageName === "string" &&
    typeof record.nodeId === "string" &&
    typeof record.nodeName === "string" &&
    typeof record.targetUrl === "string" &&
    typeof record.targetFileKey === "string" &&
    typeof record.createdAt === "string" &&
    typeof record.updatedAt === "string"
  );
}

function isPluginSettings(value: unknown): value is PluginSettings {
  if (!value || typeof value !== "object") return false;
  return (
    typeof (value as Partial<PluginSettings>)
      .changelogProjectUrl === "string"
  );
}
