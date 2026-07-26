import { describe, expect, it } from "vitest";
import {
  escapeWecomMarkdown,
  formatWecomContent,
  formatWecomUpdateMessage,
  utf8ByteLength,
} from "../src/shared/wecom-message";

describe("formatWecomUpdateMessage", () => {
  it("formats multiple details and hides links behind 去查看", () => {
    const message = formatWecomUpdateMessage({
      pageUrl: "https://figma.example/page",
      sentAt: "2026/07/24 14:08:09",
      senderName: "Nick",
      details: [
        {
          title: "商品详情",
          content: "增加成色说明",
          frameName: "商品详情",
          frameUrl: "https://figma.example/frame-1",
        },
        {
          title: "销售开单",
          content: "优化价格校验",
          frameName: "销售开单",
          frameUrl: "https://figma.example/frame-2",
        },
      ],
    });

    expect(message).toContain(
      "**Figma 原型更新通知 2026/07/24 14:08:09**",
    );
    expect(message).not.toContain(
      "# Figma 原型更新通知 2026/07/24 14:08:09",
    );
    expect(message).toContain("> 本次共 **2** 条更新记录");
    expect(message).toContain(
      "> 本次共 **2** 条更新记录 ｜ [查看完整变更记录](https://figma.example/page)",
    );
    expect(message).toContain(
      "**1. 商品详情** ｜ [去查看](https://figma.example/frame-1)",
    );
    expect(message).toContain("增加成色说明");
    expect(message).toContain(
      "[去查看](https://figma.example/frame-1)",
    );
    expect(message).not.toContain("**更新内容**");
    expect(message).not.toContain("**页面名称：**");
    expect(message).toContain("发送人：Nick");
    expect(message).not.toContain("![更新记录预览]");
  });

  it("omits the sender line when Figma does not return a name", () => {
    const message = formatWecomUpdateMessage({
      pageUrl: "https://figma.example/page",
      sentAt: "2026/07/24 14:08:09",
      details: [
        {
          title: "商品详情",
          content: "增加成色说明",
          frameName: "商品详情",
          frameUrl: "https://figma.example/frame-1",
        },
      ],
    });

    expect(message).not.toContain("发送人：");
    expect(message).not.toContain("未知用户");
    expect(message).not.toContain("查看按功能完整变更记录");
  });

  it("escapes markdown syntax in dynamic text", () => {
    expect(escapeWecomMarkdown("新品 [A]*")).toBe(
      "新品 \\[A\\]\\*",
    );
  });

  it("preserves unordered and ordered list formatting", () => {
    expect(
      formatWecomContent(
        "• 增加商品成色\n- 优化价格校验\n1. 完成初审",
      ),
    ).toBe(
      "- 增加商品成色\n- 优化价格校验\n1. 完成初审",
    );
  });
});

describe("utf8ByteLength", () => {
  it("counts ASCII, Chinese and surrogate pairs", () => {
    expect(utf8ByteLength("A中😀")).toBe(8);
  });
});
