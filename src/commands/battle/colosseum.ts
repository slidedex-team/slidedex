import { gameOf } from "../../db/saves.js";
import { remember } from "../../core/boundedMap.js";
import { MessageFlags } from "discord.js";
import { defineButton, type ComponentInteraction } from "../../core/interactions/types.js";
import type { Container } from "../../core/container.js";
import type { TeamBattleRow } from "../../db/schema.js";
import type { BattlerId, Side } from "../../domain/battle/types.js";
import type { TrainerBattle } from "../../domain/battle/index.js";
import { withBattleLock } from "../../modules/battle/BattleService.js";
import { playbackStartDelay } from "../../modules/battle/turnAnimation.js";
import {
  allReady,
  claimWalkover,
  createLobby,
  closedCard,
  controllerCard,
  isExpired,
  teamFormat,
  lobbyCard,
  needsTarget,
  pickMenu,
  restoreTeamBattle,
  replayCard,
  setLobbyFormat,
  setLobbyLevel,
  setPicks,
  startTeamBattle,
  teamAction,
  TEAM_BATTLE_IDLE_MS,
  teamTurnCards,
  teamTurnSides,
  type ControllerMenu,
  type LinkFormat,
  type TeamAction,
  type TeamTurnCards,
  type TeamTurnSides,
} from "../../modules/multibattle/MultiBattleService.js";
import { errorNotice, notice, type V2Payload, ephemeral, type Payload, asCard } from "../../modules/ui/v2.js";

const lockKey = (id: string) => "team:" + id;
const MENUS = new Set(["main", "fight", "party", "run"]);
const POSITIONS = new Set<string>(["player", "foe", "player2", "foe2"]);

/** Edições da mensagem pública de cada batalha: a troca do GIF pela imagem parada só vale se nada mudou depois. */
const publicVersions = new Map<string, number>();
export const PUBLIC_VERSIONS_MAX = 1_000;

/** Mais uma edição da mensagem pública da batalha (as salas que ninguém terminou não ficam na memória para sempre). */
export function bumpPublicVersion(battleId: string): number {
  const version = (publicVersions.get(battleId) ?? 0) + 1;
  remember(publicVersions, battleId, version, PUBLIC_VERSIONS_MAX);
  return version;
}

/** Para os testes: quantas batalhas estão guardadas. */
export function publicVersionsSize(): number {
  return publicVersions.size;
}

/** Os GIFs do último turno de cada batalha, para o "Rever do meu lado" (só na memória). */
const lastTurns = new Map<string, { at: number; sides: TeamTurnSides }>();

/**
 * O último controle (efêmero) de cada jogador: a interação que o abriu ou atualizou, para trocar a cena dele pelo
 * GIF do turno visto do lado dele. O token de uma interação vale 15 min; version marca a última edição.
 */
const controllers = new Map<string, { interaction: ComponentInteraction; at: number; version: number }>();
const CONTROLLER_TTL_MS = 14 * 60_000;
const controllerKey = (battleId: string, userId: string) => battleId + ":" + userId;

function freshController(battleId: string, userId: string) {
  const entry = controllers.get(controllerKey(battleId, userId));
  return entry && Date.now() - entry.at < CONTROLLER_TTL_MS ? entry : undefined;
}

function rememberController(interaction: ComponentInteraction, battleId: string, userId: string): void {
  const now = Date.now();
  for (const [key, entry] of controllers) if (now - entry.at >= CONTROLLER_TTL_MS) controllers.delete(key);
  const previous = controllers.get(controllerKey(battleId, userId));
  controllers.set(controllerKey(battleId, userId), { interaction, at: now, version: (previous?.version ?? 0) + 1 });
}

/** Atualiza a mensagem pública da sala/batalha (quem clicou pode estar numa mensagem efêmera). */
async function editPublic(interaction: ComponentInteraction, container: Container, battle: TeamBattleRow, payload: V2Payload): Promise<void> {
  bumpPublicVersion(battle.id);
  if (!battle.messageId) return;
  const channel = interaction.client.channels.cache.get(battle.channelId) ?? (await interaction.client.channels.fetch(battle.channelId).catch(() => null));
  if (!channel?.isTextBased()) return;
  await channel.messages.edit(battle.messageId, { ...payload, attachments: [] }).catch((error: unknown) => container.logger?.warn("Falha ao atualizar a batalha multi", error));
}

async function reply(interaction: ComponentInteraction, payload: Payload): Promise<void> {
  if (interaction.message.flags.has(MessageFlags.Ephemeral)) await interaction.update({ ...asCard(payload), attachments: [] });
  else await interaction.reply(ephemeral(payload));
}

export const multiBattleButton = defineButton({
  prefix: "mb",
  async execute(interaction, [id, verb, ...args], container) {
    if (!id) return;
    await withBattleLock(lockKey(id), async () => {
      const battle = await container.teamBattles.get(id);
      if (!battle || isExpired(battle)) {
        if (battle) await container.teamBattles.delete(battle.id);
        await reply(interaction, errorNotice("Essa batalha já acabou."));
        return;
      }
      const userId = interaction.user.id;
      if (!battle.players.some((player) => player.userId === userId)) {
        await interaction.reply(ephemeral(errorNotice("Você não está nessa batalha.")));
        return;
      }
      if (battle.status === "lobby") {
        await lobbyInteraction(interaction, container, battle, userId, verb, args);
        return;
      }
      await battleInteraction(interaction, container, battle, userId, verb, args);
    });
  },
});

/**
 * Cable Club: todos sentaram no Colosseum (CABLE_SEAT_SUCCESS -> Task_StartWiredCableClubBattle). A batalha começa
 * direto no canal, sem a sala de espera: simples e dupla com a equipe inteira, a multi com os 3 que cada um escolheu na
 * cadeira (ChooseHalfPartyForBattle). players vem na ordem dos lados (multi: os 2 primeiros são o Time 1).
 */
export async function startSeatedBattle(
  interaction: ComponentInteraction,
  container: Container,
  input: { guildId: string; channelId: string; players: { userId: string; name: string }[]; format: LinkFormat; picks?: Record<string, number[]> },
): Promise<string | undefined> {
  const created = await createLobby(container, { guildId: input.guildId, channelId: input.channelId, versionGroup: gameOf(input.players[0]!.userId), players: input.players, format: input.format });
  if ("error" in created) return created.error;
  let row = created.row;
  for (const player of input.players) {
    const picked = await setPicks(container, row, player.userId, input.picks?.[player.userId] ?? []);
    if ("error" in picked) {
      await container.teamBattles.delete(row.id);
      return picked.error;
    }
    row = picked.row;
  }
  const started = await startTeamBattle(container, row);
  if ("error" in started) {
    await container.teamBattles.delete(row.id);
    return started.error;
  }
  const mentions = input.players.map((player) => "<@" + player.userId + ">").join(" ");
  const sent = await interaction.followUp({ ...notice("⚔️ " + mentions + ": todos sentaram no Colosseum. A batalha vai começar!"), allowedMentions: { users: input.players.map((player) => player.userId) } }).catch((error: unknown) => {
    container.logger?.warn("Batalha do Colosseum falhou", error);
    return undefined;
  });
  if (!sent) {
    await container.teamBattles.delete(started.row.id);
    return "Não consegui abrir a batalha no canal.";
  }
  const saved = { ...started.row, messageId: sent.id };
  await container.teamBattles.save(saved);
  await withBattleLock(lockKey(saved.id), () => showTurn(interaction, container, saved, started.battle, teamTurnSides(container, saved, started.battle, started.turn, true), false));
  return undefined;
}

async function lobbyInteraction(interaction: ComponentInteraction, container: Container, battle: TeamBattleRow, userId: string, verb: string | undefined, args: string[]): Promise<void> {
  switch (verb) {
    case "pick":
      // simples e dupla: vai a equipe inteira, então "Estou pronto" já confirma
      if (teamFormat(battle) === "multi") {
        await interaction.reply(ephemeral(await pickMenu(container, battle, userId)));
        return;
      }
    // falls through
    case "picks": {
      if (verb === "picks" && !interaction.isStringSelectMenu()) return;
      const ready = async (payload: Payload) => (verb === "picks" ? interaction.update({ ...asCard(payload), attachments: [] }) : interaction.reply(ephemeral(payload)));
      const picked = await setPicks(container, battle, userId, interaction.isStringSelectMenu() ? interaction.values.map(Number) : []);
      if ("error" in picked) {
        await ready(errorNotice(picked.error));
        return;
      }
      if (!allReady(picked.row)) {
        await ready(notice("✅ Pronto! Esperando " + (teamFormat(picked.row) === "multi" ? "os outros escolherem." : "o outro treinador.")));
        await editPublic(interaction, container, picked.row, lobbyCard(container, picked.row));
        return;
      }
      const started = await startTeamBattle(container, picked.row);
      if ("error" in started) {
        await ready(errorNotice(started.error));
        return;
      }
      await ready(notice("✅ A batalha começou! Use **Escolher ação** na mensagem da batalha."));
      // a abertura do Cable Club: os treinadores entram, as Poké Balls aparecem e cada um manda o primeiro
      await showTurn(interaction, container, started.row, started.battle, teamTurnSides(container, started.row, started.battle, started.turn, true), false);
      return;
    }
    case "level": {
      if (!interaction.isStringSelectMenu()) return;
      const onPublic = interaction.message.id === battle.messageId;
      const changed = await setLobbyLevel(container, battle, userId, interaction.values[0] !== "normal");
      if ("error" in changed) {
        if (!onPublic) await interaction.reply(ephemeral(errorNotice(changed.error)));
        else {
          await interaction.update({ ...lobbyCard(container, battle), attachments: [] });
          await interaction.followUp(ephemeral(errorNotice(changed.error)));
        }
        return;
      }
      const wasReady = battle.players.some((player) => player.picks.length > 0);
      const payload = lobbyCard(container, changed.row, changed.row === battle || !wasReady ? undefined : "Nível trocado: os dois clicam em **Estou pronto** de novo.");
      if (onPublic) await interaction.update({ ...payload, attachments: [] });
      else {
        await interaction.deferUpdate();
        await editPublic(interaction, container, changed.row, payload);
      }
      return;
    }
    case "format": {
      if (!interaction.isStringSelectMenu()) return;
      const onPublic = interaction.message.id === battle.messageId;
      const changed = await setLobbyFormat(container, battle, userId, interaction.values[0] as LinkFormat);
      if ("error" in changed) {
        // devolve o menu ao formato atual para quem não pode mudar
        if (!onPublic) await interaction.reply(ephemeral(errorNotice(changed.error)));
        else {
          await interaction.update({ ...lobbyCard(container, battle), attachments: [] });
          await interaction.followUp(ephemeral(errorNotice(changed.error)));
        }
        return;
      }
      const wasReady = battle.players.some((player) => player.picks.length > 0);
      const payload = lobbyCard(container, changed.row, changed.row === battle || !wasReady ? undefined : "Formato trocado: os dois clicam em **Estou pronto** de novo.");
      if (onPublic) await interaction.update({ ...payload, attachments: [] });
      else {
        await interaction.deferUpdate();
        await editPublic(interaction, container, changed.row, payload);
      }
      return;
    }
    case "leave": {
      await container.teamBattles.delete(battle.id);
      const payload = closedCard("Batalha cancelada", "<@" + userId + "> saiu da sala.");
      if (interaction.message.id === battle.messageId) await interaction.update({ ...payload, attachments: [] });
      else {
        await interaction.deferUpdate();
        await editPublic(interaction, container, battle, payload);
      }
      return;
    }
    default:
      await reply(interaction, errorNotice("A batalha ainda não começou. Clique em **Escolher Pokémon**."));
  }
}

async function battleInteraction(interaction: ComponentInteraction, container: Container, battle: TeamBattleRow, userId: string, verb: string | undefined, args: string[]): Promise<void> {
  const engine = restoreTeamBattle(container, battle);
  const show = async (menu: ControllerMenu, message?: string) => {
    await reply(interaction, await controllerCard(container, battle, engine, userId, menu, message));
    rememberController(interaction, battle.id, userId);
  };
  let action: TeamAction | undefined;
  switch (verb) {
    case "act":
      await show({ kind: "main" });
      return;
    case "menu": {
      const kind = args[0] ?? "main";
      // Link battle: BattleScript_ActionSelectionItemsCantBeUsed
      if (kind === "bag") await show({ kind: "main" }, "Não dá para usar itens agora.");
      else await show(MENUS.has(kind) ? ({ kind } as ControllerMenu) : { kind: "main" });
      return;
    }
    case "move": {
      const moveIndex = Number(args[0]);
      if (needsTarget(engine, userId, moveIndex)) {
        await show({ kind: "target", moveIndex });
        return;
      }
      action = { kind: "move", moveIndex };
      break;
    }
    case "target":
      action = { kind: "move", moveIndex: Number(args[0]), ...(args[1] && POSITIONS.has(args[1]) ? { target: args[1] as BattlerId } : {}) };
      break;
    case "switch":
      if (!interaction.isStringSelectMenu()) return;
      action = { kind: "switch", partyIndex: Number(interaction.values[0]) };
      break;
    case "ff":
      action = { kind: "forfeit" };
      break;
    case "undo":
      action = { kind: "undo" };
      break;
    case "wo": {
      const claimed = await claimWalkover(container, battle, userId);
      if (!claimed.changed) {
        await reply(interaction, notice(claimed.notice ?? "Não dá para cobrar W.O. agora."));
        return;
      }
      await interaction.deferUpdate();
      await showTurn(interaction, container, claimed.row, claimed.battle, undefined, true);
      return;
    }
    case "replay":
      await replay(interaction, container, battle, userId);
      return;
    default:
      await interaction.deferUpdate();
      return;
  }
  const result = await teamAction(container, battle, userId, action);
  await reply(interaction, await controllerCard(container, result.row, result.battle, userId, { kind: "main" }, result.notice));
  rememberController(interaction, battle.id, userId);
  if (!result.changed) return;
  await showTurn(interaction, container, result.row, result.battle, teamTurnSides(container, result.row, result.battle, result.turn), result.finished);
}

/** "Rever do meu lado": o GIF do último turno visto pelo time de quem clicou, só para ele. */
async function replay(interaction: ComponentInteraction, container: Container, battle: TeamBattleRow, userId: string): Promise<void> {
  const side: Side = battle.players.find((player) => player.userId === userId)?.side ?? "player";
  const sides = lastTurns.get(battle.id)?.sides;
  if (!sides) {
    await reply(interaction, notice("Ainda não há turno para rever."));
    return;
  }
  await interaction.reply(ephemeral(asCard(notice("⏳ Preparando o turno do seu lado..."))));
  const turn = await sides(side);
  if (!turn) {
    await interaction.editReply(asCard(notice("Esse turno não tem animação."))).catch(() => undefined);
    return;
  }
  await interaction.editReply({ ...replayCard(battle, side, { data: turn.gif, name: "turno.gif" }), attachments: [] }).catch(() => undefined);
  setTimeout(() => void interaction.editReply({ ...replayCard(battle, side, { data: turn.png, name: "turno.png" }), attachments: [] }).catch(() => undefined), turn.durationMs + playbackStartDelay(turn.gif.length)).unref();
}

/**
 * O Time 2 vê o turno do lado dele: o controle efêmero de cada jogador desse time (aberto há menos de 15 min) troca
 * a cena pelo GIF espelhado e, quando ele acaba, volta ao controle com a imagem parada (se ninguém mexeu antes).
 */
async function showFoeSide(container: Container, row: TeamBattleRow, engine: TrainerBattle, sides: TeamTurnSides): Promise<void> {
  const team = row.players.filter((player) => player.side === "foe" && freshController(row.id, player.userId));
  if (!team.length) return;
  const turn = await sides("foe");
  if (!turn) return;
  for (const player of team) {
    const entry = freshController(row.id, player.userId)!;
    const version = ++entry.version;
    const animated = await controllerCard(container, row, engine, player.userId, { kind: "main" }, undefined, { data: turn.gif, name: "turno.gif" });
    const edited = await entry.interaction.editReply({ ...animated, attachments: [] }).then(
      () => true,
      () => false,
    );
    if (!edited) continue;
    setTimeout(() => {
      void withBattleLock(lockKey(row.id), async () => {
        if (controllers.get(controllerKey(row.id, player.userId))?.version !== version) return;
        // a batalha pode ter andado (o outro time escolheu) enquanto o GIF tocava
        const current = await container.teamBattles.get(row.id);
        const latest = current?.state ? current : row;
        const still = await controllerCard(container, latest, latest === row ? engine : restoreTeamBattle(container, latest), player.userId, { kind: "main" });
        await entry.interaction.editReply({ ...still, attachments: [] }).catch(() => undefined);
      });
    }, turn.durationMs + playbackStartDelay(turn.gif.length)).unref();
  }
}

/**
 * Mostra o GIF na mensagem pública (do lado do Time 1) e, quando ele acaba, o último quadro parado (se ninguém mexeu
 * nela antes). O Time 2 recebe o mesmo turno do lado dele no controle efêmero; os dois GIFs saem em paralelo.
 */
async function showTurn(interaction: ComponentInteraction, container: Container, row: TeamBattleRow, engine: TrainerBattle, sides: TeamTurnSides | undefined, finished: boolean): Promise<void> {
  if (sides && !finished) lastTurns.set(row.id, { at: Date.now(), sides });
  else lastTurns.delete(row.id);
  for (const [id, entry] of lastTurns) if (Date.now() - entry.at >= TEAM_BATTLE_IDLE_MS) lastTurns.delete(id);
  const foeSide = sides ? showFoeSide(container, row, engine, sides).catch((error: unknown) => container.logger?.warn("Falha ao mostrar o turno do Time 2", error)) : undefined;
  const cards: TeamTurnCards = await teamTurnCards(container, row, engine, sides);
  await editPublic(interaction, container, row, cards.animated);
  await foeSide;
  const still = cards.still;
  if (!still) return;
  const version = publicVersions.get(row.id);
  setTimeout(() => {
    void withBattleLock(lockKey(row.id), async () => {
      if (publicVersions.get(row.id) !== version) return;
      await editPublic(interaction, container, row, still);
      if (finished) publicVersions.delete(row.id);
    });
  }, cards.durationMs + playbackStartDelay(cards.bytes)).unref();
}
