export interface WecomUpdateDetail {
  title: string;
  content: string;
  frameName: string;
  frameUrl: string;
}

interface WecomUpdateMessageInput {
  pageUrl: string;
  details: WecomUpdateDetail[];
  sentAt: string;
  senderName?: string;
}

export const WECOM_MARKDOWN_V2_MAX_BYTES = 4096;

export function formatWecomUpdateMessage(
  input: WecomUpdateMessageInput,
): string {
  const sections = input.details.map((detail, index) =>
    [
      `**${index + 1}. ${escapeWecomMarkdown(detail.title)}** ｜ [去查看](${detail.frameUrl})`,
      "",
      formatWecomContent(detail.content),
    ].join("\n"),
  );

  return [
    `**Figma 原型更新通知 ${escapeWecomMarkdown(input.sentAt)}**`,
    "",
    `> 本次共 **${input.details.length}** 条更新记录 ｜ [查看完整变更记录](${input.pageUrl})`,
    "",
    sections.join("\n\n---\n\n"),
    ...(input.senderName
      ? [
          "",
          `发送人：${escapeWecomMarkdown(input.senderName)}`,
        ]
      : []),
  ].join("\n");
}

export function formatWecomContent(value: string): string {
  return value
    .split(/\r?\n/)
    .map((line) => {
      const unordered = line.match(
        /^\s*(?:[-*+]|\u2022|\u25e6|\u25aa)\s+(.*)$/,
      );
      if (unordered) {
        return `- ${escapeWecomMarkdown(unordered[1] ?? "")}`;
      }
      const ordered = line.match(/^\s*(\d+)[.)]\s+(.*)$/);
      if (ordered) {
        return `${ordered[1]}. ${escapeWecomMarkdown(ordered[2] ?? "")}`;
      }
      return escapeWecomMarkdown(line);
    })
    .join("\n");
}

export function escapeWecomMarkdown(value: string): string {
  return value.replace(
    /([\\`*_[\]()#+\-.!|>])/g,
    "\\$1",
  );
}

export function utf8ByteLength(value: string): number {
  let bytes = 0;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x7f) {
      bytes += 1;
    } else if (code <= 0x7ff) {
      bytes += 2;
    } else if (
      code >= 0xd800 &&
      code <= 0xdbff &&
      index + 1 < value.length &&
      value.charCodeAt(index + 1) >= 0xdc00 &&
      value.charCodeAt(index + 1) <= 0xdfff
    ) {
      bytes += 4;
      index += 1;
    } else {
      bytes += 3;
    }
  }
  return bytes;
}
