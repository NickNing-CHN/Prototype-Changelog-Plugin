import {
  DEFAULT_WECOM_ROBOT_NAME,
  WECOM_ROBOT_LIMIT,
} from "./constants";
import type { WecomRobot } from "./types";
import { validateWecomWebhookUrl } from "./utils";

export function normalizeWecomRobots(
  robots: readonly WecomRobot[],
): WecomRobot[] {
  const webhookKeys = new Set<string>();
  const ids = new Set<string>();
  const usedNames = new Set<string>();
  const result: WecomRobot[] = [];

  for (const robot of robots) {
    if (result.length >= WECOM_ROBOT_LIMIT) break;
    const validation = validateWecomWebhookUrl(robot.webhookUrl);
    const id = robot.id.trim();
    const webhookKey = validation.ok
      ? wecomWebhookIdentity(validation.url)
      : "";
    if (
      !id ||
      ids.has(id) ||
      !validation.ok ||
      !webhookKey ||
      webhookKeys.has(webhookKey)
    ) {
      continue;
    }

    ids.add(id);
    webhookKeys.add(webhookKey);
    const requestedName = robot.name.trim();
    const name =
      requestedName || nextAvailableDefaultName(usedNames);
    usedNames.add(name);
    result.push({
      id,
      name,
      webhookUrl: validation.url,
    });
  }

  return result;
}

export function hasDuplicateWecomWebhook(
  robots: readonly WecomRobot[],
  webhookUrl: string,
  excludedId?: string,
): boolean {
  const identity = wecomWebhookIdentity(webhookUrl);
  return Boolean(
    identity &&
      robots.some(
        (robot) =>
          robot.id !== excludedId &&
          wecomWebhookIdentity(robot.webhookUrl) === identity,
      ),
  );
}

export function nextDefaultWecomRobotName(
  robots: readonly WecomRobot[],
  excludedId?: string,
): string {
  return nextAvailableDefaultName(
    new Set(
      robots
        .filter((robot) => robot.id !== excludedId)
        .map((robot) => robot.name),
    ),
  );
}

export function maskWecomWebhookUrl(webhookUrl: string): string {
  const key = wecomWebhookIdentity(webhookUrl);
  return key ? `Webhook ···${key.slice(-6)}` : "Webhook 已配置";
}

export function wecomWebhookIdentity(webhookUrl: string): string {
  return webhookUrl.match(/[?&]key=([^&#]+)/i)?.[1] ?? "";
}

function nextAvailableDefaultName(used: Set<string>): string {
  if (!used.has(DEFAULT_WECOM_ROBOT_NAME)) {
    return DEFAULT_WECOM_ROBOT_NAME;
  }
  for (let index = 2; index <= WECOM_ROBOT_LIMIT; index += 1) {
    const candidate = `${DEFAULT_WECOM_ROBOT_NAME} ${index}`;
    if (!used.has(candidate)) return candidate;
  }
  return `${DEFAULT_WECOM_ROBOT_NAME} ${used.size + 1}`;
}
