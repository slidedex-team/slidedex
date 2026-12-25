import type { Container } from "../../core/container.js";
import { accessBlock } from "../access/access.js";
import { bannedText } from "../moderation/moderation.js";
import { pauseBlock } from "../ops/pause.js";

/** O motivo para o bot não fazer um pedido do site agora, no texto do site (sem as marcas do Discord). undefined: pode. */
export async function siteBlock(container: Pick<Container, "access" | "config" | "moderation" | "pauses" | "permissions">, userId: string, now = Date.now()): Promise<string | undefined> {
  const ban = container.permissions.isOwner(userId) ? undefined : await container.moderation?.banOf(userId, null, now);
  const reason = ban ? bannedText(ban) : ((await accessBlock(container, userId)) ?? (await pauseBlock(container, "site", userId, now)));
  return reason
    ?.replace(/^(🔒|🛑|⏸️) /u, "")
    .replace(/ \(<t:\d+:R>\)/g, "")
    .replace(/<t:(\d+):\w>/g, (_, seconds: string) => "às " + new Date(Number(seconds) * 1000).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(", ", " de ").replace(/^(\S+) de (\S+)$/, "$2 de $1"));
}
