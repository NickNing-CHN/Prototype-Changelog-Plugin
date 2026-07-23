import { describe, expect, it } from "vitest";

import {
  dedupeByTargetUrl,
  findArchiveOwnerFrameIndex,
  formatLocalDate,
  isSupportedFrameAncestorPath,
  parseFigmaTargetUrl,
  propertyDisplayName,
  sanitizeVersionInput,
  validateForm,
} from "../src/shared/utils";

describe("validateForm", () => {
  it("preserves version-like numbers", () => {
    expect(
      validateForm({
        number: "2.0.1",
        bodyText: "更新内容",
        linkTitle: "",
        linkUrl: "",
      }),
    ).toEqual({});
  });

  it("requires both reference fields", () => {
    expect(
      validateForm({
        number: "2.0",
        bodyText: "更新内容",
        linkTitle: "需求文档",
        linkUrl: "",
      }).linkUrl,
    ).toBeTruthy();
  });

  it("rejects unsupported version and URL formats", () => {
    const result = validateForm({
      number: "v2",
      bodyText: "更新内容",
      linkTitle: "需求文档",
      linkUrl: "javascript:alert(1)",
    });
    expect(result.number).toBeTruthy();
    expect(result.linkUrl).toBeTruthy();
  });

  it("filters version input to digits and English periods", () => {
    expect(sanitizeVersionInput("v 2。4.0-beta")).toBe("2.4.0");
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

describe("shared helpers", () => {
  it("formats a local calendar date", () => {
    expect(formatLocalDate(new Date(2026, 6, 23))).toBe("2026/07/23");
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

  it("rejects local content without a page-level prototype frame", () => {
    expect(
      findArchiveOwnerFrameIndex(["TEXT", "GROUP", "SECTION", "PAGE"]),
    ).toBe(-1);
  });
});
