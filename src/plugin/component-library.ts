import {
  CHANGELOG_COMPONENT_KEY,
  CHANGELOG_CONTAINER_COMPONENT_KEY,
  PAGE_UPDATE_LOG_COMPONENT_KEY,
  PAGE_UPDATE_LOG_DETAIL_COMPONENT_KEY,
  PLUGIN_DATA_KEYS,
} from "../shared/constants";

export type ComponentAssetId =
  | "changelog"
  | "changelog-container"
  | "page-update-log"
  | "page-update-log-detail";

export interface ComponentUpdateCheckResult {
  changedAssets: ComponentAssetId[];
  changedLabels: string[];
}

const ASSETS: Record<
  ComponentAssetId,
  { key: string; cacheKey: string; label: string }
> = {
  changelog: {
    key: CHANGELOG_COMPONENT_KEY,
    cacheKey: PLUGIN_DATA_KEYS.componentNodeId,
    label: "Change Log",
  },
  "changelog-container": {
    key: CHANGELOG_CONTAINER_COMPONENT_KEY,
    cacheKey: PLUGIN_DATA_KEYS.changelogContainerComponentNodeId,
    label: "Changelog 目录",
  },
  "page-update-log": {
    key: PAGE_UPDATE_LOG_COMPONENT_KEY,
    cacheKey: PLUGIN_DATA_KEYS.pageUpdateLogComponentNodeId,
    label: "Page Update Log",
  },
  "page-update-log-detail": {
    key: PAGE_UPDATE_LOG_DETAIL_COMPONENT_KEY,
    cacheKey: PLUGIN_DATA_KEYS.pageUpdateLogDetailComponentNodeId,
    label: "PageUpdateLogDetail",
  },
};

const ASSET_IDS = Object.keys(ASSETS) as ComponentAssetId[];
const FINGERPRINT_VERSION = "semantic-v2";
const VOLATILE_FINGERPRINT_FIELDS = new Set([
  "absoluteBoundingBox",
  "absoluteRenderBounds",
  "absoluteTransform",
  "boundVariables",
  "componentId",
  "componentSetId",
  "componentSets",
  "components",
  "destinationId",
  "editorType",
  "explicitVariableModes",
  "id",
  "lastModified",
  "linkAccess",
  "nodeId",
  "prototypeStartNodeID",
  "resolvedVariableModes",
  "role",
  "styles",
  "thumbnailUrl",
  "transitionNodeID",
  "version",
]);
let pendingComponents = new Map<ComponentAssetId, ComponentNode>();
let pendingFingerprints = new Map<ComponentAssetId, string>();
const componentLoadRequests = new Map<
  ComponentAssetId,
  Promise<ComponentNode>
>();

export async function getLibraryComponent(
  assetId: ComponentAssetId,
): Promise<ComponentNode> {
  const activeRequest = componentLoadRequests.get(assetId);
  if (activeRequest) return activeRequest;

  const request = loadLibraryComponent(assetId);
  componentLoadRequests.set(assetId, request);
  try {
    return await request;
  } finally {
    if (componentLoadRequests.get(assetId) === request) {
      componentLoadRequests.delete(assetId);
    }
  }
}

async function loadLibraryComponent(
  assetId: ComponentAssetId,
): Promise<ComponentNode> {
  const cached = await getCachedComponent(assetId);
  if (cached) return cached;

  const component = await importAsset(assetId);
  cacheComponent(assetId, component);
  return component;
}

export async function checkComponentUpdates(): Promise<ComponentUpdateCheckResult> {
  const storedFingerprints = readFingerprints();
  const baselines = new Map<ComponentAssetId, string | undefined>();

  await Promise.all(
    ASSET_IDS.map(async (assetId) => {
      const stored = storedFingerprints[assetId];
      if (stored && isCurrentFingerprint(stored)) {
        baselines.set(assetId, stored);
        return;
      }
      const cached = await getCachedComponent(assetId);
      baselines.set(
        assetId,
        cached ? await fingerprintComponent(cached) : undefined,
      );
    }),
  );

  const imported = await Promise.all(
    ASSET_IDS.map(async (assetId) => ({
      assetId,
      component: await importAsset(assetId),
    })),
  );
  const latest = await Promise.all(
    imported.map(async ({ assetId, component }) => ({
      assetId,
      component,
      fingerprint: await fingerprintComponent(component),
    })),
  );

  pendingComponents = new Map();
  pendingFingerprints = new Map();
  const changedAssets: ComponentAssetId[] = [];
  const nextFingerprints = { ...storedFingerprints };

  for (const item of latest) {
    const baseline = baselines.get(item.assetId);
    if (baseline && baseline !== item.fingerprint) {
      changedAssets.push(item.assetId);
      pendingComponents.set(item.assetId, item.component);
      pendingFingerprints.set(item.assetId, item.fingerprint);
      continue;
    }

    cacheComponent(item.assetId, item.component);
    nextFingerprints[item.assetId] = item.fingerprint;
  }

  writeFingerprints(nextFingerprints);
  writePendingAssets(changedAssets);
  return {
    changedAssets,
    changedLabels: changedAssets.map(
      (assetId) => ASSETS[assetId].label,
    ),
  };
}

export async function applyComponentUpdates(): Promise<string[]> {
  const pendingAssets = readPendingAssets();
  if (pendingAssets.length === 0) return [];

  const fingerprints = readFingerprints();
  const updatedLabels: string[] = [];
  for (const assetId of pendingAssets) {
    const component =
      pendingComponents.get(assetId) ?? (await importAsset(assetId));
    const fingerprint =
      pendingFingerprints.get(assetId) ??
      (await fingerprintComponent(component));
    cacheComponent(assetId, component);
    fingerprints[assetId] = fingerprint;
    updatedLabels.push(ASSETS[assetId].label);
  }

  writeFingerprints(fingerprints);
  writePendingAssets([]);
  pendingComponents.clear();
  pendingFingerprints.clear();
  return updatedLabels;
}

export function getPendingComponentUpdateLabels(): string[] {
  return readPendingAssets().map((assetId) => ASSETS[assetId].label);
}

async function getCachedComponent(
  assetId: ComponentAssetId,
): Promise<ComponentNode | undefined> {
  const asset = ASSETS[assetId];
  const nodeId = figma.root.getPluginData(asset.cacheKey);
  if (!nodeId) return undefined;

  const node = await figma.getNodeByIdAsync(nodeId);
  if (node?.type === "COMPONENT" && node.key === asset.key) {
    return node;
  }
  figma.root.setPluginData(asset.cacheKey, "");
  return undefined;
}

async function importAsset(
  assetId: ComponentAssetId,
): Promise<ComponentNode> {
  return figma.importComponentByKeyAsync(ASSETS[assetId].key);
}

function cacheComponent(
  assetId: ComponentAssetId,
  component: ComponentNode,
): void {
  figma.root.setPluginData(ASSETS[assetId].cacheKey, component.id);
}

async function fingerprintComponent(
  component: ComponentNode,
): Promise<string> {
  const exported = await component.exportAsync({
    format: "JSON_REST_V1",
  });
  const serialized = JSON.stringify(
    normalizeFingerprintValue(exported),
  );
  let first = 2166136261;
  let second = 5381;
  for (let index = 0; index < serialized.length; index += 1) {
    const code = serialized.charCodeAt(index);
    first = Math.imul(first ^ code, 16777619);
    second = Math.imul(second, 33) ^ code;
  }
  return `${FINGERPRINT_VERSION}:${serialized.length}:${(first >>> 0).toString(16)}:${(second >>> 0).toString(16)}`;
}

function isCurrentFingerprint(value: string): boolean {
  return value.startsWith(`${FINGERPRINT_VERSION}:`);
}

function normalizeFingerprintValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(normalizeFingerprintValue);
  }
  if (!value || typeof value !== "object") return value;

  const normalized: Record<string, unknown> = {};
  const source = value as Record<string, unknown>;
  for (const key of Object.keys(source).sort()) {
    if (isVolatileFingerprintField(key)) continue;
    normalized[key] = normalizeFingerprintValue(source[key]);
  }
  return normalized;
}

function isVolatileFingerprintField(key: string): boolean {
  return (
    VOLATILE_FINGERPRINT_FIELDS.has(key) ||
    /(?:Id|ID|Ids|IDs)$/.test(key)
  );
}

function readFingerprints(): Partial<Record<ComponentAssetId, string>> {
  const value = figma.root.getPluginData(
    PLUGIN_DATA_KEYS.componentFingerprints,
  );
  if (!value) return {};
  try {
    const parsed = JSON.parse(value) as Record<string, unknown>;
    const result: Partial<Record<ComponentAssetId, string>> = {};
    for (const assetId of ASSET_IDS) {
      if (typeof parsed[assetId] === "string") {
        result[assetId] = parsed[assetId];
      }
    }
    return result;
  } catch {
    return {};
  }
}

function writeFingerprints(
  fingerprints: Partial<Record<ComponentAssetId, string>>,
): void {
  figma.root.setPluginData(
    PLUGIN_DATA_KEYS.componentFingerprints,
    JSON.stringify(fingerprints),
  );
}

function readPendingAssets(): ComponentAssetId[] {
  const value = figma.root.getPluginData(
    PLUGIN_DATA_KEYS.pendingComponentUpdates,
  );
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (value): value is ComponentAssetId =>
        typeof value === "string" &&
        Object.prototype.hasOwnProperty.call(ASSETS, value),
    );
  } catch {
    return [];
  }
}

function writePendingAssets(assetIds: ComponentAssetId[]): void {
  figma.root.setPluginData(
    PLUGIN_DATA_KEYS.pendingComponentUpdates,
    assetIds.length > 0 ? JSON.stringify(assetIds) : "",
  );
}
