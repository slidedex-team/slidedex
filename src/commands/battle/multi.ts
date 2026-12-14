import { MessageFlags, type Message } from "discord.js";
import { defineCommand } from "../../core/commands/types.js";
import { defineButton, type ComponentInteraction } from "../../core/interactions/types.js";
import type { Container } from "../../core/container.js";
import type { TeamBattleRow } from "../../db/schema.js";
import type { BattlerId } from "../../domain/battle/types.js";
import { withBattleLock } from "../../modules/battle/BattleService.js";
import { playbackStartDelay } from "../../modules/battle/turnAnimation.js";
import {
  activeTeamBattle,
  allReady,
  closedCard,
  controllerCard,
  createLobby,
  isExpired,
  lobbyCard,
  needsTarget,
  pickMenu,
  restoreTeamBattle,
  setPicks,
  startTeamBattle,
  teamAction,
  teamBattleCard,
  teamIntro,
  teamTurnCards,
  teamVersionGroup,
  type ControllerMenu,
  type TeamAction,
  type TeamTurnCards,
} from "../../modules/multibattle/MultiBattleService.js";
import { errorNotice, notice, type V2Payload } from "../../modules/ui/v2.js";

const ephemeral = (payload: V2Payload) => ({ ...payload, flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral }) as const;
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

async function publicBattle(container: Container, battle: TeamBattleRow, footer?: string): Promise<V2Payload> {
  return teamBattleCard(container, battle, restoreTeamBattle(container, battle), footer);
}

async function reply(interaction: ComponentInteraction, payload: V2Payload): Promise<void> {
  if (interaction.message.flags.has(MessageFlags.Ephemeral)) await interaction.update({ ...payload, attachments: [] });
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
      await interaction.reply(ephemeral(await pickMenu(container, battle, userId)));
      return;
    case "picks": {
      if (!interaction.isStringSelectMenu()) return;
      const picked = await setPicks(container, battle, userId, interaction.values.map(Number));
      if ("error" in picked) {
        await interaction.update({ ...errorNotice(picked.error), attachments: [] });
        return;
      }
      if (!allReady(picked.row)) {
        await interaction.update({ ...notice("✅ Pronto! Esperando os outros escolherem."), attachments: [] });
        await editPublic(interaction, container, picked.row, lobbyCard(container, picked.row));
        return;
      }
      const started = await startTeamBattle(container, picked.row);
      if ("error" in started) {
        await interaction.update({ ...errorNotice(started.error), attachments: [] });
        return;
      }
      await interaction.update({ ...notice("✅ A batalha começou! Use **Escolher ação** na mensagem da batalha."), attachments: [] });
      // a abertura do Cable Club: os quatro treinadores entram, as Poké Balls aparecem e cada um manda o primeiro
      const intro = await teamIntro(container, started.row, restoreTeamBattle(container, started.row).view());
      await showTurn(interaction, container, started.row, await teamTurnCards(container, started.row, started.battle, started.turn, intro), false);
      return;
    }
    case "leave": {
      await container.teamBattles.delete(battle.id);
      const payload = closedCard("Batalha Multi cancelada", "<@" + userId + "> saiu da sala.");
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

/** Menções na ordem em que aparecem na mensagem. */
function mentionedIds(message: Message<true>, args: string[]): string[] {
  const ids: string[] = [];
  for (const arg of args) {
    const match = /^<@!?(\d+)>$/.exec(arg) ?? /^(\d{17,20})$/.exec(arg);
    if (match && !ids.includes(match[1]!)) ids.push(match[1]!);
  }
  if (ids.length) return ids;
  return [...message.mentions.users.keys()];
}

export default defineCommand({
  name: "multi",
  description: "Batalha Multi 2v2 entre jogadores (Cable Club da Gen 3): você e um parceiro contra outra dupla.",
  aliases: ["dupla", "2v2", "team", "teambattle"],
  usage: "@parceiro @rival1 @rival2",
  async execute({ message, args, container, prefix }) {
    const authorId = message.author.id;
    const existing = await activeTeamBattle(container, authorId);
    if (existing) {
      if (existing.status === "active" && existing.channelId === message.channelId) {
        const sent = await message.reply(await publicBattle(container, existing));
        await container.teamBattles.save({ ...existing, messageId: sent.id });
        return;
      }
      await message.reply(errorNotice("Você já está numa batalha multi" + (existing.channelId === message.channelId ? "." : " em <#" + existing.channelId + ">.")));
      return;
    }
    const ids = mentionedIds(message, args);
    if (ids.length !== 3) {
      await message.reply(errorNotice("Use \`" + prefix + "multi @parceiro @rival1 @rival2\`: você e o parceiro contra os dois rivais."));
      return;
    }
    const all = [authorId, ...ids];
    if (new Set(all).size !== 4) {
      await message.reply(errorNotice("A batalha multi precisa de 4 treinadores diferentes."));
      return;
    }
    const players = [];
    for (const userId of all) {
      const member = message.guild.members.cache.get(userId) ?? (await message.guild.members.fetch(userId).catch(() => undefined));
      if (!member) {
        await message.reply(errorNotice("<@" + userId + "> não está neste servidor."));
        return;
      }
      if (member.user.bot) {
        await message.reply(errorNotice("Bots não jogam Pokémon."));
        return;
      }
      players.push({ userId, name: member.user.username });
    }
    const settings = await container.guildSettings.get(message.guildId);
    const created = await createLobby(container, { guildId: message.guildId, channelId: message.channelId, versionGroup: teamVersionGroup(container, settings?.region), players });
    if ("error" in created) {
      await message.reply(errorNotice(created.error));
      return;
    }
    const sent = await message.reply({ ...lobbyCard(container, created.row), allowedMentions: { users: ids, repliedUser: false } });
    await container.teamBattles.save({ ...created.row, messageId: sent.id });
  },
});
