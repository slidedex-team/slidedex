import { ContainerBuilder, ActionRowBuilder, type ButtonBuilder, type Guild, type MessageActionRowComponentBuilder } from "discord.js";
import type { Container } from "../../core/container.js";
import { attachment, COLORS, gallery, text, v2, type V2Payload } from "../ui/v2.js";
import { renderWirelessStatus, type WirelessCounts } from "../union-chat-render/index.js";
import { guildChats, UNION_ROOM_MAP } from "./service.js";

/**
 * A tela de comunicação sem fio (wireless_communication_status_screen.c) com os jogadores reais do servidor: em vez
 * dos grupos que o adaptador ouve (CountPlayersInGroupAndGetActivity), o que cada um está fazendo no bot agora.
 */
export type WirelessActivity = "battle" | "trade" | "minigame" | "chat" | "union";

/** Cada jogador conta uma vez, pela atividade mais "ocupada" (um jogo de link por vez, como no GBA). */
const PRIORITY: WirelessActivity[] = ["battle", "trade", "minigame", "chat", "union"];

export interface WirelessStatus extends WirelessCounts {
  minigame: number;
  chat: number;
}

/**
 * sActivityGroupInfo: batalhas e trocas nos grupos delas; Union Room (ACTIVITY_* | IN_UNION_ROOM), inclusive o
 * bate-papo (ACTIVITY_CHAT), no da Union Room; os minijogos (POKEMON_JUMP, BERRY_CRUSH, BERRY_PICK) só no total, que
 * soma tudo (UpdateCommunicationCounts com o BUGFIX da revisão 1.1).
 */
export function countWireless(entries: { userId: string; activity: WirelessActivity }[]): WirelessStatus {
  const best = new Map<string, WirelessActivity>();
  for (const entry of entries) {
    const current = best.get(entry.userId);
    if (!current || PRIORITY.indexOf(entry.activity) < PRIORITY.indexOf(current)) best.set(entry.userId, entry.activity);
  }
  const count = (activity: WirelessActivity) => [...best.values()].filter((value) => value === activity).length;
  const trade = count("trade");
  const battle = count("battle");
  const chat = count("chat");
  const union = count("union") + chat;
  const minigame = count("minigame");
  return { trade, battle, union, chat, minigame, total: trade + battle + union + minigame };
}

/** O que os jogadores do servidor estão fazendo agora (salas abertas no banco e quem está na Union Room). */
export async function wirelessEntries(container: Container, guild: Guild, now = Date.now()): Promise<{ userId: string; activity: WirelessActivity }[]> {
  const entries: { userId: string; activity: WirelessActivity }[] = [];
  const isMember = async (userId: string) => guild.members.cache.has(userId) || Boolean(await guild.members.fetch({ user: userId }).catch(() => undefined));
  for (const row of await container.campaigns.onMap(UNION_ROOM_MAP).catch(() => [])) {
    if (row.state.map === UNION_ROOM_MAP && (await isMember(row.userId))) entries.push({ userId: row.userId, activity: "union" });
  }
  for (const chat of await guildChats(container, guild.id, now)) for (const member of chat.members) entries.push({ userId: member.userId, activity: "chat" });
  const trades = (await container.rooms?.list<{ sides?: { userId: string }[]; accepted?: boolean }>("trade", now).catch(() => [])) ?? [];
  for (const trade of trades) {
    if (!trade.accepted || !trade.sides) continue;
    for (const side of trade.sides) if (await isMember(side.userId)) entries.push({ userId: side.userId, activity: "trade" });
  }
  for (const battle of await container.teamBattles.inGuild(guild.id).catch(() => [])) {
    if (battle.status === "active") for (const player of battle.players) entries.push({ userId: player.userId, activity: "battle" });
  }
  const minigames = (await container.rooms?.list<{ guildId: string; status: string; players: { userId: string }[] }>("minigame", now).catch(() => [])) ?? [];
  for (const room of minigames) {
    if (room.guildId === guild.id && room.status !== "over" && room.status !== "closed") for (const player of room.players) entries.push({ userId: player.userId, activity: "minigame" });
  }
  return entries;
}

/** O texto embaixo da tela: o detalhe que o GBA não separa (minijogos e bate-papo). */
export function wirelessSummary(status: WirelessStatus): string {
  if (!status.total) return "-# 📡 Ninguém do servidor está se comunicando agora.";
  const parts = [status.union + " na Union Room" + (status.chat ? " (" + status.chat + " no bate-papo)" : ""), status.trade + " trocando", status.battle + " batalhando", status.minigame + " em minijogos"];
  return "-# 📡 Agora no servidor: " + parts.join(", ") + ".";
}

/** A tela do monitor (ShowWirelessCommunicationScreen) com o botão que fecha (A ou B no GBA). */
export async function wirelessCard(container: Container, guild: Guild | null | undefined, header: string, close: ButtonBuilder): Promise<V2Payload> {
  const status = countWireless(guild ? await wirelessEntries(container, guild).catch(() => []) : []);
  const card = new ContainerBuilder().setAccentColor(COLORS.brand).addTextDisplayComponents(text(header));
  const files = [];
  const gif = await renderWirelessStatus(status).catch((error: unknown) => {
    container.logger?.warn("Falha ao desenhar a tela sem fio", error);
    return undefined;
  });
  if (gif) {
    const image = attachment(gif, "sem-fio.gif");
    files.push(image.file);
    card.addMediaGalleryComponents(gallery({ url: image.url, description: "Status da comunicação sem fio" }));
  }
  card.addTextDisplayComponents(text(wirelessSummary(status)));
  card.addActionRowComponents(new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(close));
  return v2(card, files);
}
