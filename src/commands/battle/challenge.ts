import { gameOf } from "../../db/saves.js";
import type { Message } from "discord.js";
import type { Container } from "../../core/container.js";
import { defineButton, type ComponentInteraction } from "../../core/interactions/types.js";
import type { TeamBattleRow } from "../../db/schema.js";
import { inBattle } from "../../modules/battle/BattleService.js";
import { createLobby, lobbyCard } from "../../modules/multibattle/MultiBattleService.js";
import { errorNotice, ephemeral, type V2Payload } from "../../modules/ui/v2.js";

/** Os formatos que dá para desafiar direto (a Multi precisa de 4 e fica no Colosseum do jogo). */
export type ChallengeFormat = "single" | "double";

type Source = Message<true> | ComponentInteraction;
type RoomPayload = Omit<V2Payload, "allowedMentions"> & { allowedMentions: { users: string[] } };

async function trainerName(source: Source, userId: string): Promise<{ name: string; bot: boolean }> {
  const guild = source.guild;
  const member = guild?.members.cache.get(userId) ?? (await guild?.members.fetch(userId).catch(() => undefined));
  if (member) return { name: member.displayName, bot: member.user.bot };
  const user = source.client.users.cache.get(userId) ?? (await source.client.users.fetch(userId).catch(() => undefined));
  return { name: user?.displayName ?? "Treinador", bot: user?.bot ?? false };
}

/** A troca aberta (Trade Center ou "Falar com" no mapa) de alguém: as trocas ficam guardadas em rooms até acabar ou expirar. */
async function inTrade(container: Container, userId: string): Promise<boolean> {
  const open = (await container.rooms?.list<{ sides?: { userId: string }[] }>("trade").catch(() => [])) ?? [];
  return open.some((session) => session.sides?.some((side) => side.userId === userId));
}

async function blocker(container: Container, prefix: string, from: { userId: string }, to: { userId: string; name: string; bot: boolean }): Promise<string | undefined> {
  if (to.userId === from.userId) return "Você não pode desafiar a si mesmo. Escolha outro treinador.";
  if (to.bot) return "Bots não batalham. Desafie outro treinador.";
  if (!(await container.trainers.find(from.userId))) return "Você ainda não começou! Use `" + prefix + "cadastro`.";
  if (!(await container.trainers.find(to.userId))) return "**" + to.name + "** ainda não começou a jogar.";
  if (await inBattle(container, from.userId)) return "Você está numa batalha agora. Termine ela antes (`" + prefix + "batalha` mostra de novo).";
  if (await inBattle(container, to.userId)) return "**" + to.name + "** está numa batalha agora. Desafie de novo quando ela acabar.";
  if (await inTrade(container, from.userId)) return "Você tem uma troca aberta. Termine ou cancele ela antes.";
  if (await inTrade(container, to.userId)) return "**" + to.name + "** está numa troca agora. Desafie de novo quando ela acabar.";
  return undefined;
}

/** O que impede o desafio, para quem quer avisar antes de abrir a sala. */
export { blocker as challengeBlocker };

async function sendError(source: Source, message: string): Promise<void> {
  if ("author" in source) {
    await source.reply(errorNotice(message));
    return;
  }
  const payload = ephemeral(errorNotice(message));
  await (source.deferred || source.replied ? source.followUp(payload) : source.reply(payload));
}

async function sendPublic(source: Source, payload: RoomPayload): Promise<{ id: string }> {
  if ("author" in source) return source.reply(payload);
  if (source.deferred || source.replied) return source.followUp(payload);
  const response = await source.reply({ ...payload, withResponse: true });
  return response.resource?.message ?? (await source.fetchReply());
}

/**
 * Abre a sala do Colosseum entre dois treinadores direto no canal ("Falar com" outro jogador no mapa), como a
 * atendente do Colosseum e a Union Room fazem: confere quem pode batalhar, manda a sala marcando só o desafiado e
 * guarda a mensagem. Os erros já vão respondidos (efêmeros num clique).
 */
export async function openChallenge(container: Container, source: Source, fromId: string, toId: string, format: ChallengeFormat = "single"): Promise<{ error: string } | { row: TeamBattleRow }> {
  const prefix = container.config.discord.prefix;
  const [from, to] = await Promise.all([trainerName(source, fromId), trainerName(source, toId)]);
  const problem = await blocker(container, prefix, { userId: fromId }, { userId: toId, ...to });
  const created = problem
    ? { error: problem }
    : await createLobby(container, {
        guildId: source.guildId ?? "",
        channelId: source.channelId ?? "",
        versionGroup: gameOf(fromId),
        players: [
          { userId: fromId, name: from.name },
          { userId: toId, name: to.name },
        ],
        format,
      });
  if ("error" in created) {
    await sendError(source, created.error);
    return created;
  }
  try {
    const sent = await sendPublic(source, { ...lobbyCard(container, created.row), allowedMentions: { users: [toId] } });
    const row = { ...created.row, messageId: sent.id };
    await container.teamBattles.setMessage(row.id, sent.id);
    return { row };
  } catch (error) {
    // sem a mensagem ninguém consegue clicar: a sala não pode prender os dois por 10 minutos
    await container.teamBattles.delete(created.row.id);
    throw error;
  }
}

/** Batalhar e trocar com outro jogador agora é só pelo jogo: "Falar com" no mapa do .jogar ou o Cable Club. */
export function meetElsewhere(prefix: string): string {
  return "Batalhas e trocas entre jogadores agora são pelo jogo: no `" + prefix + "jogar`, fale com o treinador no mapa ou vá ao 2º andar do Centro Pokémon.";
}

/** O botão Desafiar dos cartões de treinador antigos (que ficaram no canal): responde onde batalhar agora. */
export const challengeButton = defineButton({
  prefix: "duelo",
  async execute(interaction, _args, container) {
    await interaction.reply(ephemeral(errorNotice(meetElsewhere(container.config.discord.prefix))));
  },
});
