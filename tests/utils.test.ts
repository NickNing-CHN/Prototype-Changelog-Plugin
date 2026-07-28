import { describe, expect, it } from "vitest";

import {
  dedupeByTargetUrl,
  emptyForm,
  findArchiveOwnerFrameIndex,
  formatLocalDateTime,
  isProjectUpdateLogPageName,
  isSupportedFrameAncestorPath,
  makeFigmaNodeUrl,
  parseFigmaTargetUrl,
  propertyDisplayName,
  removeFigmaNodeTarget,
  replaceFigmaTargetNodeId,
  validateForm,
  validateWecomWebhookUrl,
} from "../src/shared/utils";

describe("emptyForm", () => {
  it("defaults new archives to editable layers", () => {
    expect(emptyForm().archiveMode).toBe("layer");
  });

  it("defaults log names to the selected frame name", () => {
    expect(emptyForm()).toMatchObject({
      logNameMode: "frame",
      customLogName: "",
    });
  });
});

describe("isProjectUpdateLogPageName", () => {
  it("matches the project log Page name without case or outer spaces", () => {
    expect(isProjectUpdateLogPageName("change log")).toBe(true);
    expect(isProjectUpdateLogPageName(" Change Log ")).toBe(true);
    expect(isProjectUpdateLogPageName("changelog")).toBe(false);
  });
});

describe("validateForm", () => {
  it("accepts body text without a version field", () => {
    expect(
      validateForm({
        ...emptyForm(),
        bodyText: "更新内容",
        linkTitle: "",
        linkUrl: "",
      }),
    ).toEqual({});
  });

  it("requires both reference fields", () => {
    expect(
      validateForm({
        ...emptyForm(),
        bodyText: "更新内容",
        linkTitle: "需求文档",
        linkUrl: "",
      }).linkUrl,
    ).toBeTruthy();
  });

  it("rejects an unsupported URL format", () => {
    const result = validateForm({
      ...emptyForm(),
      bodyText: "更新内容",
      linkTitle: "需求文档",
      linkUrl: "javascript:alert(1)",
    });
    expect(result.linkUrl).toBeTruthy();
  });

  it("requires update body text", () => {
    expect(
      validateForm({
        ...emptyForm(),
        bodyText: "",
        linkTitle: "",
        linkUrl: "",
      }).bodyText,
    ).toBeTruthy();
  });

  it("requires a name only when manual naming is selected", () => {
    expect(
      validateForm({
        ...emptyForm(),
        bodyText: "更新内容",
        logNameMode: "custom",
      }).customLogName,
    ).toBeTruthy();
    expect(
      validateForm({
        ...emptyForm(),
        bodyText: "更新内容",
        logNameMode: "custom",
        customLogName: "商品详情",
      }).customLogName,
    ).toBeUndefined();
  });
});

describe("parseFigmaTargetUrl", () => {
  it("parses a Figma selection link", () => {
    expect(
      parseFigmaTargetUrl(
        "https://www.figma.com/design/abc123/Change-Log?node-id=12-34&t=test",
      ),
    ).toMatchObject({
      fileKey: "abc123",
      fileName: "Change-Log",
      nodeId: "12:34",
      kind: "node",
    });
  });

  it("parses the reported link without browser URL APIs", () => {
    const originalUrl = globalThis.URL;
    try {
      Object.defineProperty(globalThis, "URL", {
        configurable: true,
        value: undefined,
      });

      expect(
        parseFigmaTargetUrl(
          "https://www.figma.com/design/E6NEa5f8Oqo6f9lpJHJKvb/Untitled?node-id=1-87&t=FYEjFDLaTJnx7ZsO-11",
        ),
      ).toMatchObject({
        fileKey: "E6NEa5f8Oqo6f9lpJHJKvb",
        fileName: "Untitled",
        nodeId: "1:87",
        kind: "node",
      });
    } finally {
      Object.defineProperty(globalThis, "URL", {
        configurable: true,
        value: originalUrl,
      });
    }
  });

  it("accepts legacy file links and links without a protocol", () => {
    expect(
      parseFigmaTargetUrl(
        "https://www.figma.com/file/legacy123/Change-Log?node-id=1-2",
      ),
    ).toMatchObject({
      fileKey: "legacy123",
      nodeId: "1:2",
    });
    expect(
      parseFigmaTargetUrl("www.figma.com/design/abc123/Change-Log"),
    ).toMatchObject({
      fileKey: "abc123",
    });
  });

  it("converts prototype links to editable design links", () => {
    expect(
      parseFigmaTargetUrl(
        "https://www.figma.com/proto/abc123/Prototype?node-id=5-9",
      )?.url,
    ).toContain("figma.com/design/abc123/Prototype");
  });

  it("rejects non-design and non-Figma links", () => {
    expect(
      parseFigmaTargetUrl("https://www.figma.com/board/abc123/Test"),
    ).toBeUndefined();
    expect(
      parseFigmaTargetUrl("https://example.com/design/abc123/Test"),
    ).toBeUndefined();
  });
});

describe("validateWecomWebhookUrl", () => {
  it("accepts the official WeCom group webhook endpoint", () => {
    expect(
      validateWecomWebhookUrl(
        "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=example-key",
      ),
    ).toEqual({
      ok: true,
      url: "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=example-key",
    });
  });

  it("rejects non-WeCom hosts and missing keys", () => {
    expect(
      validateWecomWebhookUrl(
        "https://example.com/cgi-bin/webhook/send?key=example-key",
      ).ok,
    ).toBe(false);
    expect(
      validateWecomWebhookUrl(
        "https://qyapi.weixin.qq.com/cgi-bin/webhook/send",
      ).ok,
    ).toBe(false);
  });
});

describe("shared helpers", () => {
  it("formats a local date and time to seconds", () => {
    expect(
      formatLocalDateTime(new Date(2026, 6, 23, 9, 8, 7)),
    ).toBe("2026/07/23 09:08:07");
  });

  it("replaces the node id in a Figma selection link", () => {
    expect(
      replaceFigmaTargetNodeId(
        "https://www.figma.com/design/file-key/File?node-id=13-321&t=abc",
        "42:99",
      ),
    ).toBe(
      "https://www.figma.com/design/file-key/File?node-id=42-99&t=abc",
    );
  });

  it("removes a stale node target from a project navigation URL", () => {
    expect(
      removeFigmaNodeTarget(
        "https://www.figma.com/design/file-key/File?node-id=13-321&t=abc#section",
      ),
    ).toBe("https://www.figma.com/design/file-key/File?t=abc");
    expect(
      removeFigmaNodeTarget(
        "https://www.figma.com/design/file-key/File?t=abc&node_id=13-321",
      ),
    ).toBe("https://www.figma.com/design/file-key/File?t=abc");
  });

  it("builds a current-file selection link", () => {
    expect(
      makeFigmaNodeUrl("file-key", "13:321", "商品管理"),
    ).toBe(
      "https://www.figma.com/design/file-key/%E5%95%86%E5%93%81%E7%AE%A1%E7%90%86?node-id=13-321",
    );
  });

  it("reads the display portion of a component property", () => {
    expect(propertyDisplayName("Show reference#1:0")).toBe("Show reference");
  });

  it("deduplicates candidate target URLs", () => {
    expect(
      dedupeByTargetUrl([
        { targetUrl: "a", value: 1 },
        { targetUrl: "a", value: 2 },
        { targetUrl: "b", value: 3 },
      ]),
    ).toEqual([
      { targetUrl: "a", value: 1 },
      { targetUrl: "b", value: 3 },
    ]);
  });

  it("allows frames organized by one or more sections", () => {
    expect(isSupportedFrameAncestorPath(["PAGE"])).toBe(true);
    expect(isSupportedFrameAncestorPath(["SECTION", "PAGE"])).toBe(true);
    expect(
      isSupportedFrameAncestorPath(["SECTION", "SECTION", "PAGE"]),
    ).toBe(true);
  });

  it("rejects frames nested in layout or component containers", () => {
    expect(isSupportedFrameAncestorPath(["FRAME", "PAGE"])).toBe(false);
    expect(
      isSupportedFrameAncestorPath(["GROUP", "SECTION", "PAGE"]),
    ).toBe(false);
    expect(
      isSupportedFrameAncestorPath(["INSTANCE", "SECTION", "PAGE"]),
    ).toBe(false);
  });

  it("finds the outer prototype frame for a local selection", () => {
    expect(
      findArchiveOwnerFrameIndex([
        "TEXT",
        "INSTANCE",
        "GROUP",
        "FRAME",
        "SECTION",
        "PAGE",
      ]),
    ).toBe(3);
    expect(
      findArchiveOwnerFrameIndex([
        "FRAME",
        "GROUP",
        "FRAME",
        "SECTION",
        "PAGE",
      ]),
    ).toBe(2);
  });

  it("supports top-level components and component instances", () => {
    expect(
      findArchiveOwnerFrameIndex([
        "COMPONENT",
        "SECTION",
        "PAGE",
      ]),
    ).toBe(0);
    expect(
      findArchiveOwnerFrameIndex([
        "TEXT",
        "INSTANCE",
        "PAGE",
      ]),
    ).toBe(1);
  });

  it("keeps using the outer prototype frame for nested instances", () => {
    expect(
      findArchiveOwnerFrameIndex([
        "TEXT",
        "INSTANCE",
        "FRAME",
        "PAGE",
      ]),
    ).toBe(2);
  });

  it("rejects local content without a page-level prototype frame", () => {
    expect(
      findArchiveOwnerFrameIndex(["TEXT", "GROUP", "SECTION", "PAGE"]),
    ).toBe(-1);
  });
});
