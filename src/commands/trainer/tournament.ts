import { PermissionFlagsBits, type Message } from "discord.js";
import { defineCommand } from "../../core/commands/types.js";
import type { Container } from "../../core/container.js";
import { lobbyCard } from "../../modules/multibattle/MultiBattleService.js";
import { cancelTournament, joinTournament, leaveTournament, openTournament, playMatch, startNow, tournamentCard, tournamentIn } from "../../modules/tournament/service.js";
import { COLORS, errorNotice, notice, v2 } from "../../modules/ui/v2.js";
import { withTabs } from "../../modules/ui/hub.js";

const ACTIONS: Record<string, "abrir" | "entrar" | "sair" | "jogar" | "comecar" | "cancelar"> = {
  abrir: "abrir",
  criar: "abrir",
  entrar: "entrar",
  inscrever: "entrar",
  participar: "entrar",
  sair: "sair",
  jogar: "jogar",
  batalhar: "jogar",
  lutar: "jogar",
  comecar: "comecar",
  começar: "comecar",
  iniciar: "comecar",
  cancelar: "cancelar",
  encerrar: "cancelar",
};

function isAdmin(container: Container, message: Message<true>): boolean {
  return container.permissions.isOwner(message.author.id) || Boolean(message.member?.permissions?.has?.(PermissionFlagsBits.ManageGuild));
}

/** O nome do jogador no servidor (a sala do Colosseum mostra). */
async function nameIn(message: Message<true>, userId: string): Promise<string> {
  const member = message.guild.members.cache.get(userId) ?? (await message.guild.members.fetch(userId).catch(() => undefined));
  return member?.displayName ?? "Treinador";
}

export default defineCommand({
  name: "torneio",
  description: "O torneio do servidor: inscrições, a chave de cada rodada e a sua partida (1 contra 1, nível 50).",
  aliases: ["torneios", "campeonato", "copa"],
  usage: "[entrar|sair|jogar|abrir [horas]|começar|cancelar]",
  async execute({ message, args, prefix, container }) {
    const action = ACTIONS[args[0]?.toLowerCase() ?? ""];
    const admin = isAdmin(container, message);
    const reply = (text: string, ok = true) => message.reply(ok ? notice(text, COLORS.success) : errorNotice(text));
    if ((action === "abrir" || action === "comecar" || action === "cancelar") && !admin) {
      await reply("Só quem tem **Gerenciar servidor** (ou o dono do bot) " + (action === "abrir" ? "abre" : action === "comecar" ? "começa" : "cancela") + " o torneio.", false);
      return;
    }
    switch (action) {
      case "abrir": {
        const hours = Number((args[1] ?? "").replace(",", "."));
        const opened = await openTournament(container, message.guildId, message.channelId, message.author.id, hours);
        if ("error" in opened) return void (await reply(opened.error, false));
        container.logger.info("[torneio] " + message.author.id + " abriu o torneio em " + message.guildId);
        await message.reply(v2(tournamentCard(container, opened.tournament, message.author.id, admin)));
        return;
      }
      case "entrar":
      case "sair": {
        const text = action === "entrar" ? await joinTournament(container, message.guildId, message.author.id) : await leaveTournament(container, message.guildId, message.author.id);
        await message.reply(text.startsWith("⚠️") ? errorNotice(text.slice(3)) : notice(text, COLORS.success));
        return;
      }
      case "comecar": {
        const started = await startNow(container, message.guildId);
        if ("error" in started) return void (await reply(started.error, false));
        if (started.tournament.channelId !== message.channelId) await reply("🏆 O torneio começou! A chave da primeira rodada foi para <#" + started.tournament.channelId + ">.");
        return;
      }
      case "cancelar": {
        const text = await cancelTournament(container, message.guildId);
        await message.reply(text.startsWith("⚠️") ? errorNotice(text.slice(3)) : notice(text, COLORS.success));
        return;
      }
      case "jogar": {
        const played = await playMatch(container, message.guildId, message.channelId, message.author.id, (userId) => nameIn(message, userId));
        if ("error" in played) return void (await reply(played.error, false));
        const sent = await message.reply({ ...lobbyCard(container, played.row), allowedMentions: { users: [played.opponent] } }).catch(async (error: unknown) => {
          // sem a mensagem ninguém consegue clicar: a sala não pode prender os dois por 10 minutos
          await container.teamBattles.delete(played.row.id);
          throw error;
        });
        await container.teamBattles.setMessage(played.row.id, sent.id);
        return;
      }
      default: {
        if (args[0] && !action) {
          const words = (admin ? ["entrar", "sair", "jogar", "abrir", "começar", "cancelar"] : ["entrar", "sair", "jogar"]).map((word) => "`" + prefix + "torneio " + word + "`");
          await reply("Não conheço `" + prefix + "torneio " + args[0] + "`. Use " + words.slice(0, -1).join(", ") + " ou " + words.at(-1) + ".", false);
          return;
        }
        await message.reply(withTabs(v2(tournamentCard(container, tournamentIn(message.guildId), message.author.id, admin)), message.author.id, "torneio"));
      }
    }
  },
});
