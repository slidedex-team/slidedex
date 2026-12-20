import { PermissionFlagsBits, type Message } from "discord.js";
import type { Container } from "../../core/container.js";
import { GLOBAL, parseDuration, untilText, type ModLog } from "./moderation.js";

/** Os subcomandos de moderação do .adm (e os nomes que também valem). */
const ACTIONS: Record<string, "banir" | "desbanir" | "banidos" | "registro"> = {
  banir: "banir",
  ban: "banir",
  desbanir: "desbanir",
  unban: "desbanir",
  banidos: "banidos",
  bans: "banidos",
  registro: "registro",
  log: "registro",
  logs: "registro",
};

export const isModerationAction = (word: string | undefined): boolean => Boolean(word && ACTIONS[word.toLowerCase()]);

/** Quem modera: o dono do bot ou quem tem Gerenciar servidor ou Moderar membros. */
export function canModerate(container: Container, message: Message<true>): boolean {
  if (container.permissions.isOwner(message.author.id)) return true;
  const permissions = message.member?.permissions;
  return Boolean(permissions?.has?.(PermissionFlagsBits.ManageGuild) || permissions?.has?.(PermissionFlagsBits.ModerateMembers));
}

export function moderationUsage(prefix: string): string {
  const p = "`" + prefix + "adm ";
  return [
    "### 👮 Moderação do SlideDex",
    "Para o dono do bot e para quem tem **Gerenciar servidor** ou **Moderar membros**.",
    p + "banir @jogador [tempo] [motivo]` a pessoa não usa mais o bot neste servidor (tempo: 30m, 2h, 7d, 2sem; sem tempo, até tirar)",
    p + "desbanir @jogador` tira o ban",
    p + "banidos` quem está banido, até quando e por quê",
    p + "registro` as últimas ações de moderação",
    "-# O dono do bot pode pôr `global` no banir e no desbanir: vale em todos os servidores e no site.",
  ].join("\n");
}

const userIdOf = (token: string | undefined) => /^<@!?(\d{17,20})>$/.exec(token ?? "")?.[1] ?? (/^\d{17,20}$/.test(token ?? "") ? token : undefined);

const ACTION_LABEL: Record<ModLog["action"], string> = { banir: "🛑 baniu", desbanir: "✅ desbaniu" };

/**
 * Um subcomando de moderação: devolve o texto da resposta (ok false: erro ou sem permissão). Quem não é dono não bane
 * o dono do bot nem quem também gerencia o servidor.
 */
export async function moderationCommand(container: Container, message: Message<true>, args: string[], now = Date.now()): Promise<{ ok: boolean; text: string }> {
  const moderation = container.moderation;
  const prefix = container.config.discord.prefix;
  const guild = message.guild;
  if (!moderation) return { ok: false, text: "A moderação não está ligada neste bot." };
  if (!canModerate(container, message)) return { ok: false, text: "Só o dono do bot ou quem tem **Gerenciar servidor** ou **Moderar membros** usa a moderação." };
  const [word, ...rest] = args;
  const action = ACTIONS[(word ?? "").toLowerCase()];
  const owner = container.permissions.isOwner(message.author.id);
  const globalAsked = rest.some((token) => token.toLowerCase() === "global");
  if (globalAsked && !owner) return { ok: false, text: "Só o dono do bot bane em todos os servidores (`global`)." };
  const scope = globalAsked ? GLOBAL : guild.id;
  const words = rest.filter((token) => token.toLowerCase() !== "global");
  const by = message.author.id;
  const log = (what: string) => container.logger.info("[mod] " + by + " em " + guild.id + ": " + what);

  switch (action) {
    case "banir": {
      const target = userIdOf(words.shift());
      if (!target) return { ok: false, text: "Uso: `" + prefix + "adm banir @jogador [tempo] [motivo]`. Ex.: `" + prefix + "adm banir @fulano 2d flood no chat`." };
      if (target === by) return { ok: false, text: "Você não pode banir a si mesmo." };
      if (container.permissions.isOwner(target)) return { ok: false, text: "O dono do bot não pode ser banido." };
      if (!owner) {
        const member = await guild.members.fetch(target).catch(() => null);
        if (member?.permissions.has(PermissionFlagsBits.ManageGuild)) return { ok: false, text: "Quem também gerencia o servidor só pode ser banido pelo dono do bot." };
      }
      const duration = parseDuration(words[0]);
      if (duration) words.shift();
      const reason = words.join(" ").trim().slice(0, 300) || undefined;
      const until = duration ? now + duration : undefined;
      await moderation.ban({ userId: target, guildId: scope, by, at: now, ...(until ? { until } : {}), ...(reason ? { reason } : {}) });
      log("baniu " + target + (scope === GLOBAL ? " (global)" : "") + (until ? " até " + new Date(until).toISOString() : ""));
      return { ok: true, text: "🛑 <@" + target + "> está banido do SlideDex " + (scope === GLOBAL ? "em todos os servidores e no site" : "neste servidor") + ", " + untilText(until) + "." + (reason ? "\n**Motivo:** " + reason : "") + "\n-# Comandos, botões e a conversa dele não contam mais para o jogo. O save continua guardado." };
    }
    case "desbanir": {
      const target = userIdOf(words.shift());
      if (!target) return { ok: false, text: "Uso: `" + prefix + "adm desbanir @jogador`." };
      const had = await moderation.unban(scope, target, by, now);
      if (!had) return { ok: false, text: "<@" + target + "> não está banido " + (scope === GLOBAL ? "em todos os servidores" : "neste servidor") + "." };
      log("desbaniu " + target + (scope === GLOBAL ? " (global)" : ""));
      return { ok: true, text: "✅ <@" + target + "> pode usar o SlideDex de novo" + (scope === GLOBAL ? " em todos os servidores." : " neste servidor.") };
    }
    case "banidos": {
      const bans = await moderation.bansIn(guild.id, now);
      if (!bans.length) return { ok: true, text: "### 🛑 Banidos\nNinguém está banido neste servidor." };
      const lines = bans.slice(0, 25).map((ban) => "- <@" + ban.userId + ">" + (ban.guildId === GLOBAL ? " 🌐 global" : "") + ", " + untilText(ban.until) + (ban.reason ? " · " + ban.reason : "") + " · por <@" + ban.by + ">");
      return { ok: true, text: ["### 🛑 Banidos (" + bans.length + ")", ...lines, ...(bans.length > 25 ? ["-# e mais " + (bans.length - 25) + "."] : [])].join("\n") };
    }
    case "registro": {
      const entries = await moderation.logs(guild.id);
      if (!entries.length) return { ok: true, text: "### 📜 Registro de moderação\nNenhuma ação ainda." };
      const lines = entries.map((entry) => {
        return "- <t:" + Math.floor(entry.at / 1000) + ":R> <@" + entry.by + "> " + ACTION_LABEL[entry.action] + " <@" + entry.target + ">" + (entry.guildId === GLOBAL ? " 🌐" : "") + (entry.action === "banir" ? ", " + untilText(entry.until) : "") + (entry.reason ? " · " + entry.reason : "");
      });
      return { ok: true, text: ["### 📜 Registro de moderação", ...lines].join("\n") };
    }
    default:
      return { ok: true, text: moderationUsage(prefix) };
  }
}
