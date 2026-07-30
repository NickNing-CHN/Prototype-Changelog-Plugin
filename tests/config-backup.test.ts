import { describe, expect, it } from "vitest";
import {
  CONFIG_BACKUP_KIND,
  CONFIG_BACKUP_VERSION,
  parseConfigBackup,
  type PluginConfigBackup,
} from "../src/shared/config-backup";
import { SCHEMA_VERSION } from "../src/shared/types";

const backup: PluginConfigBackup = {
  kind: CONFIG_BACKUP_KIND,
  version: CONFIG_BACKUP_VERSION,
  exportedAt: "2026-07-24T10:20:30.000Z",
  pluginId: "1662367851047542867",
  settings: {
    changelogProjectUrl:
      "https://www.figma.com/design/file-key/Change-Log",
  },
  wecomRobots: [
    {
      id: "robot-1",
      name: "商品群",
      webhookUrl:
        "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=test",
    },
  ],
  bindingIndex: [
    {
      schemaVersion: SCHEMA_VERSION,
      archiveKey: "archive-1",
      sourceFileIdentity: "file-1",
      sourceNodeId: "1:2",
      sourceFrameName: "商品详情",
      targetUrl:
        "https://www.figma.com/design/file-key/Change-Log?node-id=3-4",
      targetFileKey: "file-key",
      targetNodeId: "3:4",
      targetFileName: "Change Log",
      createdAt: "2026-07-24T10:00:00.000Z",
      updatedAt: "2026-07-24T10:10:00.000Z",
    },
  ],
  projectUpdateLogBinding: {
    schemaVersion: SCHEMA_VERSION,
    pageId: "0:1",
    pageName: "Change Log",
    nodeId: "3:4",
    nodeName: "Page Update Log",
    targetUrl:
      "https://www.figma.com/design/file-key/Prototype?node-id=3-4",
    targetFileKey: "file-key",
    createdAt: "2026-07-24T10:00:00.000Z",
    updatedAt: "2026-07-24T10:10:00.000Z",
  },
  pageUpdateLogBindings: [],
};

describe("parseConfigBackup", () => {
  it("parses a complete versioned backup", () => {
    expect(parseConfigBackup(JSON.stringify(backup))).toEqual({
      ok: true,
      backup,
    });
  });

  it("rejects malformed JSON", () => {
    expect(parseConfigBackup("{")).toEqual({
      ok: false,
      error: "配置文件不是有效的 JSON 文件",
    });
  });

  it("rejects unrelated JSON files", () => {
    expect(
      parseConfigBackup(JSON.stringify({ kind: "other" })),
    ).toEqual({
      ok: false,
      error: "这不是 Prototype Changelog 配置文件",
    });
  });

  it("rejects unsupported versions", () => {
    expect(
      parseConfigBackup(
        JSON.stringify({ ...backup, version: 3 }),
      ),
    ).toEqual({
      ok: false,
      error: "暂不支持此配置文件版本：3",
    });
  });

  it("migrates a version 1 webhook to the first robot", () => {
    const {
      wecomRobots: _wecomRobots,
      ...common
    } = backup;
    const legacy = {
      ...common,
      version: 1,
      wecomWebhook:
        "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=legacy",
    };

    expect(parseConfigBackup(JSON.stringify(legacy))).toMatchObject({
      ok: true,
      backup: {
        version: CONFIG_BACKUP_VERSION,
        wecomRobots: [
          {
            id: "legacy-default-robot",
            name: "默认群机器人",
            webhookUrl:
              "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=legacy",
          },
        ],
      },
    });
  });

  it("rejects damaged binding records", () => {
    const damaged = {
      ...backup,
      bindingIndex: [
        {
          ...backup.bindingIndex[0],
          targetUrl: undefined,
        },
      ],
    };
    expect(parseConfigBackup(JSON.stringify(damaged))).toEqual({
      ok: false,
      error: "配置文件内容不完整或已损坏",
    });
  });
});
