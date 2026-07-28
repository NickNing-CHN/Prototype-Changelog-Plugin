export const CHANGELOG_COMPONENT_KEY =
  "5066326dbc9ea07d30434abe6436382729ad5f99";

export const CHANGELOG_CONTAINER_COMPONENT_KEY =
  "89fca6ef60dd6e9ee2e52e152ac9d78cd9bdde81";

export const PAGE_UPDATE_LOG_COMPONENT_KEY =
  "1f0ba794b3e3695f9cd998d953df5d52a7d12c4d";

export const PAGE_UPDATE_LOG_DETAIL_COMPONENT_KEY =
  "abd5613cc8bb31fb0254f58bbd78636b0369628f";

export const PLUGIN_DATA_KEYS = {
  binding: "prototypeChangelog.binding.v1",
  bindingIndex: "prototypeChangelog.bindingIndex.v1",
  settings: "prototypeChangelog.settings.v1",
  pendingTargetBinding:
    "prototypeChangelog.pendingTargetBinding.v1",
  fileIdentity: "prototypeChangelog.fileIdentity.v1",
  componentNodeId: "prototypeChangelog.componentNodeId.v1",
  changelogContainerComponentNodeId:
    "prototypeChangelog.changelogContainerComponentNodeId.v1",
  pageUpdateLogComponentNodeId:
    "prototypeChangelog.pageUpdateLogComponentNodeId.v1",
  pageUpdateLogBinding: "prototypeChangelog.pageUpdateLogBinding.v1",
  projectUpdateLogBinding:
    "prototypeChangelog.projectUpdateLogBinding.v1",
  pageUpdateLogDetailComponentNodeId:
    "prototypeChangelog.pageUpdateLogDetailComponentNodeId.v1",
  pageUpdateLogDetailRecord:
    "prototypeChangelog.pageUpdateLogDetailRecord.v1",
  logNamePreference:
    "prototypeChangelog.logNamePreference.v1",
  componentFingerprints:
    "prototypeChangelog.componentFingerprints.v1",
  pendingComponentUpdates:
    "prototypeChangelog.pendingComponentUpdates.v1",
  temp: "prototypeChangelog.temp.v1",
  tempIndex: "prototypeChangelog.tempIndex.v1",
} as const;

export const PROJECT_UPDATE_LOG_PAGE_NAME = "change log";

export const CLIENT_STORAGE_KEYS = {
  draftPrefix: "prototypeChangelog.draft.v1",
  wecomWebhook: "prototypeChangelog.wecomWebhook.v1",
  wecomRobots: "prototypeChangelog.wecomRobots.v2",
} as const;

export const WECOM_ROBOT_LIMIT = 5;
export const DEFAULT_WECOM_ROBOT_NAME = "默认群机器人";

export const LAYER_NAMES = {
  changelog: "changelog",
  changelogContainer: "Changelog",
  changelogContainerSlot: "Slot",
  changelogFrameName: "Frame name",
  goTo: "go-to",
  number: "Number",
  body: "Body text",
  date: "date",
  linkContainer: "Link",
  linkText: "Text",
  creatorContainer: "Creator",
  creatorName: "Name",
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
  prototypeSlot: "Protpype Container",
  pageNameAliases: ["pagename", "Page Name", "Frame ID"],
} as const;
