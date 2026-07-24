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
  type ParsedTarget,
  type PluginSettings,
  type TempRecord,
} from "../shared/types";
import { isBindingRecord } from "../shared/config-backup";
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

export async function loadWecomWebhook(): Promise<string> {
  const value = await figma.clientStorage.getAsync(
    CLIENT_STORAGE_KEYS.wecomWebhook,
  );
  return typeof value === "string" ? value.trim() : "";
}

export async function saveWecomWebhook(
  webhookUrl: string,
): Promise<void> {
  await figma.clientStorage.setAsync(
    CLIENT_STORAGE_KEYS.wecomWebhook,
    webhookUrl.trim(),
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
  const previousFrameValue = frame.getPluginData(
    PLUGIN_DATA_KEYS.binding,
  );
  const previousIndexValue = figma.root.getPluginData(
    PLUGIN_DATA_KEYS.bindingIndex,
  );
  const nextIndex = getBindingIndex().filter(
    (record) => record.sourceNodeId !== frame.id,
  );
  try {
    frame.setPluginData(PLUGIN_DATA_KEYS.binding, "");
    figma.root.setPluginData(
      PLUGIN_DATA_KEYS.bindingIndex,
      JSON.stringify(nextIndex),
    );
  } catch (error) {
    frame.setPluginData(
      PLUGIN_DATA_KEYS.binding,
      previousFrameValue,
    );
    figma.root.setPluginData(
      PLUGIN_DATA_KEYS.bindingIndex,
      previousIndexValue,
    );
    throw error;
  }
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

export async function loadDraft(
  fileIdentity: string,
  nodeId: string,
): Promise<ArchiveForm> {
  const value = await figma.clientStorage.getAsync(draftKey(fileIdentity, nodeId));
  return normalizeArchiveForm(value);
}

export async function saveDraft(
  fileIdentity: string,
  nodeId: string,
  form: ArchiveForm,
): Promise<void> {
  await figma.clientStorage.setAsync(draftKey(fileIdentity, nodeId), form);
}

export async function clearDraft(
  fileIdentity: string,
  nodeId: string,
): Promise<void> {
  await figma.clientStorage.deleteAsync(draftKey(fileIdentity, nodeId));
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

export async function clearSharedDraft(
  fileIdentity: string,
): Promise<void> {
  await figma.clientStorage.deleteAsync(sharedDraftKey(fileIdentity));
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
  };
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

function draftKey(fileIdentity: string, nodeId: string): string {
  return `${CLIENT_STORAGE_KEYS.draftPrefix}:${fileIdentity}:${nodeId}`;
}

function sharedDraftKey(fileIdentity: string): string {
  return `${CLIENT_STORAGE_KEYS.draftPrefix}:${fileIdentity}:shared`;
}

function isSceneNode(node: BaseNode | null): node is SceneNode {
  return Boolean(node && "visible" in node && "remove" in node);
}
