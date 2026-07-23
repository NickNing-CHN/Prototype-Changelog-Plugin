export const CHANGELOG_COMPONENT_KEY =
  "5066326dbc9ea07d30434abe6436382729ad5f99";

export const PAGE_UPDATE_LOG_COMPONENT_KEY =
  "1f0ba794b3e3695f9cd998d953df5d52a7d12c4d";

export const PAGE_UPDATE_LOG_DETAIL_COMPONENT_KEY =
  "abd5613cc8bb31fb0254f58bbd78636b0369628f";

export const PLUGIN_DATA_KEYS = {
  binding: "prototypeChangelog.binding.v1",
  bindingIndex: "prototypeChangelog.bindingIndex.v1",
  fileIdentity: "prototypeChangelog.fileIdentity.v1",
  componentNodeId: "prototypeChangelog.componentNodeId.v1",
  pageUpdateLogBinding: "prototypeChangelog.pageUpdateLogBinding.v1",
  pageUpdateLogDetailComponentNodeId:
    "prototypeChangelog.pageUpdateLogDetailComponentNodeId.v1",
  pageUpdateLogDetailRecord:
    "prototypeChangelog.pageUpdateLogDetailRecord.v1",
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
  pageUpdateLog: "Page Update Log",
  pageUpdateLogSlot: "Slot",
  pageUpdateLogDetail: "PageUpdateLogDetail",
  pageUpdateFrameName: "Frame Name",
  pageUpdateDate: "date",
  pageUpdateBody: "Body text",
  pageUpdateReferenceContainer: "Changelog Link",
  pageUpdateReferenceText: "link",
  pageUpdateChangelogLink: "Changelog Link",
} as const;

export const COMPONENT_PROPERTY_NAMES = {
  showReference: "Show reference",
  latest: "Latest",
  prototypeSlot: "Protpype Container",
} as const;
