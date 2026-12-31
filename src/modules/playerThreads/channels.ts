import { ChannelType, PermissionFlagsBits, type Guild, type GuildBasedChannel } from "discord.js";
import type { Container } from "../../core/container.js";
import type { GuildSettings } from "../../db/repositories/GuildSettingsRepository.js";

/** Os canais que o .adm canais escolhe. */
export type ChannelKind = "jogo" | "aparicoes" | "avisos";

const KINDS: Record<string, ChannelKind> = { jogo: "jogo", jogar: "jogo", aparicoes: "aparicoes", "aparições": "aparicoes", aparicao: "aparicoes", "aparição": "aparicoes", selvagens: "aparicoes", avisos: "avisos", aviso: "avisos", acontecendo: "avisos" };

/** O que o bot precisa em cada canal (e o nome da permissão como aparece no Discord em pt-BR). */
const NEEDS: Record<ChannelKind, [bigint, string][]> = {
  jogo: [
    [PermissionFlagsBits.ViewChannel, "Ver canal"],
    [PermissionFlagsBits.SendMessages, "Enviar mensagens"],
    [PermissionFlagsBits.CreatePublicThreads, "Criar tópicos públicos"],
    [PermissionFlagsBits.SendMessagesInThreads, "Enviar mensagens em tópicos"],
    [PermissionFlagsBits.EmbedLinks, "Inserir links"],
    [PermissionFlagsBits.AttachFiles, "Anexar arquivos"],
    [PermissionFlagsBits.ReadMessageHistory, "Ver histórico de mensagens"],
  ],
  aparicoes: [
    [PermissionFlagsBits.ViewChannel, "Ver canal"],
    [PermissionFlagsBits.SendMessages, "Enviar mensagens"],
    [PermissionFlagsBits.AttachFiles, "Anexar arquivos"],
  ],
  avisos: [
    [PermissionFlagsBits.ViewChannel, "Ver canal"],
    [PermissionFlagsBits.SendMessages, "Enviar mensagens"],
  ],
};

/** <#123>, o ID puro ou "aqui" (o canal do comando). */
export function channelIdOf(token: string | undefined, here: string): string | undefined {
  const value = (token ?? "").trim().toLowerCase();
  if (value === "aqui" || value === "este") return here;
  return /^<#(\d{17,20})>$/.exec(value)?.[1] ?? (/^\d{17,20}$/.test(value) ? value : undefined);
}

const show = (id: string | null | undefined) => (id ? "<#" + id + ">" : "nenhum");

/** O resumo dos canais do servidor (o .adm canais sem mais nada). */
export function channelsSummary(settings: GuildSettings, prefix: string): string {
  const p = "`" + prefix + "adm canais ";
  return [
    "### 📺 Canais do SlideDex neste servidor",
    "**🎮 Jogo:** " + show(settings.gameChannelId) + (settings.gameChannelId ? " (cada jogador ganha o tópico \"Jogo de <username>\" lá)" : " (o tópico nasce no canal onde o `" + prefix + "jogar` foi usado)"),
    "**🌿 Aparições:** " + show(settings.spawnChannelIds[0]) + (settings.spawnChannelIds[0] ? "" : " (saem no canal de avisos)"),
    "**📣 Avisos:** " + show(settings.announceChannelId) + (settings.announceChannelId ? " (o Acontecendo do site, a cada poucos minutos)" : " (desligado)"),
    "",
    p + "jogo #canal` onde nascem os tópicos de jogo (com ele, o bot só fala nos canais do SlideDex)",
    p + "aparicoes #canal` onde saem os avisos das aparições e das raids do servidor",
    p + "avisos #canal` capturas raras e shiny, insígnias e campeões, em cartão agrupado",
    "-# Use `off` no lugar do canal para desligar, ou `aqui` para este canal.",
  ].join("\n");
}

/** As permissões que faltam ao bot no canal (vazio: tudo certo). */
export function missingPermissions(channel: GuildBasedChannel, guild: Guild, kind: ChannelKind): string[] {
  const me = guild.members.me;
  const perms = me ? channel.permissionsFor(me) : null;
  if (!perms) return NEEDS[kind].map(([, label]) => label);
  return NEEDS[kind].filter(([flag]) => !perms.has(flag)).map(([, label]) => label);
}

/**
 * O .adm canais (e o /adm): mostra ou escolhe o canal de jogo, de aparições e de avisos do servidor. Devolve o texto da
 * resposta. args: [tipo, canal|off|aqui].
 */
export async function channelSettings(container: Container, guild: Guild, here: string, args: string[]): Promise<{ ok: boolean; text: string }> {
  const prefix = container.config.discord.prefix;
  const settings = await container.guildSettings.get(guild.id);
  const kind = KINDS[(args[0] ?? "").toLowerCase()];
  if (!kind) return { ok: !args[0], text: channelsSummary(settings, prefix) };
  const off = ["off", "desligar", "nenhum", "nada"].includes((args[1] ?? "").toLowerCase());
  const id = off ? undefined : channelIdOf(args[1], here);
  if (!off && !id) return { ok: false, text: "Diga o canal: `" + prefix + "adm canais " + kind + " #canal` (ou `aqui`, ou `off` para desligar)." };
  const label = { jogo: "🎮 canal de jogo", aparicoes: "🌿 canal de aparições", avisos: "📣 canal de avisos" }[kind];
  if (off) {
    await container.guildSettings.update(guild.id, kind === "jogo" ? { gameChannelId: null } : kind === "aparicoes" ? { spawnChannelIds: [] } : { announceChannelId: null });
    const after = { jogo: "Os tópicos voltam a nascer no canal onde o `" + prefix + "jogar` é usado, e os comandos de jogo valem em qualquer canal.", aparicoes: "As aparições e as raids do servidor passam a sair no canal de avisos.", avisos: "O servidor não recebe mais o cartão do Acontecendo." }[kind];
    return { ok: true, text: "🔕 Sem " + label + ". " + after };
  }
  const channel = guild.channels.cache.get(id!) ?? (await guild.channels.fetch(id!).catch(() => null));
  if (!channel) return { ok: false, text: "Não achei esse canal neste servidor." };
  if (channel.type !== ChannelType.GuildText) return { ok: false, text: "Escolha um canal de texto comum (nem tópico, nem fórum, nem voz)." };
  await container.guildSettings.update(guild.id, kind === "jogo" ? { gameChannelId: channel.id } : kind === "aparicoes" ? { spawnChannelIds: [channel.id] } : { announceChannelId: channel.id });
  const detail = {
    jogo: "Cada `" + prefix + "jogar` abre (ou reaproveita) o tópico \"Jogo de <username>\" do jogador lá. O bot fica quieto nas conversas do servidor: só responde nos canais do SlideDex.",
    aparicoes: "Os avisos das aparições e das raids do servidor saem lá. Para batalhar, cada um vai até o lugar pelo `" + prefix + "jogar`.",
    avisos: "Capturas raras e shiny, insígnias e campeões chegam lá juntos, a cada poucos minutos, sem marcar ninguém. A Hora do Rush e os vencedores da semana do chat também.",
  }[kind];
  const missing = missingPermissions(channel, guild, kind);
  return { ok: true, text: ["✅ Pronto, " + label + ": <#" + channel.id + ">.", detail, missing.length ? "⚠️ Falta ao bot neste canal: **" + missing.join("**, **") + "**." : null].filter(Boolean).join("\n") };
}
