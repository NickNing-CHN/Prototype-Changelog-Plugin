import {
  SCHEMA_VERSION,
  type BindingRecord,
  type PageUpdateLogBindingRecord,
  type PluginSettings,
  type WecomRobot,
} from "./types";
import { DEFAULT_WECOM_ROBOT_NAME } from "./constants";

export const CONFIG_BACKUP_KIND =
  "prototype-changelog-config" as const;
export const CONFIG_BACKUP_VERSION = 2 as const;
export const CONFIG_BACKUP_MAX_BYTES = 512 * 1024;

export interface PluginConfigBackup {
  kind: typeof CONFIG_BACKUP_KIND;
  version: typeof CONFIG_BACKUP_VERSION;
  exportedAt: string;
  pluginId: string;
  settings: PluginSettings;
  wecomRobots: WecomRobot[];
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
  const backup = value as Record<string, unknown>;
  if (backup.kind !== CONFIG_BACKUP_KIND) {
    return { ok: false, error: "这不是 Prototype Changelog 配置文件" };
  }
  if (backup.version !== 1 && backup.version !== CONFIG_BACKUP_VERSION) {
    return {
      ok: false,
      error: `暂不支持此配置文件版本：${String(backup.version)}`,
    };
  }
  if (!hasValidCommonBackupFields(backup)) {
    return { ok: false, error: "配置文件内容不完整或已损坏" };
  }

  const wecomRobots =
    backup.version === 1
      ? legacyWebhookRobots(backup.wecomWebhook)
      : Array.isArray(backup.wecomRobots) &&
          backup.wecomRobots.every(isWecomRobot)
        ? backup.wecomRobots
        : undefined;
  if (!wecomRobots) {
    return { ok: false, error: "配置文件内容不完整或已损坏" };
  }

  return {
    ok: true,
    backup: {
      kind: CONFIG_BACKUP_KIND,
      version: CONFIG_BACKUP_VERSION,
      exportedAt: backup.exportedAt as string,
      pluginId: backup.pluginId as string,
      settings: backup.settings as PluginSettings,
      wecomRobots,
      bindingIndex: backup.bindingIndex as BindingRecord[],
      projectUpdateLogBinding:
        backup.projectUpdateLogBinding as
          | PageUpdateLogBindingRecord
          | undefined,
      pageUpdateLogBindings:
        backup.pageUpdateLogBindings as PageUpdateLogBindingRecord[],
    },
  };
}

function hasValidCommonBackupFields(
  backup: Record<string, unknown>,
): boolean {
  return (
    typeof backup.exportedAt === "string" &&
    typeof backup.pluginId === "string" &&
    isPluginSettings(backup.settings) &&
    Array.isArray(backup.bindingIndex) &&
    backup.bindingIndex.every(isBindingRecord) &&
    Array.isArray(backup.pageUpdateLogBindings) &&
    backup.pageUpdateLogBindings.every(isPageUpdateLogBindingRecord) &&
    (backup.projectUpdateLogBinding === undefined ||
      isPageUpdateLogBindingRecord(
        backup.projectUpdateLogBinding,
      ))
  );
}

function legacyWebhookRobots(value: unknown): WecomRobot[] | undefined {
  if (typeof value !== "string") return undefined;
  const webhookUrl = value.trim();
  return webhookUrl
    ? [
        {
          id: "legacy-default-robot",
          name: DEFAULT_WECOM_ROBOT_NAME,
          webhookUrl,
        },
      ]
    : [];
}

function isWecomRobot(value: unknown): value is WecomRobot {
  if (!value || typeof value !== "object") return false;
  const robot = value as Partial<WecomRobot>;
  return (
    typeof robot.id === "string" &&
    typeof robot.name === "string" &&
    typeof robot.webhookUrl === "string"
  );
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
