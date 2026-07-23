"use strict";
(() => {
  // src/shared/utils.ts
  var FIGMA_HOSTS = /* @__PURE__ */ new Set(["figma.com", "www.figma.com"]);
  var SUPPORTED_FIGMA_FILE_TYPES = /* @__PURE__ */ new Set(["design", "file", "proto"]);
  function emptyForm() {
    return {
      bodyText: "",
      linkTitle: "",
      linkUrl: ""
    };
  }
  function validateForm(form) {
    const errors = {};
    const body = form.bodyText.trim();
    const title = form.linkTitle.trim();
    const url = form.linkUrl.trim();
    if (!body) {
      errors.bodyText = "\u8BF7\u8F93\u5165\u672C\u6B21\u66F4\u65B0\u5185\u5BB9";
    }
    if (title && !url) {
      errors.linkUrl = "\u586B\u5199\u94FE\u63A5\u6807\u9898\u540E\uFF0C\u4E5F\u9700\u8981\u586B\u5199\u5730\u5740";
    } else if (!title && url) {
      errors.linkTitle = "\u586B\u5199\u94FE\u63A5\u5730\u5740\u540E\uFF0C\u4E5F\u9700\u8981\u586B\u5199\u6807\u9898";
    }
    if (url && !isHttpUrl(url)) {
      errors.linkUrl = "\u8BF7\u8F93\u5165\u4EE5 http:// \u6216 https:// \u5F00\u5934\u7684\u6709\u6548\u5730\u5740";
    }
    return errors;
  }
  function hasFormErrors(errors) {
    return Object.keys(errors).length > 0;
  }
  function parseFigmaTargetUrl(input) {
    const result = parseFigmaTargetUrlDetailed(input);
    return result.ok ? result.target : void 0;
  }
  function parseFigmaTargetUrlDetailed(input) {
    const normalizedInput = normalizeFigmaTargetInput(input);
    if (!normalizedInput) {
      return { ok: false, error: "\u8BF7\u7C98\u8D34 Figma Change Log \u76EE\u6807\u94FE\u63A5" };
    }
    const urlParts = normalizedInput.match(
      /^([a-z][a-z\d+.-]*):\/\/([^/?#]+)(\/[^?#]*)?(?:\?([^#]*))?(?:#.*)?$/i
    );
    if (!urlParts) {
      return {
        ok: false,
        error: "\u65E0\u6CD5\u8BC6\u522B\u94FE\u63A5\u683C\u5F0F\uFF0C\u8BF7\u91CD\u65B0\u590D\u5236 Figma \u94FE\u63A5"
      };
    }
    const protocol = urlParts[1]?.toLowerCase();
    const hostname = urlParts[2]?.toLowerCase();
    const pathname = urlParts[3] ?? "/";
    const query = urlParts[4] ?? "";
    if (!protocol || !["http", "https"].includes(protocol) || !hostname || !FIGMA_HOSTS.has(hostname)) {
      return {
        ok: false,
        error: "\u76EE\u6807\u5FC5\u987B\u662F figma.com \u7684\u6587\u4EF6\u94FE\u63A5"
      };
    }
    const parts = pathname.split("/").filter(Boolean);
    const fileType = parts[0]?.toLowerCase();
    if (!fileType || !SUPPORTED_FIGMA_FILE_TYPES.has(fileType)) {
      return {
        ok: false,
        error: "\u8BF7\u9009\u62E9 Figma Design \u6587\u4EF6\u94FE\u63A5\uFF0C\u4E0D\u652F\u6301 FigJam\u3001Slides \u6216\u793E\u533A\u9875\u9762"
      };
    }
    if (!parts[1]) {
      return {
        ok: false,
        error: "\u94FE\u63A5\u4E2D\u7F3A\u5C11 Figma file key\uFF0C\u8BF7\u91CD\u65B0\u590D\u5236\u6587\u4EF6\u94FE\u63A5"
      };
    }
    const fileKey = parts[1];
    const fileName = safeDecodeURIComponent(
      parts.length >= 3 ? parts.at(-1) ?? "Figma Design" : "Figma Design"
    );
    const rawNodeId = (readQueryParameter(query, "node-id") ?? readQueryParameter(query, "node_id"))?.trim();
    const nodeId = rawNodeId ? normalizeNodeId(rawNodeId) : void 0;
    const kind = nodeId ? inferTargetKind(nodeId) : "file";
    const normalizedPathname = fileType === "proto" ? pathname.replace(/^\/proto(?=\/)/i, "/design") : pathname;
    const normalizedUrl = `https://${hostname}${normalizedPathname}${query ? `?${query}` : ""}`;
    return {
      ok: true,
      target: {
        url: normalizedUrl,
        fileKey,
        nodeId,
        fileName,
        kind
      }
    };
  }
  function normalizeNodeId(value) {
    return value.replaceAll("-", ":");
  }
  function formatLocalDateTime(date = /* @__PURE__ */ new Date()) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    const hours = String(date.getHours()).padStart(2, "0");
    const minutes = String(date.getMinutes()).padStart(2, "0");
    const seconds = String(date.getSeconds()).padStart(2, "0");
    return `${year}/${month}/${day} ${hours}:${minutes}:${seconds}`;
  }
  function replaceFigmaTargetNodeId(targetUrl, nodeId) {
    const normalizedNodeId = nodeId.replaceAll(":", "-");
    const nodeParameter = /([?&])node(?:-|_)id=[^&#]*/i;
    if (nodeParameter.test(targetUrl)) {
      return targetUrl.replace(
        nodeParameter,
        `$1node-id=${normalizedNodeId}`
      );
    }
    const separator = targetUrl.includes("?") ? "&" : "?";
    return `${targetUrl}${separator}node-id=${normalizedNodeId}`;
  }
  function propertyDisplayName(propertyName) {
    const marker = propertyName.lastIndexOf("#");
    return marker === -1 ? propertyName : propertyName.slice(0, marker);
  }
  function makeArchiveKey() {
    const cryptoApi = globalThis.crypto;
    if (cryptoApi && "randomUUID" in cryptoApi) {
      return cryptoApi.randomUUID();
    }
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  }
  function safeJsonParse(value) {
    if (!value) return void 0;
    try {
      return JSON.parse(value);
    } catch {
      return void 0;
    }
  }
  function dedupeByTargetUrl(records) {
    const seen = /* @__PURE__ */ new Set();
    return records.filter((record) => {
      if (seen.has(record.targetUrl)) return false;
      seen.add(record.targetUrl);
      return true;
    });
  }
  function isSupportedFrameAncestorPath(types) {
    if (types.length === 0 || types.at(-1) !== "PAGE") return false;
    return types.slice(0, -1).every((type) => type === "SECTION");
  }
  function findArchiveOwnerFrameIndex(types) {
    return types.findIndex(
      (type, index) => type === "FRAME" && isSupportedFrameAncestorPath(types.slice(index + 1))
    );
  }
  function isHttpUrl(input) {
    const value = input.trim();
    return /^https?:\/\/[^/?#\s]+(?:[/?#]\S*)?$/i.test(value);
  }
  function normalizeFigmaTargetInput(input) {
    let value = input.trim();
    if (!value) return "";
    if (/^(?:www\.)?figma\.com\//i.test(value)) {
      value = `https://${value}`;
    }
    return value;
  }
  function safeDecodeURIComponent(value) {
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  }
  function readQueryParameter(query, requestedName) {
    for (const entry of query.split("&")) {
      if (!entry) continue;
      const separator = entry.indexOf("=");
      const rawName = separator === -1 ? entry : entry.slice(0, separator);
      const rawValue = separator === -1 ? "" : entry.slice(separator + 1);
      if (safeDecodeURIComponent(rawName) === requestedName) {
        return safeDecodeURIComponent(rawValue.replaceAll("+", " "));
      }
    }
    return void 0;
  }
  function inferTargetKind(nodeId) {
    return nodeId.startsWith("0:") ? "page" : "node";
  }

  // src/shared/constants.ts
  var CHANGELOG_COMPONENT_KEY = "5066326dbc9ea07d30434abe6436382729ad5f99";
  var PAGE_UPDATE_LOG_COMPONENT_KEY = "1f0ba794b3e3695f9cd998d953df5d52a7d12c4d";
  var PAGE_UPDATE_LOG_DETAIL_COMPONENT_KEY = "abd5613cc8bb31fb0254f58bbd78636b0369628f";
  var PLUGIN_DATA_KEYS = {
    binding: "prototypeChangelog.binding.v1",
    bindingIndex: "prototypeChangelog.bindingIndex.v1",
    fileIdentity: "prototypeChangelog.fileIdentity.v1",
    componentNodeId: "prototypeChangelog.componentNodeId.v1",
    pageUpdateLogBinding: "prototypeChangelog.pageUpdateLogBinding.v1",
    pageUpdateLogDetailComponentNodeId: "prototypeChangelog.pageUpdateLogDetailComponentNodeId.v1",
    pageUpdateLogDetailRecord: "prototypeChangelog.pageUpdateLogDetailRecord.v1",
    temp: "prototypeChangelog.temp.v1",
    tempIndex: "prototypeChangelog.tempIndex.v1"
  };
  var CLIENT_STORAGE_KEYS = {
    draftPrefix: "prototypeChangelog.draft.v1"
  };
  var LAYER_NAMES = {
    changelog: "changelog",
    number: "Number",
    body: "Body text",
    date: "date",
    linkContainer: "Link",
    linkText: "Text",
    slot: "Protpype Container",
    pageUpdateLog: "Page Update Log",
    pageUpdateLogSlot: "Slot",
    pageUpdateLogDetail: "PageUpdateLogDetail",
    pageUpdateFrameName: "Frame Name",
    pageUpdateDate: "date",
    pageUpdateBody: "Body text",
    pageUpdateReferenceContainer: "Changelog Link",
    pageUpdateReferenceText: "link",
    pageUpdateChangelogLink: "Changelog Link"
  };
  var COMPONENT_PROPERTY_NAMES = {
    showReference: "Show reference",
    latest: "Latest",
    prototypeSlot: "Protpype Container"
  };

  // src/shared/types.ts
  var SCHEMA_VERSION = "1";

  // src/plugin/freeze.ts
  var TEXT_VARIABLE_FIELDS = [
    "fontFamily",
    "fontSize",
    "fontStyle",
    "fontWeight",
    "letterSpacing",
    "lineHeight",
    "paragraphSpacing",
    "paragraphIndent"
  ];
  var COMPOSITE_VARIABLE_FIELDS = /* @__PURE__ */ new Set([
    "fills",
    "strokes",
    "effects",
    "layoutGrids",
    "componentProperties",
    "textRangeFills",
    ...TEXT_VARIABLE_FIELDS
  ]);
  var MATERIALIZE_CONCURRENCY = 16;
  function materializeComponentNodes(root) {
    const normalizedRoot = materializeComponentNode(root);
    materializeNestedComponentNodes(normalizedRoot);
    return normalizedRoot;
  }
  async function freezePrototypeClone(root) {
    detachNestedInstances(root);
    materializeDetachedSlots(root);
    await loadFontsInTree(root, textNeedsFontLoad);
    const nodes = [
      root,
      ..."findAll" in root ? root.findAll((node) => node.type !== "INSTANCE") : []
    ];
    const failures = [];
    for (let start = 0; start < nodes.length; start += MATERIALIZE_CONCURRENCY) {
      const batch = nodes.slice(start, start + MATERIALIZE_CONCURRENCY);
      await Promise.all(
        batch.map(async (node) => {
          try {
            await materializeNode(node);
          } catch (error) {
            failures.push(`${node.name}: ${errorMessage(error)}`);
          }
        })
      );
    }
    if (failures.length > 0) {
      throw new Error(
        `\u4EE5\u4E0B\u56FE\u5C42\u65E0\u6CD5\u5B8C\u6210\u6837\u5F0F\u6216\u53D8\u91CF\u51BB\u7ED3\uFF1A${failures.slice(0, 5).join("\uFF1B")}`
      );
    }
  }
  function materializeNestedComponentNodes(container) {
    if (!hasChildren(container) || container.type === "INSTANCE") return;
    for (const originalChild of [...container.children]) {
      const child = materializeComponentNode(originalChild);
      materializeNestedComponentNodes(child);
    }
  }
  function materializeComponentNode(node) {
    if (node.type !== "COMPONENT" && node.type !== "COMPONENT_SET") {
      return node;
    }
    const parent = node.parent;
    if (!parent || !("children" in parent)) {
      throw new Error(`\u65E0\u6CD5\u5B9E\u4F53\u5316\u7EC4\u4EF6\u4E3B\u8282\u70B9\u201C${node.name}\u201D`);
    }
    const index = parent.children.indexOf(node);
    if (index < 0) {
      throw new Error(`\u65E0\u6CD5\u786E\u5B9A\u7EC4\u4EF6\u4E3B\u8282\u70B9\u201C${node.name}\u201D\u7684\u4F4D\u7F6E`);
    }
    const sourceComponent = node.type === "COMPONENT" ? node : node.defaultVariant;
    const instance = sourceComponent.createInstance();
    const frame = instance.detachInstance();
    frame.name = node.name;
    parent.insertChild(index, frame);
    copyPlacement(node, frame);
    node.remove();
    return frame;
  }
  function copyPlacement(source, target) {
    try {
      target.layoutPositioning = source.layoutPositioning;
      target.layoutAlign = source.layoutAlign;
      target.layoutGrow = source.layoutGrow;
    } catch {
    }
    try {
      target.constraints = source.constraints;
      target.rotation = source.rotation;
      target.x = source.x;
      target.y = source.y;
    } catch {
    }
  }
  async function loadFontsInTree(root, shouldLoad = () => true) {
    const textNodes = collectTextNodes(root).filter(shouldLoad);
    const fonts = /* @__PURE__ */ new Map();
    for (const text of textNodes) {
      const names = text.characters.length > 0 ? text.getRangeAllFontNames(0, text.characters.length) : text.fontName === figma.mixed ? [] : [text.fontName];
      for (const font of names) {
        fonts.set(`${font.family}\0${font.style}`, font);
      }
    }
    await Promise.all([...fonts.values()].map((font) => figma.loadFontAsync(font)));
  }
  async function materializeNode(node) {
    await clearStyles(node);
    unbindScalarVariables(node);
    await materializePaints(node);
    materializeEffects(node);
    materializeLayoutGrids(node);
    if (node.type === "TEXT") {
      await unbindTextRanges(node);
    }
  }
  function detachNestedInstances(root) {
    if (hasChildren(root)) {
      detachInstancesInContainer(root);
    }
  }
  function materializeDetachedSlots(root) {
    if (!hasChildren(root)) return;
    const slots = root.findAllWithCriteria({ types: ["SLOT"] });
    for (const slot of slots.reverse()) {
      const parent = slot.parent;
      if (!parent || !("children" in parent)) continue;
      const index = parent.children.indexOf(slot);
      if (index < 0) continue;
      const frame = slot.clone();
      frame.name = slot.name;
      parent.insertChild(index, frame);
      slot.remove();
    }
  }
  function detachInstancesInContainer(container) {
    for (const originalChild of [...container.children]) {
      const child = originalChild.type === "INSTANCE" ? originalChild.detachInstance() : originalChild;
      if (hasChildren(child)) {
        detachInstancesInContainer(child);
      }
    }
  }
  async function clearStyles(node) {
    if (node.type === "TEXT") {
      const end = node.characters.length;
      if (end > 0) {
        const textStyleId = node.getRangeTextStyleId(0, end);
        if (textStyleId === figma.mixed || textStyleId) {
          await node.setRangeTextStyleIdAsync(0, end, "");
        }
        const fillStyleId = node.getRangeFillStyleId(0, end);
        if (fillStyleId === figma.mixed || fillStyleId) {
          await node.setRangeFillStyleIdAsync(0, end, "");
        }
      }
    } else if ("fillStyleId" in node && typeof node.fillStyleId === "string" && node.fillStyleId) {
      await node.setFillStyleIdAsync("");
    }
    if ("strokeStyleId" in node && typeof node.strokeStyleId === "string" && node.strokeStyleId) {
      await node.setStrokeStyleIdAsync("");
    }
    if ("effectStyleId" in node && node.effectStyleId) {
      await node.setEffectStyleIdAsync("");
    }
    if ("gridStyleId" in node && node.gridStyleId) {
      await node.setGridStyleIdAsync("");
    }
  }
  function unbindScalarVariables(node) {
    const bindings = node.boundVariables;
    if (!bindings) return;
    const currentValues = /* @__PURE__ */ new Map();
    for (const key of Object.keys(bindings)) {
      if (COMPOSITE_VARIABLE_FIELDS.has(key)) continue;
      const value = bindings[key];
      if (value && !Array.isArray(value)) {
        const field = key;
        currentValues.set(
          field,
          node[field]
        );
        node.setBoundVariable(field, null);
      }
    }
    for (const [field, value] of currentValues) {
      if (field === "width" || field === "height") continue;
      node[field] = value;
    }
    if ((currentValues.has("width") || currentValues.has("height")) && "resizeWithoutConstraints" in node) {
      const width = currentValues.get("width");
      const height = currentValues.get("height");
      node.resizeWithoutConstraints(
        typeof width === "number" ? width : node.width,
        typeof height === "number" ? height : node.height
      );
    }
  }
  async function materializePaints(node) {
    if ("fills" in node) {
      if (node.type === "TEXT") {
        await materializeTextFills(node);
      } else if (node.fills !== figma.mixed && containsBindings(node.fills)) {
        await node.setFillsAsync(stripBindings(node.fills));
      }
    }
    if ("strokes" in node && containsBindings(node.strokes)) {
      await node.setStrokesAsync(stripBindings(node.strokes));
    }
  }
  async function materializeTextFills(text) {
    const end = text.characters.length;
    if (end === 0) return;
    const segments = text.getStyledTextSegments(["fills"]);
    for (const segment of segments) {
      if (!containsBindings(segment.fills)) continue;
      text.setRangeFills(
        segment.start,
        segment.end,
        stripBindings(segment.fills)
      );
    }
  }
  function materializeEffects(node) {
    if ("effects" in node && containsBindings(node.effects)) {
      node.effects = stripBindings(node.effects);
    }
  }
  function materializeLayoutGrids(node) {
    if ("layoutGrids" in node && containsBindings(node.layoutGrids)) {
      node.layoutGrids = stripBindings(node.layoutGrids);
    }
  }
  async function unbindTextRanges(text) {
    const end = text.characters.length;
    if (end === 0 || !text.boundVariables) return;
    for (const field of TEXT_VARIABLE_FIELDS) {
      if (text.boundVariables[field]) {
        const values = captureTextRangeValues(text, field);
        text.setRangeBoundVariable(0, end, field, null);
        applyTextRangeValues(text, field, values);
      }
    }
  }
  function captureTextRangeValues(text, field) {
    const captured = [];
    for (let index = 0; index < text.characters.length; index += 1) {
      const value = getTextRangeValue(text, index, index + 1, field);
      if (value === figma.mixed) continue;
      const previous = captured.at(-1);
      if (previous && sameTextValue(previous.value, value)) {
        previous.end = index + 1;
      } else {
        captured.push({ start: index, end: index + 1, value });
      }
    }
    return captured;
  }
  function getTextRangeValue(text, start, end, field) {
    switch (field) {
      case "fontFamily":
      case "fontStyle":
      case "fontWeight":
        return text.getRangeFontName(start, end);
      case "fontSize":
        return text.getRangeFontSize(start, end);
      case "letterSpacing":
        return text.getRangeLetterSpacing(start, end);
      case "lineHeight":
        return text.getRangeLineHeight(start, end);
      case "paragraphSpacing":
        return text.getRangeParagraphSpacing(start, end);
      case "paragraphIndent":
        return text.getRangeParagraphIndent(start, end);
    }
  }
  function applyTextRangeValues(text, field, values) {
    for (const range of values) {
      switch (field) {
        case "fontFamily":
        case "fontStyle":
        case "fontWeight":
          text.setRangeFontName(
            range.start,
            range.end,
            range.value
          );
          break;
        case "fontSize":
          text.setRangeFontSize(
            range.start,
            range.end,
            range.value
          );
          break;
        case "letterSpacing":
          text.setRangeLetterSpacing(
            range.start,
            range.end,
            range.value
          );
          break;
        case "lineHeight":
          text.setRangeLineHeight(
            range.start,
            range.end,
            range.value
          );
          break;
        case "paragraphSpacing":
          text.setRangeParagraphSpacing(
            range.start,
            range.end,
            range.value
          );
          break;
        case "paragraphIndent":
          text.setRangeParagraphIndent(
            range.start,
            range.end,
            range.value
          );
          break;
      }
    }
  }
  function sameTextValue(left, right) {
    return JSON.stringify(left) === JSON.stringify(right);
  }
  function stripBindings(value) {
    return value.map((item) => stripBindingObject(item));
  }
  function containsBindings(value) {
    if (Array.isArray(value)) return value.some(containsBindings);
    if (!value || typeof value !== "object") return false;
    return Object.entries(value).some(([key, child]) => {
      if (key === "boundVariables") {
        return Boolean(
          child && typeof child === "object" && Object.keys(child).length > 0
        );
      }
      return containsBindings(child);
    });
  }
  function stripBindingObject(value) {
    if (Array.isArray(value)) {
      return value.map(stripBindingObject);
    }
    if (!value || typeof value !== "object") return value;
    const result = {};
    for (const [key, child] of Object.entries(value)) {
      if (key === "boundVariables") continue;
      result[key] = stripBindingObject(child);
    }
    return result;
  }
  function collectTextNodes(root) {
    const self = root.type === "TEXT" ? [root] : [];
    if (!("findAllWithCriteria" in root)) return self;
    return [...self, ...root.findAllWithCriteria({ types: ["TEXT"] })];
  }
  function textNeedsFontLoad(text) {
    if (text.characters.length === 0) return false;
    if (text.boundVariables && Object.keys(text.boundVariables).length > 0) {
      return true;
    }
    const end = text.characters.length;
    const textStyleId = text.getRangeTextStyleId(0, end);
    if (textStyleId === figma.mixed || Boolean(textStyleId)) return true;
    const fillStyleId = text.getRangeFillStyleId(0, end);
    return fillStyleId === figma.mixed || Boolean(fillStyleId);
  }
  function hasChildren(node) {
    return "children" in node;
  }
  function errorMessage(error) {
    return error instanceof Error ? error.message : String(error);
  }

  // src/plugin/persistence.ts
  async function getFileIdentity() {
    const existing = figma.root.getPluginData(PLUGIN_DATA_KEYS.fileIdentity);
    if (existing) return existing;
    const identity = `file-${makeArchiveKey()}`;
    figma.root.setPluginData(PLUGIN_DATA_KEYS.fileIdentity, identity);
    return identity;
  }
  function getExactBinding(frame) {
    const binding = safeJsonParse(
      frame.getPluginData(PLUGIN_DATA_KEYS.binding)
    );
    if (!isBindingRecord(binding)) return void 0;
    return binding.sourceNodeId === frame.id ? binding : void 0;
  }
  function getBindingIndex() {
    const parsed = safeJsonParse(
      figma.root.getPluginData(PLUGIN_DATA_KEYS.bindingIndex)
    );
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isBindingRecord);
  }
  function getSameNameCandidates(frame) {
    const matches = getBindingIndex().filter((record) => record.sourceFrameName === frame.name).sort((left, right) => right.updatedAt.localeCompare(left.updatedAt)).map((record) => ({ ...record, isExact: false }));
    return dedupeByTargetUrl(matches);
  }
  async function saveBinding(frame, target, previous) {
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const sourceFileIdentity = await getFileIdentity();
    const record = {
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
      updatedAt: now
    };
    const previousFrameValue = frame.getPluginData(PLUGIN_DATA_KEYS.binding);
    const previousIndexValue = figma.root.getPluginData(
      PLUGIN_DATA_KEYS.bindingIndex
    );
    const nextIndex = upsertBinding(getBindingIndex(), record);
    try {
      frame.setPluginData(PLUGIN_DATA_KEYS.binding, JSON.stringify(record));
      figma.root.setPluginData(
        PLUGIN_DATA_KEYS.bindingIndex,
        JSON.stringify(nextIndex)
      );
    } catch (error) {
      frame.setPluginData(PLUGIN_DATA_KEYS.binding, previousFrameValue);
      figma.root.setPluginData(
        PLUGIN_DATA_KEYS.bindingIndex,
        previousIndexValue
      );
      throw error;
    }
    return record;
  }
  async function bindFromCandidate(frame, candidate) {
    const target = {
      url: candidate.targetUrl,
      fileKey: candidate.targetFileKey,
      nodeId: candidate.targetNodeId,
      fileName: candidate.targetFileName,
      kind: candidate.targetNodeId ? "node" : "file"
    };
    return saveBinding(frame, target);
  }
  function clearBinding(frame) {
    frame.setPluginData(PLUGIN_DATA_KEYS.binding, "");
  }
  async function loadSharedDraft(fileIdentity) {
    const value = await figma.clientStorage.getAsync(
      sharedDraftKey(fileIdentity)
    );
    return normalizeArchiveForm(value);
  }
  async function saveSharedDraft(fileIdentity, form) {
    await figma.clientStorage.setAsync(
      sharedDraftKey(fileIdentity),
      form
    );
  }
  async function clearSharedDraft(fileIdentity) {
    await figma.clientStorage.deleteAsync(sharedDraftKey(fileIdentity));
  }
  function readTempRecord(node) {
    const record = safeJsonParse(
      node.getPluginData(PLUGIN_DATA_KEYS.temp)
    );
    if (!record || record.schemaVersion !== SCHEMA_VERSION || typeof record.sourceFileIdentity !== "string") {
      return void 0;
    }
    return {
      ...record,
      nodeId: node.id,
      contentNodeId: record.contentNodeId ?? record.sourceNodeId,
      contentNodeName: record.contentNodeName ?? record.sourceFrameName
    };
  }
  function writeTempRecord(node, record) {
    const stored = { ...record, nodeId: node.id };
    const serialized = JSON.stringify(stored);
    node.setPluginData(PLUGIN_DATA_KEYS.temp, serialized);
    figma.root.setPluginData(PLUGIN_DATA_KEYS.tempIndex, serialized);
    return stored;
  }
  async function findRecoverableTemp(sourceFileIdentity) {
    const indexed = safeJsonParse(
      figma.root.getPluginData(PLUGIN_DATA_KEYS.tempIndex)
    );
    if (!indexed || indexed.schemaVersion !== SCHEMA_VERSION || indexed.sourceFileIdentity !== sourceFileIdentity || !indexed.nodeId) {
      return void 0;
    }
    const node = await figma.getNodeByIdAsync(indexed.nodeId);
    if (!isSceneNode(node)) {
      clearTempIndex(indexed.nodeId);
      return void 0;
    }
    const record = readTempRecord(node);
    if (!record || record.sourceFileIdentity !== sourceFileIdentity) {
      clearTempIndex(indexed.nodeId);
      return void 0;
    }
    return record;
  }
  function clearTempIndex(nodeId) {
    if (nodeId) {
      const indexed = safeJsonParse(
        figma.root.getPluginData(PLUGIN_DATA_KEYS.tempIndex)
      );
      if (indexed?.nodeId !== nodeId) return;
    }
    figma.root.setPluginData(PLUGIN_DATA_KEYS.tempIndex, "");
  }
  function upsertBinding(records, next) {
    return [
      next,
      ...records.filter(
        (record) => record.archiveKey !== next.archiveKey && record.sourceNodeId !== next.sourceNodeId
      )
    ];
  }
  function isBindingRecord(value) {
    if (!value || typeof value !== "object") return false;
    const record = value;
    return record.schemaVersion === SCHEMA_VERSION && typeof record.archiveKey === "string" && typeof record.sourceFileIdentity === "string" && typeof record.sourceNodeId === "string" && typeof record.sourceFrameName === "string" && typeof record.targetUrl === "string" && typeof record.targetFileKey === "string" && typeof record.targetFileName === "string" && typeof record.createdAt === "string" && typeof record.updatedAt === "string";
  }
  function isArchiveForm(value) {
    if (!value || typeof value !== "object") return false;
    const form = value;
    return typeof form.bodyText === "string" && typeof form.linkTitle === "string" && typeof form.linkUrl === "string";
  }
  function normalizeArchiveForm(value) {
    if (!isArchiveForm(value)) return emptyForm();
    return {
      bodyText: value.bodyText,
      linkTitle: value.linkTitle,
      linkUrl: value.linkUrl
    };
  }
  function sharedDraftKey(fileIdentity) {
    return `${CLIENT_STORAGE_KEYS.draftPrefix}:${fileIdentity}:shared`;
  }
  function isSceneNode(node) {
    return Boolean(node && "visible" in node && "remove" in node);
  }

  // src/plugin/selection.ts
  function readSelection() {
    const selection = figma.currentPage.selection;
    if (selection.length === 0) {
      return {
        summary: {
          status: "none",
          message: "\u8BF7\u9009\u62E9\u539F\u578B Frame \u5185\u9700\u8981\u5F52\u6863\u7684\u5C40\u90E8\u56FE\u5C42"
        }
      };
    }
    if (selection.length > 1) {
      return {
        summary: {
          status: "multiple",
          message: "MVP \u6BCF\u6B21\u53EA\u80FD\u5F52\u6863\u4E00\u4E2A\u56FE\u5C42"
        }
      };
    }
    const node = selection[0];
    if (!node) {
      return {
        summary: {
          status: "wrong-type",
          message: "\u8BF7\u9009\u62E9\u9700\u8981\u5F52\u6863\u7684\u56FE\u5C42"
        }
      };
    }
    const ownerFrame = findArchiveOwnerFrame(node);
    if (!ownerFrame) {
      return {
        summary: {
          status: "nested",
          nodeId: node.id,
          name: node.name,
          nodeType: node.type,
          pageName: findOwningPage(node)?.name,
          message: "\u6CA1\u6709\u627E\u5230\u8BE5\u56FE\u5C42\u6240\u5C5E\u7684\u9875\u9762\u7EA7\u539F\u578B Frame"
        }
      };
    }
    const page = findOwningPage(node);
    return {
      node,
      ownerFrame,
      summary: {
        status: "valid",
        nodeId: node.id,
        name: node.name,
        nodeType: node.type,
        pageName: page?.name,
        ownerFrameId: ownerFrame.id,
        ownerFrameName: ownerFrame.name,
        message: "\u5DF2\u9009\u62E9\u53EF\u5F52\u6863\u7684\u539F\u578B"
      }
    };
  }
  function findArchiveOwnerFrame(node) {
    const ancestry = [];
    let current = node;
    while (current && current.type !== "DOCUMENT") {
      ancestry.push(current);
      if (current.type === "PAGE") break;
      current = current.parent;
    }
    const ownerIndex = findArchiveOwnerFrameIndex(
      ancestry.map((ancestor) => ancestor.type)
    );
    const owner = ancestry[ownerIndex];
    return owner?.type === "FRAME" ? owner : void 0;
  }
  function isArchivableFrame(node) {
    if (!node || node.type !== "FRAME") return false;
    const ancestorTypes = [];
    let current = node.parent;
    while (current && current.type !== "DOCUMENT") {
      ancestorTypes.push(current.type);
      if (current.type === "PAGE") break;
      current = current.parent;
    }
    return isSupportedFrameAncestorPath(ancestorTypes);
  }
  function findOwningPage(node) {
    let current = node;
    while (current) {
      if (current.type === "PAGE") return current;
      current = current.parent;
    }
    return void 0;
  }
  function getArchiveContainer(frame) {
    const parent = frame.parent;
    if (parent?.type === "PAGE" || parent?.type === "SECTION") {
      return parent;
    }
    throw new Error("\u539F\u578B Frame \u4E0D\u5728\u53EF\u5F52\u6863\u7684 Page \u6216 Section \u5C42\u7EA7\u4E2D");
  }

  // src/plugin/generator.ts
  var cachedComponentPromise;
  async function generateChangelog(content, ownerFrame, binding, form) {
    let instance;
    let clone;
    const archiveDate = formatLocalDateTime();
    try {
      const archiveContainer = getArchiveContainer(ownerFrame);
      const componentPromise = importChangelogComponent();
      clone = materializeComponentNodes(content.clone());
      appendWithContext(
        archiveContainer,
        clone,
        "\u65E0\u6CD5\u51C6\u5907\u539F\u578B\u526F\u672C"
      );
      if (clone.type === "INSTANCE") {
        clone = clone.detachInstance();
      }
      const cloneToFreeze = clone;
      const freezePromise = (async () => {
        await copyResolvedVariableModes(content, cloneToFreeze);
        await freezePrototypeClone(cloneToFreeze);
      })();
      const [componentResult, freezeResult] = await Promise.allSettled([
        componentPromise,
        freezePromise
      ]);
      if (componentResult.status === "rejected") {
        throw componentResult.reason;
      }
      if (freezeResult.status === "rejected") {
        throw freezeResult.reason;
      }
      const component = componentResult.value;
      const properties = resolveRequiredProperties(
        component.componentPropertyDefinitions
      );
      instance = component.createInstance();
      instance.name = LAYER_NAMES.changelog;
      appendWithContext(
        archiveContainer,
        instance,
        "\u65E0\u6CD5\u628A Change Log \u653E\u5230\u539F\u578B\u753B\u5E03"
      );
      instance.setProperties({
        [properties.showReference]: Boolean(form.linkTitle.trim()),
        [properties.latest]: true
      });
      const fields = resolveTextFields(instance);
      await loadFontsInTree(instance);
      setText(fields.number, archiveDate);
      setText(fields.body, form.bodyText.trim());
      if (form.linkTitle.trim() && form.linkUrl.trim()) {
        const title = form.linkTitle.trim();
        setText(fields.link, title);
        fields.link.setRangeHyperlink(0, title.length, {
          type: "URL",
          value: form.linkUrl.trim()
        });
      }
      clone.x = 0;
      clone.y = 0;
      clearSlot(fields.slot);
      appendWithContext(
        fields.slot,
        clone,
        "\u65E0\u6CD5\u628A\u51BB\u7ED3\u540E\u7684\u539F\u578B\u5199\u5165 Change Log Slot"
      );
      clone = void 0;
      placeNextToSource(instance, ownerFrame);
      const temp = writeTempRecord(instance, {
        schemaVersion: SCHEMA_VERSION,
        sourceFileIdentity: binding.sourceFileIdentity,
        contentNodeId: content.id,
        contentNodeName: content.name,
        sourceNodeId: ownerFrame.id,
        sourceFrameName: ownerFrame.name,
        targetUrl: binding.targetUrl,
        archiveKey: binding.archiveKey,
        createdAt: (/* @__PURE__ */ new Date()).toISOString(),
        archiveDate,
        bodyText: form.bodyText.trim(),
        referenceTitle: form.linkTitle.trim(),
        referenceUrl: form.linkUrl.trim()
      });
      figma.currentPage.selection = [instance];
      figma.viewport.scrollAndZoomIntoView([instance]);
      return { node: instance, temp };
    } catch (error) {
      clone?.remove();
      instance?.remove();
      throw error;
    }
  }
  async function importChangelogComponent() {
    try {
      cachedComponentPromise ??= loadCachedOrImportComponent();
      const component = await cachedComponentPromise;
      if (component.removed) {
        cachedComponentPromise = void 0;
        return importChangelogComponent();
      }
      return component;
    } catch (error) {
      cachedComponentPromise = void 0;
      throw new Error(
        `\u65E0\u6CD5\u52A0\u8F7D Change Log \u7EC4\u4EF6\u3002\u8BF7\u786E\u8BA4\u7EC4\u4EF6\u5DF2\u53D1\u5E03\u4E14\u4F60\u6709\u8BBF\u95EE\u6743\u9650\u3002${detail(error)}`
      );
    }
  }
  async function loadCachedOrImportComponent() {
    const cachedNodeId = figma.root.getPluginData(
      PLUGIN_DATA_KEYS.componentNodeId
    );
    if (cachedNodeId) {
      const node = await figma.getNodeByIdAsync(cachedNodeId);
      if (node?.type === "COMPONENT" && node.key === CHANGELOG_COMPONENT_KEY) {
        return node;
      }
      figma.root.setPluginData(PLUGIN_DATA_KEYS.componentNodeId, "");
    }
    const component = await figma.importComponentByKeyAsync(
      CHANGELOG_COMPONENT_KEY
    );
    figma.root.setPluginData(
      PLUGIN_DATA_KEYS.componentNodeId,
      component.id
    );
    return component;
  }
  function resolveRequiredProperties(definitions) {
    const showReference = findProperty(
      definitions,
      COMPONENT_PROPERTY_NAMES.showReference,
      "BOOLEAN"
    );
    const latest = findProperty(
      definitions,
      COMPONENT_PROPERTY_NAMES.latest,
      "BOOLEAN"
    );
    const slot = findProperty(
      definitions,
      COMPONENT_PROPERTY_NAMES.prototypeSlot,
      "SLOT"
    );
    const missing = [
      !showReference && "Show reference\uFF08BOOLEAN\uFF09",
      !latest && "Latest\uFF08BOOLEAN\uFF09",
      !slot && "Protpype Container\uFF08SLOT\uFF09"
    ].filter(Boolean);
    if (missing.length > 0 || !showReference || !latest || !slot) {
      throw new Error(`Change Log \u7EC4\u4EF6\u7ED3\u6784\u5DF2\u53D8\u5316\uFF0C\u7F3A\u5C11\uFF1A${missing.join("\u3001")}`);
    }
    return { showReference, latest, slot };
  }
  function findProperty(definitions, displayName, type) {
    return Object.entries(definitions).find(
      ([name, definition]) => propertyDisplayName(name) === displayName && definition.type === type
    )?.[0];
  }
  function resolveTextFields(instance) {
    const textNodes = instance.findAllWithCriteria({ types: ["TEXT"] });
    const slots = instance.findAllWithCriteria({ types: ["SLOT"] });
    const number = uniqueNamed(textNodes, LAYER_NAMES.number);
    const body = uniqueNamed(textNodes, LAYER_NAMES.body);
    const link = uniqueLinkText(textNodes);
    const slot = uniqueNamed(slots, LAYER_NAMES.slot);
    return { number, body, link, slot };
  }
  function uniqueNamed(nodes, name) {
    const matches = nodes.filter((node) => node.name === name);
    if (matches.length !== 1 || !matches[0]) {
      throw new Error(
        `Change Log \u7EC4\u4EF6\u7ED3\u6784\u5DF2\u53D8\u5316\uFF1A\u56FE\u5C42\u201C${name}\u201D\u5E94\u6709\u4E14\u4EC5\u6709\u4E00\u4E2A\uFF0C\u5B9E\u9645\u627E\u5230 ${matches.length} \u4E2A`
      );
    }
    return matches[0];
  }
  function uniqueLinkText(nodes) {
    const matches = nodes.filter((node) => {
      if (node.name !== LAYER_NAMES.linkText) return false;
      let parent = node.parent;
      while (parent && parent.type !== "INSTANCE") {
        if ("name" in parent && parent.name === LAYER_NAMES.linkContainer) {
          return true;
        }
        parent = parent.parent;
      }
      return false;
    });
    if (matches.length !== 1 || !matches[0]) {
      throw new Error(
        `Change Log \u7EC4\u4EF6\u7ED3\u6784\u5DF2\u53D8\u5316\uFF1ALink \u5185\u7684\u201CText\u201D\u5E94\u6709\u4E14\u4EC5\u6709\u4E00\u4E2A\uFF0C\u5B9E\u9645\u627E\u5230 ${matches.length} \u4E2A`
      );
    }
    return matches[0];
  }
  function setText(node, value) {
    node.characters = value;
  }
  function clearSlot(slot) {
    for (const child of [...slot.children]) {
      child.remove();
    }
  }
  function appendWithContext(parent, child, context) {
    try {
      parent.appendChild(child);
    } catch (error) {
      throw new Error(`${context}\uFF1A${detail(error)}`);
    }
  }
  async function copyResolvedVariableModes(source, target) {
    await Promise.all(
      Object.entries(source.resolvedVariableModes).map(
        async ([collectionId, modeId]) => {
          const collection = await figma.variables.getVariableCollectionByIdAsync(collectionId);
          if (collection) {
            target.setExplicitVariableModeForCollection(collection, modeId);
          }
        }
      )
    );
  }
  function placeNextToSource(instance, source) {
    const gap = 120;
    instance.x = source.x + source.width + gap;
    instance.y = source.y;
  }
  function detail(error) {
    const message = error instanceof Error ? error.message : String(error);
    return message ? ` \u8BE6\u7EC6\u4FE1\u606F\uFF1A${message}` : "";
  }

  // src/plugin/page-update-log.ts
  var cachedDetailComponentPromise;
  async function appendPageUpdateLogDetail(input) {
    const pageUpdateLog = await requireBoundPageUpdateLog(
      input.page,
      input.binding
    );
    const slot = uniqueNamed2(
      pageUpdateLog.findAllWithCriteria({ types: ["SLOT"] }),
      LAYER_NAMES.pageUpdateLogSlot,
      "Page Update Log"
    );
    const existing = findExistingDetail(slot, input.operationId);
    if (existing?.type === "INSTANCE") {
      return { node: existing, reused: true };
    }
    const detailSource = await createCompatibleDetail(slot);
    const detail2 = detailSource.detail;
    let inserted = false;
    try {
      const removeDefaultPlaceholder = detailSource.template !== void 0 && slot.children.length === 1 && !detail2.getPluginData(
        PLUGIN_DATA_KEYS.pageUpdateLogDetailRecord
      ) && isPristineDetail(detail2);
      detail2.name = LAYER_NAMES.pageUpdateLogDetail;
      const fields = resolveDetailFields(detail2);
      await loadFontsInTree(detail2);
      setLinkedText(
        fields.frameName,
        input.frameName,
        replaceFigmaTargetNodeId(
          input.binding.targetUrl,
          input.frameId
        )
      );
      setText2(
        fields.date,
        hasTimePrecision(input.archiveDate) ? input.archiveDate : formatLocalDateTime(new Date(input.createdAt))
      );
      setText2(fields.body, input.bodyText);
      const hasReference = Boolean(
        input.referenceTitle.trim() && input.referenceUrl.trim()
      );
      fields.referenceContainer.visible = hasReference;
      if (hasReference) {
        setLinkedText(
          fields.reference,
          input.referenceTitle.trim(),
          input.referenceUrl.trim()
        );
      }
      setHyperlinkOnCurrentText(
        fields.changelogLink,
        input.changelogTargetUrl
      );
      detail2.setPluginData(
        PLUGIN_DATA_KEYS.pageUpdateLogDetailRecord,
        input.operationId
      );
      try {
        slot.insertChild(0, detail2);
      } catch (error) {
        throw new Error(
          `\u65E0\u6CD5\u628A PageUpdateLogDetail \u63D2\u5165\u9875\u9762\u65E5\u5FD7 Slot\uFF1A${errorDetail(error)}`
        );
      }
      inserted = true;
      if (removeDefaultPlaceholder && detailSource.template) {
        try {
          detailSource.template.remove();
        } catch {
        }
      }
      return { node: detail2, reused: false };
    } catch (error) {
      if (!detail2.removed) detail2.remove();
      throw new Error(
        `\u65E0\u6CD5\u66F4\u65B0\u5F53\u524D Page \u7684 Page Update Log\u3002${errorDetail(error)}`
      );
    } finally {
      if (!inserted && !detail2.removed) detail2.remove();
    }
  }
  function findExistingDetail(slot, operationId) {
    for (const child of slot.children) {
      if (child.type !== "INSTANCE") continue;
      try {
        if (child.getPluginData(
          PLUGIN_DATA_KEYS.pageUpdateLogDetailRecord
        ) === operationId) {
          return child;
        }
      } catch {
      }
    }
    return void 0;
  }
  async function createCompatibleDetail(slot) {
    for (const child of slot.children) {
      if (child.type !== "INSTANCE") continue;
      let clone;
      try {
        clone = child.clone();
        const main = await clone.getMainComponentAsync();
        if (main?.key === PAGE_UPDATE_LOG_DETAIL_COMPONENT_KEY) {
          return { detail: clone, template: child };
        }
      } catch {
      }
      if (clone && !clone.removed) clone.remove();
    }
    const component = await importPageUpdateLogDetailComponent();
    return { detail: component.createInstance() };
  }
  async function bindPageUpdateLog(page, target, previous) {
    if (!target.nodeId) {
      throw new Error(
        "Page Update Log \u5FC5\u987B\u4F7F\u7528\u7EC4\u4EF6\u5B9E\u4F8B\u7684 selection link\uFF0C\u94FE\u63A5\u4E2D\u9700\u8981\u5305\u542B node-id"
      );
    }
    if (figma.fileKey && target.fileKey !== figma.fileKey) {
      throw new Error("Page Update Log \u94FE\u63A5\u5FC5\u987B\u6765\u81EA\u5F53\u524D\u539F\u578B\u6587\u4EF6");
    }
    const node = await figma.getNodeByIdAsync(target.nodeId);
    if (node?.type !== "INSTANCE" || !belongsToPage(node, page)) {
      throw new Error(
        `\u94FE\u63A5\u6307\u5411\u7684\u8282\u70B9\u4E0D\u5728\u5F53\u524D Page\u300C${page.name}\u300D\u4E2D\uFF0C\u8BF7\u91CD\u65B0\u590D\u5236\u8BE5 Page \u5185 Page Update Log \u5B9E\u4F8B\u7684\u94FE\u63A5`
      );
    }
    if (!await hasMainComponentKey(node, PAGE_UPDATE_LOG_COMPONENT_KEY)) {
      throw new Error(
        "\u94FE\u63A5\u6307\u5411\u7684\u8282\u70B9\u4E0D\u662F\u6307\u5B9A\u7684 Page Update Log \u7EC4\u4EF6\u5B9E\u4F8B"
      );
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const record = {
      schemaVersion: SCHEMA_VERSION,
      pageId: page.id,
      pageName: page.name,
      nodeId: node.id,
      nodeName: node.name,
      targetUrl: target.url,
      targetFileKey: target.fileKey,
      createdAt: previous?.createdAt ?? now,
      updatedAt: now
    };
    page.setPluginData(
      PLUGIN_DATA_KEYS.pageUpdateLogBinding,
      JSON.stringify(record)
    );
    return record;
  }
  async function getPageUpdateLogBinding(page) {
    const record = safeJsonParse(
      page.getPluginData(PLUGIN_DATA_KEYS.pageUpdateLogBinding)
    );
    if (!isPageUpdateLogBindingRecord(record) || record.pageId !== page.id) {
      return void 0;
    }
    try {
      await requireBoundPageUpdateLog(page, record);
      return {
        ...record,
        pageName: page.name
      };
    } catch {
      page.setPluginData(PLUGIN_DATA_KEYS.pageUpdateLogBinding, "");
      return void 0;
    }
  }
  async function revealPageUpdateLog(page, binding) {
    const node = await requireBoundPageUpdateLog(page, binding);
    figma.currentPage.selection = [node];
    figma.viewport.scrollAndZoomIntoView([node]);
  }
  async function requireBoundPageUpdateLog(page, binding) {
    if (binding.pageId !== page.id) {
      throw new Error("Page Update Log \u5173\u8054\u4E0D\u5C5E\u4E8E\u5F53\u524D Page\uFF0C\u8BF7\u91CD\u65B0\u7ED1\u5B9A");
    }
    const node = await figma.getNodeByIdAsync(binding.nodeId);
    if (node?.type !== "INSTANCE" || !belongsToPage(node, page) || !await hasMainComponentKey(node, PAGE_UPDATE_LOG_COMPONENT_KEY)) {
      throw new Error(
        "\u5F53\u524D Page \u5DF2\u5173\u8054\u7684 Page Update Log \u4E0D\u5B58\u5728\u6216\u7EC4\u4EF6\u5DF2\u53D8\u5316\uFF0C\u8BF7\u91CD\u65B0\u7ED1\u5B9A"
      );
    }
    return node;
  }
  async function hasMainComponentKey(instance, key) {
    const main = await instance.getMainComponentAsync();
    return main?.key === key;
  }
  async function importPageUpdateLogDetailComponent() {
    try {
      cachedDetailComponentPromise ??= loadCachedOrImportDetailComponent();
      const component = await cachedDetailComponentPromise;
      if (component.removed) {
        cachedDetailComponentPromise = void 0;
        return importPageUpdateLogDetailComponent();
      }
      return component;
    } catch (error) {
      cachedDetailComponentPromise = void 0;
      throw new Error(
        `\u65E0\u6CD5\u52A0\u8F7D PageUpdateLogDetail \u7EC4\u4EF6\u3002\u8BF7\u786E\u8BA4\u7EC4\u4EF6\u5DF2\u53D1\u5E03\u4E14\u4F60\u6709\u8BBF\u95EE\u6743\u9650\u3002${errorDetail(error)}`
      );
    }
  }
  async function loadCachedOrImportDetailComponent() {
    const cachedNodeId = figma.root.getPluginData(
      PLUGIN_DATA_KEYS.pageUpdateLogDetailComponentNodeId
    );
    if (cachedNodeId) {
      const node = await figma.getNodeByIdAsync(cachedNodeId);
      if (node?.type === "COMPONENT" && node.key === PAGE_UPDATE_LOG_DETAIL_COMPONENT_KEY) {
        return node;
      }
      figma.root.setPluginData(
        PLUGIN_DATA_KEYS.pageUpdateLogDetailComponentNodeId,
        ""
      );
    }
    const component = await figma.importComponentByKeyAsync(
      PAGE_UPDATE_LOG_DETAIL_COMPONENT_KEY
    );
    figma.root.setPluginData(
      PLUGIN_DATA_KEYS.pageUpdateLogDetailComponentNodeId,
      component.id
    );
    return component;
  }
  function resolveDetailFields(instance) {
    const texts = instance.findAllWithCriteria({ types: ["TEXT"] });
    const frames = instance.findAllWithCriteria({ types: ["FRAME"] });
    const frameName = uniqueNamed2(
      texts,
      LAYER_NAMES.pageUpdateFrameName,
      "PageUpdateLogDetail"
    );
    const date = uniqueNamed2(
      texts,
      LAYER_NAMES.pageUpdateDate,
      "PageUpdateLogDetail"
    );
    const body = uniqueNamed2(
      texts,
      LAYER_NAMES.pageUpdateBody,
      "PageUpdateLogDetail"
    );
    const referenceContainer = uniqueNamed2(
      frames,
      LAYER_NAMES.pageUpdateReferenceContainer,
      "PageUpdateLogDetail"
    );
    const referenceMatches = referenceContainer.findAllWithCriteria({ types: ["TEXT"] }).filter((node) => node.name === LAYER_NAMES.pageUpdateReferenceText);
    if (referenceMatches.length !== 1 || !referenceMatches[0]) {
      throw new Error(
        `PageUpdateLogDetail \u7ED3\u6784\u5DF2\u53D8\u5316\uFF1A\u53C2\u8003\u94FE\u63A5\u56FE\u5C42\u201C${LAYER_NAMES.pageUpdateReferenceText}\u201D\u5E94\u6709\u4E14\u4EC5\u6709\u4E00\u4E2A\uFF0C\u5B9E\u9645\u627E\u5230 ${referenceMatches.length} \u4E2A`
      );
    }
    const changelogLink = uniqueNamed2(
      texts,
      LAYER_NAMES.pageUpdateChangelogLink,
      "PageUpdateLogDetail"
    );
    return {
      frameName,
      date,
      body,
      referenceContainer,
      reference: referenceMatches[0],
      changelogLink
    };
  }
  function isPristineDetail(detail2) {
    const texts = detail2.findAllWithCriteria({ types: ["TEXT"] });
    const expected = [
      [LAYER_NAMES.pageUpdateFrameName, "Frame Name"],
      [LAYER_NAMES.pageUpdateDate, "2026/01/01"],
      [LAYER_NAMES.pageUpdateBody, "Body text"],
      [LAYER_NAMES.pageUpdateReferenceText, "Supporting links"],
      [LAYER_NAMES.pageUpdateChangelogLink, "Change log Link"]
    ];
    const pristine = expected.every(
      ([name, value]) => texts.filter(
        (text) => text.name === name && text.characters === value
      ).length === 1
    );
    return pristine;
  }
  function uniqueNamed2(nodes, name, componentName) {
    const matches = nodes.filter((node) => node.name === name);
    if (matches.length !== 1 || !matches[0]) {
      throw new Error(
        `${componentName} \u7ED3\u6784\u5DF2\u53D8\u5316\uFF1A\u56FE\u5C42\u201C${name}\u201D\u5E94\u6709\u4E14\u4EC5\u6709\u4E00\u4E2A\uFF0C\u5B9E\u9645\u627E\u5230 ${matches.length} \u4E2A`
      );
    }
    return matches[0];
  }
  function setText2(node, value) {
    node.characters = value;
  }
  function setLinkedText(node, title, url) {
    node.characters = title;
    node.setRangeHyperlink(0, title.length, { type: "URL", value: url });
  }
  function setHyperlinkOnCurrentText(node, url) {
    if (!node.characters) {
      throw new Error("PageUpdateLogDetail \u7684 Changelog Link \u6587\u672C\u4E3A\u7A7A");
    }
    node.setRangeHyperlink(0, node.characters.length, {
      type: "URL",
      value: url
    });
  }
  function hasTimePrecision(value) {
    return Boolean(value && /\d{2}:\d{2}:\d{2}$/.test(value));
  }
  function belongsToPage(node, page) {
    let current = node;
    while (current && current.type !== "PAGE") current = current.parent;
    return current?.id === page.id;
  }
  function isPageUpdateLogBindingRecord(value) {
    if (!value || typeof value !== "object") return false;
    const record = value;
    return record.schemaVersion === SCHEMA_VERSION && typeof record.pageId === "string" && typeof record.pageName === "string" && typeof record.nodeId === "string" && typeof record.nodeName === "string" && typeof record.targetUrl === "string" && typeof record.targetFileKey === "string" && typeof record.createdAt === "string" && typeof record.updatedAt === "string";
  }
  function errorDetail(error) {
    const message = error instanceof Error ? error.message : String(error);
    return message ? ` \u8BE6\u7EC6\u4FE1\u606F\uFF1A${message}` : "";
  }

  // src/code.ts
  var session = {
    form: emptyForm(),
    candidates: [],
    generating: false,
    openingTarget: false
  };
  figma.showUI(__html__, {
    width: 388,
    height: 660,
    themeColors: true,
    title: "Prototype Changelog"
  });
  figma.ui.onmessage = (message) => {
    void handleMessage(message);
  };
  figma.on("selectionchange", () => {
    void handleSelectionChange();
  });
  figma.on("currentpagechange", () => {
    void handleCurrentPageChange();
  });
  void initialize();
  async function initialize() {
    const fileIdentity = await getFileIdentity();
    session.form = await loadSharedDraft(fileIdentity);
    const recoverable = await findRecoverableTemp(fileIdentity);
    if (recoverable) {
      session.temp = recoverable;
      session.sourceNodeId = recoverable.contentNodeId;
      session.ownerFrameId = recoverable.sourceNodeId;
      session.notice = "\u53D1\u73B0\u4E0A\u6B21\u5C1A\u672A\u5904\u7406\u7684\u751F\u6210\u5185\u5BB9";
      await restoreSourceContext(
        recoverable.contentNodeId,
        recoverable.sourceNodeId
      );
      await postSnapshot();
      return;
    }
    await syncFromCurrentSelection();
  }
  async function handleMessage(message) {
    try {
      switch (message.type) {
        case "UI_READY":
          await postSnapshot();
          return;
        case "SAVE_FORM":
          session.form = message.form;
          await persistCurrentDraft();
          return;
        case "CLEAR_FORM":
          await clearForm();
          return;
        case "BIND_TARGET":
          await bindTarget(message.targetUrl);
          return;
        case "BIND_PAGE_UPDATE_LOG":
          await bindCurrentPageUpdateLog(message.targetUrl);
          return;
        case "USE_CANDIDATE":
          await useCandidate(message.archiveKey);
          return;
        case "GENERATE":
          await handleGenerate(
            message.form,
            message.targetUrl,
            message.pageUpdateLogUrl
          );
          return;
        case "RESELECT_TEMP":
          await reselectTemp();
          return;
        case "DELETE_TEMP":
          await deleteTemp();
          return;
        case "REGENERATE":
          await regenerate(message.form);
          return;
        case "OPEN_TARGET":
          await openTargetAndCleanUp();
          return;
        case "OPEN_BOUND_TARGET":
          openBoundTarget();
          return;
        case "REVEAL_PAGE_UPDATE_LOG":
          await revealBoundPageUpdateLog();
          return;
        case "CLEAR_BINDING":
          await handleClearBinding();
          return;
      }
    } catch (error) {
      session.error = errorMessage2(error);
      session.generating = false;
      session.openingTarget = false;
      await postSnapshot();
    }
  }
  async function syncFromCurrentSelection() {
    const { node, ownerFrame } = readSelection();
    session.error = void 0;
    session.notice = void 0;
    if (!node || !ownerFrame) {
      session.sourceNodeId = void 0;
      session.ownerFrameId = void 0;
      session.binding = void 0;
      session.pageUpdateLogBinding = await getPageUpdateLogBinding(figma.currentPage);
      session.candidates = [];
      await postSnapshot();
      return;
    }
    session.sourceNodeId = node.id;
    session.ownerFrameId = ownerFrame.id;
    session.binding = getExactBinding(ownerFrame);
    session.candidates = getSameNameCandidates(ownerFrame);
    const ownerPage = findOwningPage(ownerFrame);
    session.pageUpdateLogBinding = ownerPage ? await getPageUpdateLogBinding(ownerPage) : void 0;
    await postSnapshot();
  }
  async function handleSelectionChange() {
    if (session.generating || session.openingTarget) return;
    if (session.temp) {
      const selected = figma.currentPage.selection[0];
      if (selected?.id !== session.temp.nodeId) {
        session.notice = "\u5F85\u590D\u5236\u5185\u5BB9\u4ECD\u4FDD\u7559\u5728\u753B\u5E03\u4E2D\uFF0C\u8BF7\u786E\u8BA4\u590D\u5236\u7684\u662F changelog \u751F\u6210\u5185\u5BB9\u3002";
      } else {
        session.notice = void 0;
      }
      await postSnapshot();
      return;
    }
    await syncFromCurrentSelection();
  }
  async function handleCurrentPageChange() {
    if (session.generating || session.openingTarget) return;
    if (session.temp) {
      session.notice = "\u5F85\u590D\u5236\u7684\u5F52\u6863\u5185\u5BB9\u4ECD\u4FDD\u7559\u5728\u539F Page\uFF0C\u8BF7\u8FD4\u56DE\u540E\u7EE7\u7EED\u5904\u7406\u3002";
      await postSnapshot();
      return;
    }
    await syncFromCurrentSelection();
  }
  async function bindTarget(targetUrl) {
    const frame = await requireOwnerFrame();
    const parsedTarget = parseFigmaTargetUrlDetailed(targetUrl);
    if (!parsedTarget.ok) {
      throw new Error(parsedTarget.error);
    }
    session.binding = await saveBinding(
      frame,
      parsedTarget.target,
      session.binding
    );
    session.candidates = getSameNameCandidates(frame);
    session.error = void 0;
    session.notice = "Change Log \u76EE\u6807\u5DF2\u5173\u8054";
    await postSnapshot();
  }
  async function bindCurrentPageUpdateLog(targetUrl) {
    const parsedTarget = parseFigmaTargetUrlDetailed(targetUrl);
    if (!parsedTarget.ok) {
      throw new Error(parsedTarget.error);
    }
    const page = figma.currentPage;
    session.pageUpdateLogBinding = await bindPageUpdateLog(
      page,
      parsedTarget.target,
      session.pageUpdateLogBinding
    );
    session.error = void 0;
    session.notice = "\u5DF2\u7ED1\u5B9A\u5F53\u524D\u9875\u9762\u7684\u66F4\u65B0\u65E5\u5FD7\u5BB9\u5668";
    await postSnapshot();
  }
  async function useCandidate(archiveKey) {
    const frame = await requireOwnerFrame();
    const candidate = getBindingIndex().find(
      (record) => record.archiveKey === archiveKey
    );
    if (!candidate) {
      throw new Error("\u8BE5\u5386\u53F2\u5173\u8054\u5DF2\u4E0D\u5B58\u5728\uFF0C\u8BF7\u8F93\u5165\u65B0\u7684 Change Log \u94FE\u63A5");
    }
    session.binding = await bindFromCandidate(frame, candidate);
    session.candidates = getSameNameCandidates(frame);
    session.error = void 0;
    session.notice = "\u5DF2\u4E3A\u5F53\u524D Frame \u5EFA\u7ACB\u7CBE\u786E\u5173\u8054";
    await postSnapshot();
  }
  async function handleGenerate(form, targetUrl, pageUpdateLogUrl) {
    if (session.generating) return;
    session.form = form;
    const errors = validateForm(form);
    if (hasFormErrors(errors)) {
      const first = Object.keys(errors)[0];
      if (first) postMessage({ type: "FOCUS_FIELD", field: first });
      throw new Error("\u8BF7\u5148\u4FEE\u6B63\u8868\u5355\u4E2D\u7684\u95EE\u9898");
    }
    const { content, ownerFrame } = requireCurrentSelection();
    const ownerPage = findOwningPage(ownerFrame);
    if (!ownerPage) {
      throw new Error("\u65E0\u6CD5\u786E\u5B9A\u5F53\u524D\u539F\u578B\u6240\u5C5E\u7684 Page");
    }
    if (targetUrl) {
      const parsedTarget = parseFigmaTargetUrlDetailed(targetUrl);
      if (!parsedTarget.ok) {
        throw new Error(parsedTarget.error);
      }
      session.binding = await saveBinding(
        ownerFrame,
        parsedTarget.target,
        session.binding
      );
    }
    if (!session.binding) {
      throw new Error("\u8BF7\u5148\u5173\u8054 Change Log \u76EE\u6807");
    }
    if (pageUpdateLogUrl) {
      const parsedPageUpdateLog = parseFigmaTargetUrlDetailed(
        pageUpdateLogUrl
      );
      if (!parsedPageUpdateLog.ok) {
        throw new Error(parsedPageUpdateLog.error);
      }
      session.pageUpdateLogBinding = await bindPageUpdateLog(
        ownerPage,
        parsedPageUpdateLog.target,
        session.pageUpdateLogBinding
      );
    } else {
      session.pageUpdateLogBinding = await getPageUpdateLogBinding(ownerPage);
    }
    if (!session.pageUpdateLogBinding) {
      throw new Error(
        "\u8BF7\u5148\u5173\u8054\u5F53\u524D Page \u7684 Page Update Log selection link"
      );
    }
    if (session.binding.sourceFrameName !== ownerFrame.name) {
      const target = parseFigmaTargetUrl(session.binding.targetUrl);
      if (!target) {
        throw new Error("\u73B0\u6709\u76EE\u6807\u5173\u8054\u5DF2\u635F\u574F\uFF0C\u8BF7\u91CD\u65B0\u5173\u8054");
      }
      session.binding = await saveBinding(
        ownerFrame,
        target,
        session.binding
      );
    }
    session.generating = true;
    session.error = void 0;
    session.notice = "\u6B63\u5728\u52A0\u8F7D\u7EC4\u4EF6\u5E76\u51BB\u7ED3\u539F\u578B\u5185\u5BB9";
    await persistCurrentDraft();
    await postSnapshot();
    try {
      const generationStartedAt = Date.now();
      const result = await generateChangelog(
        content,
        ownerFrame,
        session.binding,
        form
      );
      const generationSeconds = ((Date.now() - generationStartedAt) / 1e3).toFixed(1);
      session.temp = result.temp;
      session.generating = false;
      session.notice = `\u5185\u5BB9\u5DF2\u751F\u6210\u5E76\u9009\u4E2D\uFF0C\u7528\u65F6 ${generationSeconds} \u79D2\u3002\u8BF7\u4F7F\u7528 Figma \u539F\u751F\u5FEB\u6377\u952E\u590D\u5236`;
      await postSnapshot();
    } catch (error) {
      session.generating = false;
      throw error;
    }
  }
  async function regenerate(form) {
    await removeCurrentTemp();
    const source = await requireContentNode();
    figma.currentPage.selection = [source];
    await handleGenerate(form);
  }
  async function reselectTemp() {
    const node = await requireTempNode();
    figma.currentPage.selection = [node];
    figma.viewport.scrollAndZoomIntoView([node]);
    session.notice = "\u5DF2\u91CD\u65B0\u9009\u4E2D\u751F\u6210\u5185\u5BB9";
    await postSnapshot();
  }
  async function deleteTemp() {
    await removeCurrentTemp();
    session.notice = "\u4E34\u65F6\u751F\u6210\u5185\u5BB9\u5DF2\u5220\u9664\uFF0C\u53EF\u91CD\u65B0\u751F\u6210";
    await postSnapshot();
  }
  async function openTargetAndCleanUp() {
    if (session.openingTarget) return;
    session.openingTarget = true;
    await requireTempNode();
    const temp = session.temp;
    if (!temp) {
      throw new Error("\u751F\u6210\u5185\u5BB9\u5DF2\u4E0D\u5B58\u5728\uFF0C\u8BF7\u91CD\u65B0\u751F\u6210");
    }
    if (!session.binding) {
      const frame = await requireOwnerFrame();
      session.binding = getExactBinding(frame);
    }
    if (!session.binding) {
      throw new Error("\u76EE\u6807\u5173\u8054\u5DF2\u4E22\u5931\uFF0C\u8BF7\u91CD\u65B0\u5173\u8054\u540E\u518D\u6253\u5F00");
    }
    const ownerFrame = await requireOwnerFrame();
    const ownerPage = findOwningPage(ownerFrame);
    if (!ownerPage) {
      throw new Error("\u65E0\u6CD5\u786E\u5B9A\u5F53\u524D\u539F\u578B\u6240\u5C5E\u7684 Page");
    }
    session.pageUpdateLogBinding = session.pageUpdateLogBinding ?? await getPageUpdateLogBinding(ownerPage);
    if (!session.pageUpdateLogBinding) {
      throw new Error(
        "\u5F53\u524D Page \u7684 Page Update Log \u5173\u8054\u5DF2\u4E22\u5931\uFF0C\u8BF7\u91CD\u65B0\u751F\u6210\u5E76\u7ED1\u5B9A"
      );
    }
    session.error = void 0;
    session.notice = "\u6B63\u5728\u751F\u6210\u9875\u9762\u66F4\u65B0\u65E5\u5FD7\u5E76\u6253\u5F00 Change Log";
    await postSnapshot();
    let pageUpdateLogCompleted = false;
    try {
      await appendPageUpdateLogDetail({
        page: ownerPage,
        binding: session.pageUpdateLogBinding,
        operationId: `${temp.archiveKey}:${temp.createdAt}`,
        frameId: temp.sourceNodeId,
        frameName: temp.sourceFrameName,
        archiveDate: temp.archiveDate,
        createdAt: temp.createdAt,
        bodyText: temp.bodyText ?? session.form.bodyText.trim(),
        referenceTitle: temp.referenceTitle ?? session.form.linkTitle.trim(),
        referenceUrl: temp.referenceUrl ?? session.form.linkUrl.trim(),
        changelogTargetUrl: temp.targetUrl
      });
      pageUpdateLogCompleted = true;
      figma.openExternal(temp.targetUrl);
    } catch (error) {
      session.openingTarget = false;
      if (pageUpdateLogCompleted) {
        postMessage({
          type: "COPY_TEXT",
          text: temp.targetUrl
        });
        throw new Error(
          `\u9875\u9762\u66F4\u65B0\u65E5\u5FD7\u5DF2\u751F\u6210\uFF0C\u4F46\u65E0\u6CD5\u6253\u5F00 Change Log\uFF1B\u5DF2\u5C1D\u8BD5\u590D\u5236\u76EE\u6807\u94FE\u63A5\u3002${errorMessage2(error)}`
        );
      }
      throw error;
    }
    await removeCurrentTemp();
    session.openingTarget = false;
    session.notice = "\u9875\u9762\u66F4\u65B0\u65E5\u5FD7\u5DF2\u7F6E\u9876\uFF0CChange Log \u8DF3\u8F6C\u5DF2\u53D1\u8D77\u3002\u8BF7\u5728\u76EE\u6807\u4F4D\u7F6E\u7C98\u8D34\u5E76\u7F6E\u9876\uFF0CLatest \u72B6\u6001\u7531\u4F60\u624B\u52A8\u7EF4\u62A4\u3002";
    await postSnapshot();
  }
  function openBoundTarget() {
    if (!session.binding) {
      throw new Error("\u5F53\u524D Frame \u5C1A\u672A\u5173\u8054 Change Log \u76EE\u6807");
    }
    figma.openExternal(session.binding.targetUrl);
  }
  async function revealBoundPageUpdateLog() {
    const page = figma.currentPage;
    session.pageUpdateLogBinding = session.pageUpdateLogBinding ?? await getPageUpdateLogBinding(page);
    if (!session.pageUpdateLogBinding) {
      throw new Error("\u5F53\u524D Page \u5C1A\u672A\u5173\u8054 Page Update Log");
    }
    await revealPageUpdateLog(page, session.pageUpdateLogBinding);
    session.notice = "\u5DF2\u5B9A\u4F4D\u5F53\u524D Page \u7684 Page Update Log";
    await postSnapshot();
  }
  async function handleClearBinding() {
    const frame = await requireOwnerFrame();
    clearBinding(frame);
    session.binding = void 0;
    session.candidates = getSameNameCandidates(frame);
    session.notice = "\u7CBE\u786E\u5173\u8054\u5DF2\u79FB\u9664\uFF0C\u8BF7\u8F93\u5165\u65B0\u7684\u76EE\u6807\u94FE\u63A5";
    await postSnapshot();
  }
  async function restoreSourceContext(contentNodeId, ownerFrameId) {
    session.sourceNodeId = contentNodeId;
    session.ownerFrameId = ownerFrameId;
    const owner = await figma.getNodeByIdAsync(ownerFrameId);
    if (!owner || owner.type !== "FRAME") {
      session.binding = void 0;
      session.candidates = [];
      return;
    }
    session.binding = getExactBinding(owner);
    session.candidates = getSameNameCandidates(owner);
    const ownerPage = findOwningPage(owner);
    session.pageUpdateLogBinding = ownerPage ? await getPageUpdateLogBinding(ownerPage) : void 0;
  }
  async function persistCurrentDraft() {
    const fileIdentity = await getFileIdentity();
    await saveSharedDraft(fileIdentity, session.form);
  }
  async function clearForm() {
    const fileIdentity = await getFileIdentity();
    session.form = emptyForm();
    await clearSharedDraft(fileIdentity);
    session.error = void 0;
    session.notice = "\u8868\u5355\u5185\u5BB9\u5DF2\u6E05\u9664";
    await postSnapshot();
  }
  function requireCurrentSelection() {
    const { node, ownerFrame } = readSelection();
    if (!node || !ownerFrame || node.id !== session.sourceNodeId || ownerFrame.id !== session.ownerFrameId) {
      throw new Error("\u5F53\u524D\u9009\u62E9\u5DF2\u53D8\u5316\uFF0C\u8BF7\u91CD\u65B0\u9009\u62E9\u6700\u521D\u7684\u5F52\u6863\u5185\u5BB9");
    }
    return { content: node, ownerFrame };
  }
  async function requireContentNode() {
    if (!session.sourceNodeId) {
      throw new Error("\u8BF7\u5148\u9009\u62E9\u9700\u8981\u5F52\u6863\u7684\u5C40\u90E8\u5185\u5BB9");
    }
    const node = await figma.getNodeByIdAsync(session.sourceNodeId);
    if (!isSceneNode2(node)) {
      throw new Error("\u539F\u5F52\u6863\u5185\u5BB9\u5DF2\u4E0D\u5B58\u5728");
    }
    const ownerFrame = findArchiveOwnerFrame(node);
    if (!ownerFrame || ownerFrame.id !== session.ownerFrameId) {
      throw new Error(
        "\u5F52\u6863\u5185\u5BB9\u5DF2\u88AB\u79FB\u52A8\u5230\u53E6\u4E00\u4E2A\u9876\u5C42\u539F\u578B Frame"
      );
    }
    return node;
  }
  async function requireOwnerFrame() {
    if (!session.ownerFrameId) {
      throw new Error("\u6CA1\u6709\u627E\u5230\u5F52\u6863\u5185\u5BB9\u6240\u5C5E\u7684\u9876\u5C42\u539F\u578B Frame");
    }
    const node = await figma.getNodeByIdAsync(session.ownerFrameId);
    if (!node || node.type !== "FRAME" || !isArchivableFrame(node)) {
      throw new Error("\u7528\u4E8E\u76EE\u6807\u5173\u8054\u7684\u9876\u5C42\u539F\u578B Frame \u5DF2\u4E0D\u5B58\u5728");
    }
    return node;
  }
  async function requireTempNode() {
    if (!session.temp) {
      throw new Error("\u751F\u6210\u5185\u5BB9\u5DF2\u4E0D\u5B58\u5728\uFF0C\u8BF7\u91CD\u65B0\u751F\u6210");
    }
    const node = await figma.getNodeByIdAsync(session.temp.nodeId);
    if (!isSceneNode2(node)) {
      clearTempIndex(session.temp.nodeId);
      session.temp = void 0;
      throw new Error("\u751F\u6210\u5185\u5BB9\u5DF2\u88AB\u5220\u9664\uFF0C\u8BF7\u91CD\u65B0\u751F\u6210");
    }
    const record = readTempRecord(node);
    if (!record) {
      clearTempIndex(session.temp.nodeId);
      session.temp = void 0;
      throw new Error("\u751F\u6210\u5185\u5BB9\u6807\u8BC6\u5DF2\u4E22\u5931\uFF0C\u8BF7\u91CD\u65B0\u751F\u6210");
    }
    return node;
  }
  async function removeCurrentTemp() {
    if (session.temp) {
      const node = await figma.getNodeByIdAsync(session.temp.nodeId);
      if (node && "remove" in node) node.remove();
      clearTempIndex(session.temp.nodeId);
    }
    session.temp = void 0;
  }
  async function postSnapshot() {
    const selection = await selectionForSnapshot();
    const snapshot = {
      currentPageId: figma.currentPage.id,
      currentPageName: figma.currentPage.name,
      selection,
      form: session.form,
      binding: session.binding,
      pageUpdateLogBinding: session.pageUpdateLogBinding,
      candidates: session.candidates.map((candidate) => ({
        ...candidate,
        isExact: false
      })),
      temp: session.temp,
      stage: session.generating ? "generating" : session.temp ? "ready-to-copy" : "editing",
      openingTarget: session.openingTarget,
      notice: session.notice,
      error: session.error
    };
    postMessage({ type: "SNAPSHOT", snapshot });
  }
  async function selectionForSnapshot() {
    if (session.temp && session.sourceNodeId) {
      const source = await figma.getNodeByIdAsync(session.sourceNodeId);
      const owner = session.ownerFrameId ? await figma.getNodeByIdAsync(session.ownerFrameId) : void 0;
      if (isSceneNode2(source) && owner?.type === "FRAME") {
        return {
          status: "valid",
          nodeId: source.id,
          name: source.name,
          nodeType: source.type,
          pageName: findOwningPage(owner)?.name,
          ownerFrameId: owner.id,
          ownerFrameName: owner.name,
          message: "\u5DF2\u751F\u6210\u5F85\u590D\u5236\u5185\u5BB9"
        };
      }
      return {
        status: "valid",
        nodeId: session.temp.contentNodeId,
        name: session.temp.contentNodeName,
        pageName: owner?.type === "FRAME" ? findOwningPage(owner)?.name : void 0,
        ownerFrameId: session.temp.sourceNodeId,
        ownerFrameName: session.temp.sourceFrameName,
        message: "\u5DF2\u751F\u6210\u5F85\u590D\u5236\u5185\u5BB9"
      };
    }
    return readSelection().summary;
  }
  function postMessage(message) {
    figma.ui.postMessage(message);
  }
  function errorMessage2(error) {
    return error instanceof Error ? error.message : String(error);
  }
  function isSceneNode2(node) {
    return Boolean(node && "visible" in node && "remove" in node);
  }
})();
//# sourceMappingURL=code.js.map
