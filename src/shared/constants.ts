export const CHANGELOG_COMPONENT_KEY =
  "5066326dbc9ea07d30434abe6436382729ad5f99";

export const PLUGIN_DATA_KEYS = {
  binding: "prototypeChangelog.binding.v1",
  bindingIndex: "prototypeChangelog.bindingIndex.v1",
  fileIdentity: "prototypeChangelog.fileIdentity.v1",
  componentNodeId: "prototypeChangelog.componentNodeId.v1",
  temp: "prototypeChangelog.temp.v1",
  tempIndex: "prototypeChangelog.tempIndex.v1",
} as const;

export const CLIENT_STORAGE_KEYS = {
  draftPrefix: "prototypeChangelog.draft.v1",
} as const;

export const LAYER_NAMES = {
  changelog: "changelog",
  number: "Number",
  body: "Body text",
  date: "date",
  linkContainer: "Link",
  linkText: "Text",
  slot: "Protpype Container",
} as const;

export const COMPONENT_PROPERTY_NAMES = {
  showReference: "Show reference",
  latest: "Latest",
  prototypeSlot: "Protpype Container",
} as const;
