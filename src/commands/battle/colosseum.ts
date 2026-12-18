import { MessageFlags } from "discord.js";
import { defineButton, type ComponentInteraction } from "../../core/interactions/types.js";
import type { Container } from "../../core/container.js";
import type { TeamBattleRow } from "../../db/schema.js";
import type { BattlerId } from "../../domain/battle/types.js";
import { withBattleLock } from "../../modules/battle/BattleService.js";
import { playbackStartDelay } from "../../modules/battle/turnAnimation.js";
import {
  allReady,
  claimWalkover,
  closedCard,
  controllerCard,
  isExpired,
  teamFormat,
  lobbyCard,
  needsTarget,
  pickMenu,
  restoreTeamBattle,
  setLobbyFormat,
  setPicks,
  startTeamBattle,
  teamAction,
  teamIntro,
  teamTurnCards,
  type ControllerMenu,
  type LinkFormat,
  type TeamAction,
  type TeamTurnCards,
} from "../../modules/multibattle/MultiBattleService.js";
import { errorNotice, notice, type V2Payload, ephemeral, type Payload, asCard } from "../../modules/ui/v2.js";

const lockKey = (id: string) => "team:" + id;
const MENUS = new Set(["main", "fight", "party", "run"]);
const POSITIONS = new Set<string>(["player", "foe", "player2", "foe2"]);

/** Edições da mensagem pública de cada batalha: a troca do GIF pela imagem parada só vale se nada mudou depois. */
const publicVersions = new Map<string, number>();

/** Atualiza a mensagem pública da sala/batalha (quem clicou pode estar numa mensagem efêmera). */
async function editPublic(interaction: ComponentInteraction, container: Container, battle: TeamBattleRow, payload: V2Payload): Promise<void> {
  publicVersions.set(battle.id, (publicVersions.get(battle.id) ?? 0) + 1);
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
      const intro = await teamIntro(container, started.row, restoreTeamBattle(container, started.row).view());
      await showTurn(interaction, container, started.row, await teamTurnCards(container, started.row, started.battle, started.turn, intro), false);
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
  const show = async (menu: ControllerMenu, message?: string) => reply(interaction, await controllerCard(container, battle, engine, userId, menu, message));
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
      await showTurn(interaction, container, claimed.row, await teamTurnCards(container, claimed.row, claimed.battle), true);
      return;
    }
    default:
      await interaction.deferUpdate();
      return;
  }
  const result = await teamAction(container, battle, userId, action);
  await reply(interaction, await controllerCard(container, result.row, result.battle, userId, { kind: "main" }, result.notice));
  if (!result.changed) return;
  await showTurn(interaction, container, result.row, await teamTurnCards(container, result.row, result.battle, result.turn), result.finished);
}

/** Mostra o GIF na mensagem pública e, quando ele acaba, o último quadro parado (se ninguém mexeu nela antes). */
async function showTurn(interaction: ComponentInteraction, container: Container, row: TeamBattleRow, cards: TeamTurnCards, finished: boolean): Promise<void> {
  await editPublic(interaction, container, row, cards.animated);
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
