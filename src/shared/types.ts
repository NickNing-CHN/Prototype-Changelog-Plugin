export const SCHEMA_VERSION = "1" as const;

export type SelectionStatus =
  | "valid"
  | "none"
  | "multiple"
  | "wrong-type"
  | "nested";

export type WorkflowStage = "editing" | "generating" | "ready-to-copy";
export type PageUpdateLogAutoStatus =
  | "idle"
  | "scanning"
  | "not-found"
  | "creating";
export type ProjectUpdateLogAutoStatus =
  | "idle"
  | "binding"
  | "creating-page"
  | "creating-log";
export type ComponentUpdateStatus =
  | "idle"
  | "checking"
  | "update-available"
  | "updating"
  | "current";

export interface ComponentUpdateState {
  status: ComponentUpdateStatus;
  changedLabels: string[];
}

export interface PluginSettings {
  changelogProjectUrl: string;
}

export interface ArchiveForm {
  bodyText: string;
  linkTitle: string;
  linkUrl: string;
}

export interface FormErrors {
  bodyText?: string;
  linkTitle?: string;
  linkUrl?: string;
}

export interface SelectionSummary {
  status: SelectionStatus;
  nodeId?: string;
  name?: string;
  nodeType?: string;
  pageName?: string;
  ownerFrameId?: string;
  ownerFrameName?: string;
  message: string;
}

export type TargetKind = "file" | "page" | "node";

export interface ParsedTarget {
  url: string;
  fileKey: string;
  nodeId?: string;
  fileName: string;
  kind: TargetKind;
}

export interface BindingRecord {
  schemaVersion: typeof SCHEMA_VERSION;
  archiveKey: string;
  sourceFileIdentity: string;
  sourceNodeId: string;
  sourceFrameName: string;
  targetUrl: string;
  targetFileKey: string;
  targetNodeId?: string;
  targetFileName: string;
  createdAt: string;
  updatedAt: string;
}

export interface BindingCandidate extends BindingRecord {
  isExact: boolean;
}

export interface PageUpdateLogBindingRecord {
  schemaVersion: typeof SCHEMA_VERSION;
  pageId: string;
  pageName: string;
  nodeId: string;
  nodeName: string;
  targetUrl: string;
  targetFileKey: string;
  createdAt: string;
  updatedAt: string;
}

export interface TempRecord {
  schemaVersion: typeof SCHEMA_VERSION;
  nodeId: string;
  sourceFileIdentity: string;
  contentNodeId: string;
  contentNodeName: string;
  sourceNodeId: string;
  sourceFrameName: string;
  targetUrl: string;
  archiveKey: string;
  createdAt: string;
  archiveDate?: string;
  bodyText?: string;
  referenceTitle?: string;
  referenceUrl?: string;
  kind?: "archive" | "initial-container";
}

export interface AppSnapshot {
  currentPageId: string;
  currentPageName: string;
  selection: SelectionSummary;
  form: ArchiveForm;
  binding?: BindingRecord;
  pageUpdateLogBinding?: PageUpdateLogBindingRecord;
  pageUpdateLogAutoStatus: PageUpdateLogAutoStatus;
  projectUpdateLogBinding?: PageUpdateLogBindingRecord;
  projectUpdateLogAutoStatus: ProjectUpdateLogAutoStatus;
  componentUpdate: ComponentUpdateState;
  settings: PluginSettings;
  candidates: BindingCandidate[];
  temp?: TempRecord;
  stage: WorkflowStage;
  openingTarget: boolean;
  notice?: string;
  error?: string;
}

export type UiToPluginMessage =
  | { type: "UI_READY" }
  | { type: "SAVE_FORM"; form: ArchiveForm }
  | { type: "CLEAR_FORM" }
  | { type: "BIND_TARGET"; targetUrl: string }
  | { type: "BIND_PAGE_UPDATE_LOG"; targetUrl: string }
  | { type: "AUTO_BIND_PAGE_UPDATE_LOG" }
  | { type: "CREATE_PAGE_UPDATE_LOG" }
  | { type: "BIND_PROJECT_UPDATE_LOG"; targetUrl: string }
  | { type: "AUTO_BIND_PROJECT_UPDATE_LOG" }
  | { type: "REVEAL_PROJECT_UPDATE_LOG" }
  | { type: "CHECK_COMPONENT_UPDATES" }
  | { type: "APPLY_COMPONENT_UPDATES" }
  | { type: "SAVE_SETTINGS"; settings: PluginSettings }
  | { type: "OPEN_CHANGELOG_PROJECT" }
  | { type: "CREATE_CHANGELOG_CONTAINER" }
  | { type: "USE_CANDIDATE"; archiveKey: string }
  | {
      type: "GENERATE";
      form: ArchiveForm;
      targetUrl?: string;
      pageUpdateLogUrl?: string;
    }
  | { type: "RESELECT_TEMP" }
  | { type: "DELETE_TEMP" }
  | { type: "REGENERATE"; form: ArchiveForm }
  | { type: "OPEN_TARGET" }
  | { type: "OPEN_BOUND_TARGET" }
  | { type: "REVEAL_PAGE_UPDATE_LOG" }
  | { type: "CLEAR_BINDING" };

export type PluginToUiMessage =
  | { type: "SNAPSHOT"; snapshot: AppSnapshot }
  | { type: "COPY_TEXT"; text: string }
  | { type: "FOCUS_FIELD"; field: keyof FormErrors };
