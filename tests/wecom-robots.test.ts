import { describe, expect, it } from "vitest";
import {
  hasDuplicateWecomWebhook,
  maskWecomWebhookUrl,
  nextDefaultWecomRobotName,
  normalizeWecomRobots,
} from "../src/shared/wecom-robots";

const webhook = (key: string, prefix = "") =>
  `https://qyapi.weixin.qq.com/cgi-bin/webhook/send?${prefix}key=${key}`;

describe("WeCom robot helpers", () => {
  it("normalizes names and removes duplicate webhook keys", () => {
    expect(
      normalizeWecomRobots([
        {
          id: "robot-1",
          name: "",
          webhookUrl: webhook("same"),
        },
        {
          id: "robot-2",
          name: "",
          webhookUrl: webhook("same", "source=plugin&"),
        },
        {
          id: "robot-3",
          name: "",
          webhookUrl: webhook("other"),
        },
      ]),
    ).toEqual([
      {
        id: "robot-1",
        name: "默认群机器人",
        webhookUrl: webhook("same"),
      },
      {
        id: "robot-3",
        name: "默认群机器人 2",
        webhookUrl: webhook("other"),
      },
    ]);
  });

  it("allows an existing robot to keep its own webhook", () => {
    const robots = [
      {
        id: "robot-1",
        name: "商品群",
        webhookUrl: webhook("one"),
      },
      {
        id: "robot-2",
        name: "设计群",
        webhookUrl: webhook("two"),
      },
    ];

    expect(
      hasDuplicateWecomWebhook(robots, webhook("one"), "robot-1"),
    ).toBe(false);
    expect(
      hasDuplicateWecomWebhook(robots, webhook("one"), "robot-2"),
    ).toBe(true);
  });

  it("generates distinguishable default names and masks secrets", () => {
    const robots = [
      {
        id: "robot-1",
        name: "默认群机器人",
        webhookUrl: webhook("123456789"),
      },
    ];

    expect(nextDefaultWecomRobotName(robots)).toBe(
      "默认群机器人 2",
    );
    expect(maskWecomWebhookUrl(robots[0]!.webhookUrl)).toBe(
      "Webhook ···456789",
    );
  });
});
