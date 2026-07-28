import {
  CLIENT_STORAGE_KEYS,
  PLUGIN_DATA_KEYS,
} from "../shared/constants";
import {
  SCHEMA_VERSION,
  type ArchiveForm,
  type ArchiveOwnerNode,
  type BindingCandidate,
  type BindingRecord,
  type LogNamePreference,
  type ParsedTarget,
  type PluginSettings,
  type TempRecord,
  type WecomRobot,
} from "../shared/types";
import { isBindingRecord } from "../shared/config-backup";
import { normalizeWecomRobots } from "../shared/wecom-robots";
import {
  dedupeByTargetUrl,
  emptyForm,
  emptySettings,
  makeArchiveKey,
  removeFigmaNodeTarget,
  safeJsonParse,
} from "../shared/utils";

export async function loadSettings(): Promise<PluginSettings> {
  return normalizeSettings(
    safeJsonParse<unknown>(
      figma.root.getPluginData(PLUGIN_DATA_KEYS.settings),
    ),
  );
}

export async function saveSettings(
  settings: PluginSettings,
): Promise<void> {
  figma.root.setPluginData(
    PLUGIN_DATA_KEYS.settings,
    JSON.stringify(normalizeSettings(settings)),
  );
}

export async function loadWecomRobots(): Promise<WecomRobot[]> {
  const stored = normalizeWecomRobots(
    readStoredWecomRobots(
      await figma.clientStorage.getAsync(
        CLIENT_STORAGE_KEYS.wecomRobots,
      ),
    ),
  );
  if (stored.length > 0) return stored;

  const legacy = await figma.clientStorage.getAsync(
    CLIENT_STORAGE_KEYS.wecomWebhook,
  );
  const webhookUrl =
    typeof legacy === "string" ? legacy.trim() : "";
  if (!webhookUrl) return [];

  const migrated: WecomRobot[] = [
    {
      id: `robot-${makeArchiveKey()}`,
      name: "默认群机器人",
      webhookUrl,
    },
  ];
  await saveWecomRobots(migrated);
  return migrated;
}

export async function saveWecomRobots(
  robots: WecomRobot[],
): Promise<void> {
  await figma.clientStorage.setAsync(
    CLIENT_STORAGE_KEYS.wecomRobots,
    normalizeWecomRobots(robots),
  );
  await figma.clientStorage.deleteAsync(
    CLIENT_STORAGE_KEYS.wecomWebhook,
  );
}

export async function getFileIdentity(): Promise<string> {
  const existing = figma.root.getPluginData(PLUGIN_DATA_KEYS.fileIdentity);
  if (existing) return existing;

  const identity = `file-${makeArchiveKey()}`;
  figma.root.setPluginData(PLUGIN_DATA_KEYS.fileIdentity, identity);
  return identity;
}

export function getExactBinding(
  frame: ArchiveOwnerNode,
): BindingRecord | undefined {
  const binding = safeJsonParse<BindingRecord>(
    frame.getPluginData(PLUGIN_DATA_KEYS.binding),
  );
  if (!isBindingRecord(binding)) return undefined;

  return binding.sourceNodeId === frame.id ? binding : undefined;
}

export function readLogNamePreference(
  frame: ArchiveOwnerNode,
): LogNamePreference {
  const value = safeJsonParse<unknown>(
    frame.getPluginData(PLUGIN_DATA_KEYS.logNamePreference),
  );
  if (!value || typeof value !== "object") {
    return { mode: "frame", customName: "" };
  }
  const preference = value as Partial<LogNamePreference>;
  return {
    mode: preference.mode === "custom" ? "custom" : "frame",
    customName:
      typeof preference.customName === "string"
        ? preference.customName
        : "",
  };
}

export function saveLogNamePreference(
  frame: ArchiveOwnerNode,
  form: ArchiveForm,
): void {
  const preference: LogNamePreference = {
    mode: form.logNameMode === "custom" ? "custom" : "frame",
    customName: form.customLogName,
  };
  frame.setPluginData(
    PLUGIN_DATA_KEYS.logNamePreference,
    JSON.stringify(preference),
  );
}

export function getBindingIndex(): BindingRecord[] {
  const parsed = safeJsonParse<unknown>(
    figma.root.getPluginData(PLUGIN_DATA_KEYS.bindingIndex),
  );
  if (!Array.isArray(parsed)) return [];
  return parsed.filter(isBindingRecord);
}

export function mergeBindingIndex(
  importedRecords: BindingRecord[],
): number {
  const merged = importedRecords.reduce(
    (records, record) => upsertBinding(records, record),
    getBindingIndex(),
  );
  figma.root.setPluginData(
    PLUGIN_DATA_KEYS.bindingIndex,
    JSON.stringify(merged),
  );
  return importedRecords.length;
}

export function getSameNameCandidates(
  frame: ArchiveOwnerNode,
): BindingCandidate[] {
  const matches = getBindingIndex()
    .filter((record) => record.sourceFrameName === frame.name)
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
    .map((record) => ({ ...record, isExact: false as const }));

  return dedupeByTargetUrl(matches);
}

export async function saveBinding(
  frame: ArchiveOwnerNode,
  target: ParsedTarget,
  previous?: BindingRecord,
): Promise<BindingRecord> {
  const now = new Date().toISOString();
  const sourceFileIdentity = await getFileIdentity();
  const record: BindingRecord = {
    schemaVersion: SCHEMA_VERSION,
    archiveKey: previous?.archiveKey ?? makeArchiveKey(),
    sourceFileIdentity,
    sourceNodeId: frame.id,
    sourceFrameName: frame.name,
    targetUrl: target.url,
    targetFileKey: target.fileKey,
    targetNodeId: target.nodeId,
    targetFileName: target.fileName,
    createdAt: previous?.createdAt ?? now,
    updatedAt: now,
  };

  const previousFrameValue = frame.getPluginData(PLUGIN_DATA_KEYS.binding);
  const previousIndexValue = figma.root.getPluginData(
    PLUGIN_DATA_KEYS.bindingIndex,
  );
  const nextIndex = upsertBinding(getBindingIndex(), record);

  try {
    frame.setPluginData(PLUGIN_DATA_KEYS.binding, JSON.stringify(record));
    figma.root.setPluginData(
      PLUGIN_DATA_KEYS.bindingIndex,
      JSON.stringify(nextIndex),
    );
  } catch (error) {
    frame.setPluginData(PLUGIN_DATA_KEYS.binding, previousFrameValue);
    figma.root.setPluginData(
      PLUGIN_DATA_KEYS.bindingIndex,
      previousIndexValue,
    );
    throw error;
  }

  return record;
}

export async function bindFromCandidate(
  frame: ArchiveOwnerNode,
  candidate: BindingRecord,
): Promise<BindingRecord> {
  const target: ParsedTarget = {
    url: candidate.targetUrl,
    fileKey: candidate.targetFileKey,
    nodeId: candidate.targetNodeId,
    fileName: candidate.targetFileName,
    kind: candidate.targetNodeId ? "node" : "file",
  };
  return saveBinding(frame, target);
}

export function clearBinding(frame: ArchiveOwnerNode): void {
  frame.setPluginData(PLUGIN_DATA_KEYS.binding, "");
}

export function markPendingTargetBinding(
  frame: ArchiveOwnerNode,
): void {
  figma.root.setPluginData(
    PLUGIN_DATA_KEYS.pendingTargetBinding,
    frame.id,
  );
}

export function getPendingTargetBindingFrameId(): string | undefined {
  return (
    figma.root
      .getPluginData(PLUGIN_DATA_KEYS.pendingTargetBinding)
      .trim() || undefined
  );
}

export function clearPendingTargetBinding(frameId?: string): void {
  const pendingFrameId = getPendingTargetBindingFrameId();
  if (frameId && pendingFrameId !== frameId) return;
  figma.root.setPluginData(PLUGIN_DATA_KEYS.pendingTargetBinding, "");
}

export async function loadSharedDraft(
  fileIdentity: string,
): Promise<ArchiveForm> {
  const value = await figma.clientStorage.getAsync(
    sharedDraftKey(fileIdentity),
  );
  return normalizeArchiveForm(value);
}

export async function saveSharedDraft(
  fileIdentity: string,
  form: ArchiveForm,
): Promise<void> {
  await figma.clientStorage.setAsync(
    sharedDraftKey(fileIdentity),
    form,
  );
}

export function readTempRecord(node: SceneNode): TempRecord | undefined {
  const record = safeJsonParse<TempRecord>(
    node.getPluginData(PLUGIN_DATA_KEYS.temp),
  );
  if (
    !record ||
    record.schemaVersion !== SCHEMA_VERSION ||
    typeof record.sourceFileIdentity !== "string"
  ) {
    return undefined;
  }
  return {
    ...record,
    nodeId: node.id,
    contentNodeId: record.contentNodeId ?? record.sourceNodeId,
    contentNodeName: record.contentNodeName ?? record.sourceFrameName,
  };
}

export function writeTempRecord(
  node: SceneNode,
  record: Omit<TempRecord, "nodeId">,
): TempRecord {
  const stored = { ...record, nodeId: node.id };
  const serialized = JSON.stringify(stored);
  node.setPluginData(PLUGIN_DATA_KEYS.temp, serialized);
  figma.root.setPluginData(PLUGIN_DATA_KEYS.tempIndex, serialized);
  return stored;
}

export async function findRecoverableTemp(
  sourceFileIdentity: string,
): Promise<TempRecord | undefined> {
  const indexed = safeJsonParse<TempRecord>(
    figma.root.getPluginData(PLUGIN_DATA_KEYS.tempIndex),
  );
  if (
    !indexed ||
    indexed.schemaVersion !== SCHEMA_VERSION ||
    indexed.sourceFileIdentity !== sourceFileIdentity ||
    !indexed.nodeId
  ) {
    return undefined;
  }

  const node = await figma.getNodeByIdAsync(indexed.nodeId);
  if (!isSceneNode(node)) {
    clearTempIndex(indexed.nodeId);
    return undefined;
  }

  const record = readTempRecord(node);
  if (!record || record.sourceFileIdentity !== sourceFileIdentity) {
    clearTempIndex(indexed.nodeId);
    return undefined;
  }
  return record;
}

export function clearTempIndex(nodeId?: string): void {
  if (nodeId) {
    const indexed = safeJsonParse<TempRecord>(
      figma.root.getPluginData(PLUGIN_DATA_KEYS.tempIndex),
    );
    if (indexed?.nodeId !== nodeId) return;
  }
  figma.root.setPluginData(PLUGIN_DATA_KEYS.tempIndex, "");
}

function upsertBinding(
  records: BindingRecord[],
  next: BindingRecord,
): BindingRecord[] {
  return [
    next,
    ...records.filter(
      (record) =>
        record.archiveKey !== next.archiveKey &&
        record.sourceNodeId !== next.sourceNodeId,
    ),
  ];
}

function isArchiveForm(value: unknown): value is ArchiveForm {
  if (!value || typeof value !== "object") return false;
  const form = value as Partial<ArchiveForm>;
  return (
    typeof form.bodyText === "string" &&
    typeof form.linkTitle === "string" &&
    typeof form.linkUrl === "string"
  );
}

function normalizeArchiveForm(value: unknown): ArchiveForm {
  if (!isArchiveForm(value)) return emptyForm();
  return {
    bodyText: value.bodyText,
    linkTitle: value.linkTitle,
    linkUrl: value.linkUrl,
    logNameMode:
      value.logNameMode === "custom" ? "custom" : "frame",
    customLogName:
      typeof value.customLogName === "string"
        ? value.customLogName
        : "",
    archiveMode: value.archiveMode === "image" ? "image" : "layer",
  };
}

function readStoredWecomRobots(value: unknown): WecomRobot[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(
      (item): item is WecomRobot =>
        Boolean(
          item &&
            typeof item === "object" &&
            typeof (item as Partial<WecomRobot>).id === "string" &&
            typeof (item as Partial<WecomRobot>).name === "string" &&
            typeof (item as Partial<WecomRobot>).webhookUrl ===
              "string",
        ),
    )
    .map((robot) => ({
      id: robot.id.trim(),
      name: robot.name.trim(),
      webhookUrl: robot.webhookUrl.trim(),
    }))
    .filter((robot) => robot.id && robot.webhookUrl);
}

function normalizeSettings(value: unknown): PluginSettings {
  if (!value || typeof value !== "object") return emptySettings();
  const settings = value as Partial<PluginSettings>;
  return {
    changelogProjectUrl:
      typeof settings.changelogProjectUrl === "string"
        ? removeFigmaNodeTarget(settings.changelogProjectUrl)
        : "",
  };
}

function sharedDraftKey(fileIdentity: string): string {
  return `${CLIENT_STORAGE_KEYS.draftPrefix}:${fileIdentity}:shared`;
}

function isSceneNode(node: BaseNode | null): node is SceneNode {
  return Boolean(node && "visible" in node && "remove" in node);
}
