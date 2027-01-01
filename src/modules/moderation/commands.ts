import { PermissionFlagsBits, type Message } from "discord.js";
import type { Container } from "../../core/container.js";
import { notifyPlayer } from "../playerThreads/notify.js";
import { closedText, GLOBAL, parseDuration, untilText, type ModLog } from "./moderation.js";
import { placeFrom } from "./places.js";
import { unstick } from "./unstuck.js";

/** Os subcomandos de moderação do .adm (e os nomes que também valem). */
const ACTIONS: Record<string, "banir" | "desbanir" | "banidos" | "registro" | "fechar" | "abrir" | "barrar" | "liberar" | "fechados" | "destravar"> = {
  fechar: "fechar",
  bloquear: "fechar",
  abrir: "abrir",
  desbloquear: "abrir",
  barrar: "barrar",
  liberar: "liberar",
  fechados: "fechados",
  bloqueados: "fechados",
  lugares: "fechados",
  destravar: "destravar",
  desprender: "destravar",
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

export const isModerationAction = (word: string | undefined): boolean => Boolean(word && Object.hasOwn(ACTIONS, word.toLowerCase()));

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
    "**Lugares do jogo**",
    p + "fechar <lugar> [tempo] [motivo]` ninguém do servidor entra no lugar (andando, viajando ou de Fly); quem está lá dentro pode sair",
    p + "abrir <lugar>` abre de novo",
    p + "barrar @jogador <lugar> [tempo] [motivo]` só essa pessoa não entra no lugar",
    p + "liberar @jogador <lugar>` tira a barreira dela",
    p + "fechados` os lugares fechados e quem está barrado de onde",
    p + "destravar @jogador` leva quem ficou preso para o último Centro Pokémon em que entrou (a viagem e a cena param; sem perder dinheiro)",
    "-# O lugar é o nome como aparece no jogo (Pokémon Tower, Game Corner, Route 5); os andares e as partes dele fecham juntos.",
    "-# O dono do bot pode pôr `global` no banir, desbanir, fechar e abrir: vale em todos os servidores e no site.",
  ].join("\n");
}

const userIdOf = (token: string | undefined) => /^<@!?(\d{17,20})>$/.exec(token ?? "")?.[1] ?? (/^\d{17,20}$/.test(token ?? "") ? token : undefined);

const ACTION_LABEL: Record<ModLog["action"], string> = { banir: "🛑 baniu", desbanir: "✅ desbaniu", fechar: "🚧 fechou", abrir: "✅ abriu", barrar: "🚧 barrou", liberar: "✅ liberou", destravar: "🧭 destravou" };

/** A linha do registro: quem fez o quê com quem (e onde). */
function logLine(entry: ModLog): string {
  const when = "<t:" + Math.floor(entry.at / 1000) + ":R> <@" + entry.by + "> " + ACTION_LABEL[entry.action];
  const global = entry.guildId === GLOBAL ? " 🌐" : "";
  const until = entry.action === "banir" || entry.action === "fechar" || entry.action === "barrar" ? ", " + untilText(entry.until) : "";
  const reason = entry.reason ? " · " + entry.reason : "";
  switch (entry.action) {
    case "fechar":
    case "abrir":
      return "- " + when + " **" + entry.place + "**" + global + until + reason;
    case "barrar":
      return "- " + when + " <@" + entry.target + "> de **" + entry.place + "**" + until + reason;
    case "liberar":
      return "- " + when + " <@" + entry.target + "> em **" + entry.place + "**";
    case "destravar":
      return "- " + when + " <@" + entry.target + ">" + (entry.place ? " (estava em **" + entry.place + "**)" : "");
    default:
      return "- " + when + " <@" + entry.target + ">" + global + until + reason;
  }
}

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
  if (globalAsked && !owner) return { ok: false, text: "Só o dono do bot usa `global` (vale em todos os servidores)." };
  const scope = globalAsked ? GLOBAL : guild.id;
  const words = rest.filter((token) => token.toLowerCase() !== "global");
  const by = message.author.id;
  const log = (what: string) => container.logger.info("[mod] " + by + " em " + guild.id + ": " + what);
  // o aviso para o jogador no tópico de jogo dele (marcando), na DM ou nada, como ele escolheu nas Opções
  const tell = async (userId: string, line: string) => {
    const row = await container.campaigns?.get(userId).catch(() => undefined);
    if (!row || !message.client) return;
    await notifyPlayer(message.client, container, row.state, { guildId: guild.id, channelId: row.channelId }, userId, line).catch(() => false);
  };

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
      return { ok: true, text: ["### 📜 Registro de moderação", ...entries.map(logLine)].join("\n") };
    }
    case "fechar":
    case "barrar": {
      const target = action === "barrar" ? userIdOf(words.shift()) : undefined;
      const usage = action === "barrar" ? "Uso: `" + prefix + "adm barrar @jogador <lugar> [tempo] [motivo]`. Ex.: `" + prefix + "adm barrar @fulano Game Corner 7d`." : "Uso: `" + prefix + "adm fechar <lugar> [tempo] [motivo]`. Ex.: `" + prefix + "adm fechar Pokémon Tower 2h evento do servidor`.";
      if ((action === "barrar" && !target) || !words.length) return { ok: false, text: usage };
      if (action === "barrar" && scope === GLOBAL) return { ok: false, text: "O barrar vale por servidor (sem `global`)." };
      const found = placeFrom(words);
      if ("error" in found) return { ok: false, text: found.error };
      const rest = [...found.rest];
      const duration = parseDuration(rest[0]);
      if (duration) rest.shift();
      const reason = rest.join(" ").trim().slice(0, 300) || undefined;
      const until = duration ? now + duration : undefined;
      const { place } = found;
      const lock = { guildId: scope, place: place.key, label: place.label, maps: place.maps, ...(target ? { userId: target } : {}), by, at: now, ...(until ? { until } : {}), ...(reason ? { reason } : {}) };
      await moderation.lock(lock);
      if (target) await tell(target, closedText(lock));
      log((target ? "barrou " + target + " de " : "fechou ") + place.label + (scope === GLOBAL ? " (global)" : ""));
      const who = target ? "<@" + target + "> não entra mais em" : "Ninguém " + (scope === GLOBAL ? "de nenhum servidor" : "deste servidor") + " entra mais em";
      return { ok: true, text: "🚧 " + who + " **" + place.label + "**, " + untilText(until) + "." + (reason ? "\n**Motivo:** " + reason : "") + "\n-# Vale andando, viajando e de Fly (" + place.maps.length + (place.maps.length === 1 ? " mapa" : " mapas") + "). Quem já está lá dentro pode sair; para tirar alguém preso, use `" + prefix + "adm destravar @jogador`." };
    }
    case "abrir":
    case "liberar": {
      const target = action === "liberar" ? userIdOf(words.shift()) : undefined;
      if ((action === "liberar" && !target) || !words.length) return { ok: false, text: action === "liberar" ? "Uso: `" + prefix + "adm liberar @jogador <lugar>`." : "Uso: `" + prefix + "adm abrir <lugar>`." };
      const found = placeFrom(words);
      if ("error" in found) return { ok: false, text: found.error };
      const had = await moderation.unlock(target ? guild.id : scope, found.place.key, target, by, now);
      if (!had) return { ok: false, text: "**" + found.place.label + "** não está " + (target ? "barrado para <@" + target + ">" : "fechado " + (scope === GLOBAL ? "em todos os servidores" : "neste servidor")) + "." };
      log((target ? "liberou " + target + " em " : "abriu ") + had.label);
      if (target) await tell(target, "✅ A moderação do servidor liberou **" + had.label + "** para você de novo.");
      return { ok: true, text: "✅ " + (target ? "<@" + target + "> pode entrar de novo em **" + had.label + "**." : "**" + had.label + "** está aberto de novo" + (scope === GLOBAL ? " em todos os servidores." : " neste servidor.")) };
    }
    case "fechados": {
      const locks = await moderation.locksIn(guild.id, now);
      if (!locks.length) return { ok: true, text: "### 🚧 Lugares fechados\nNenhum lugar está fechado neste servidor." };
      const lines = locks.slice(0, 25).map((lock) => "- **" + lock.label + "**" + (lock.userId ? " só para <@" + lock.userId + ">" : lock.guildId === GLOBAL ? " 🌐 global" : " para o servidor") + ", " + untilText(lock.until) + (lock.reason ? " · " + lock.reason : "") + " · por <@" + lock.by + ">");
      return { ok: true, text: ["### 🚧 Lugares fechados (" + locks.length + ")", ...lines, ...(locks.length > 25 ? ["-# e mais " + (locks.length - 25) + "."] : [])].join("\n") };
    }
    case "destravar": {
      const target = userIdOf(words.shift());
      if (!target) return { ok: false, text: "Uso: `" + prefix + "adm destravar @jogador`." };
      const done = await unstick(container, target, guild.id);
      if (!done.ok) return done;
      await moderation.logUnstuck(guild.id, target, by, done.from, now);
      log("destravou " + target + " (" + done.from + " -> " + done.to + ")");
      await tell(target, "🧭 A moderação do servidor tirou você de **" + done.from + "** e levou para **" + done.to + "**. A viagem e a cena que estavam rodando pararam. Use `" + prefix + "jogar` para continuar.");
      return { ok: true, text: "🧭 <@" + target + "> saiu de **" + done.from + "** e está em **" + done.to + "**. A viagem e a cena que estavam rodando pararam; no próximo `" + prefix + "jogar` ele vê o aviso." };
    }
    default:
      return { ok: true, text: moderationUsage(prefix) };
  }
}
