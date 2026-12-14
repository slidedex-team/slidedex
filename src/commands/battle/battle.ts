import { MessageFlags } from "discord.js";
import { defineCommand } from "../../core/commands/types.js";
import { defineButton, type ComponentInteraction } from "../../core/interactions/types.js";
import type { Container } from "../../core/container.js";
import { itemKind, WildBattle } from "../../domain/battle/index.js";
import { battleAction, battleCard, battleMenu, cardOptions, expireIfIdle, itemMenu, startBattle, withBattleLock, type BattleMenu } from "../../modules/battle/BattleService.js";
import { engagedCard } from "../../modules/spawns/presentSpawn.js";
import { isPocket } from "../../modules/trainers/presentBag.js";
import { hpOf } from "../../modules/trainers/presentParty.js";
import { errorNotice, type V2Payload } from "../../modules/ui/v2.js";

const ephemeral = (payload: V2Payload) => ({ ...payload, flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral }) as const;

async function ownerOnly(interaction: ComponentInteraction, userId: string | undefined): Promise<boolean> {
  if (interaction.user.id === userId) return true;
  await interaction.reply(ephemeral(errorNotice("Essa batalha não é sua.")));
  return false;
}

async function ended(interaction: ComponentInteraction) {
  await interaction.reply(ephemeral(errorNotice("Essa batalha já acabou.")));
}

export const battleStartButton = defineButton({
  prefix: "battle-start",
  async execute(interaction, [channelId], container) {
    const userId = interaction.user.id;
    await withBattleLock(userId, async () => {
      const trainer = await container.trainers.find(userId);
      if (!trainer) {
        await interaction.reply(ephemeral(errorNotice(`Você ainda não começou! Use \`${container.config.discord.prefix}cadastro\`.`)));
        return;
      }
      await expireIfIdle(container, userId);
      if (await container.battles.get(userId)) {
        await interaction.reply(ephemeral(errorNotice(`Você já está numa batalha. Use \`${container.config.discord.prefix}batalha\` para voltar a ela.`)));
        return;
      }
      const party = await container.game.party(userId);
      if (!party.some((owned) => hpOf(container, owned.data).hp > 0)) {
        await interaction.reply(ephemeral(errorNotice(`Seus Pokémon não têm energia para lutar. Vá ao \`${container.config.discord.prefix}centro\`.`)));
        return;
      }
      const spawn = container.spawns.engage(channelId ?? interaction.channelId);
      if (!spawn) {
        await interaction.reply(ephemeral(errorNotice("Esse Pokémon já está em batalha com outra pessoa ou foi embora.")));
        return;
      }
      const started = await startBattle(container, userId, spawn, interaction.channelId);
      if ("error" in started) {
        await interaction.reply(ephemeral(errorNotice(started.error)));
        return;
      }
      await interaction.update(engagedCard(container, spawn, userId));
      const sent = await interaction.followUp({ ...started.payload, flags: MessageFlags.IsComponentsV2 });
      await container.battles.save({ ...started.row, messageId: sent.id });
    });
  },
});

export const battleButton = defineButton({
  prefix: "bt",
  async execute(interaction, [userId, verb, ...args], container) {
    if (!(await ownerOnly(interaction, userId))) return;
    await withBattleLock(userId!, async () => {
      let payload: V2Payload | undefined;
      switch (verb) {
        case "menu":
          payload = await battleMenu(container, userId!, { kind: args[0] } as BattleMenu);
          break;
        case "bag":
          payload = await battleMenu(container, userId!, { kind: "bag", pocket: isPocket(args[0]) ? args[0] : "items", cursor: Number(args[1]) || 0 });
          break;
        case "pmenu": {
          const [mode, cursorText, item] = args;
          const cursor = Number(cursorText) || 0;
          payload = await battleMenu(container, userId!, mode === "use" && item && item !== "-" ? { kind: "item-target", item, cursor } : { kind: "party", cursor });
          break;
        }
        case "choose": {
          if (!interaction.isStringSelectMenu()) return;
          const partyIndex = Number(interaction.values[0]);
          const [mode, item] = args;
          payload =
            mode === "use" && item && item !== "-"
              ? await battleAction(container, userId!, { kind: "item", item, partyIndex })
              : await battleAction(container, userId!, { kind: mode === "send" ? "send" : "switch", partyIndex });
          break;
        }
        case "pick": {
          const picked = await chooseItem(container, userId!, args[0]!);
          if (picked === null) {
            await interaction.deferUpdate();
            return;
          }
          payload = picked;
          break;
        }
        case "move":
          payload = await battleAction(container, userId!, { kind: "move", index: Number(args[0]) });
          break;
        case "switch":
          payload = await battleAction(container, userId!, { kind: "switch", partyIndex: Number(args[0]) });
          break;
        case "send":
          payload = await battleAction(container, userId!, { kind: "send", partyIndex: Number(args[0]) });
          break;
        case "use":
          payload = await battleAction(container, userId!, {
            kind: "item",
            item: args[0]!,
            partyIndex: args[1] === undefined ? undefined : Number(args[1]),
            moveIndex: args[2] === undefined ? undefined : Number(args[2]),
          });
          break;
        case "run":
          payload = await battleAction(container, userId!, { kind: "run" });
          break;
        case "learn":
          payload = await battleAction(container, userId!, { kind: "learn", slot: Number(args[0]) < 0 ? null : Number(args[0]) });
          break;
        default:
          await interaction.deferUpdate();
          return;
      }
      if (!payload) await ended(interaction);
      else await interaction.update({ ...payload, attachments: [] });
    });
  },
});

/** Item escolhido na mochila da batalha: pede o alvo/golpe quando precisa, senão usa direto. */
async function chooseItem(container: Container, userId: string, item: string): Promise<V2Payload | undefined | null> {
  const row = await container.battles.get(userId);
  if (!row) return undefined;
  const view = WildBattle.restore(container.gameData, row.state).view();
  if (!view.bag[item] || itemKind(item) === "unusable") return null;
  const menu = itemMenu(item, view);
  return menu
    ? battleCard(container, userId, view, row.log, { ...(await cardOptions(container, userId, row.state, view)), menu })
    : battleAction(container, userId, { kind: "item", item });
}

export const battleItemSelect = defineButton({
  prefix: "btitem",
  async execute(interaction, [userId], container) {
    if (!(await ownerOnly(interaction, userId)) || !interaction.isStringSelectMenu()) return;
    const [item] = interaction.values;
    if (!item) return;
    await withBattleLock(userId!, async () => {
      const payload = await chooseItem(container, userId!, item);
      if (payload === null) return interaction.deferUpdate().then(() => undefined);
      if (!payload) return ended(interaction);
      await interaction.update({ ...payload, attachments: [] });
    });
  },
});

export default defineCommand({
  name: "batalha",
  description: "Mostra de novo a sua batalha em andamento.",
  aliases: ["battle", "b"],
  async execute({ message, container }) {
    const userId = message.author.id;
    await withBattleLock(userId, async () => {
      await expireIfIdle(container, userId);
      const row = await container.battles.get(userId);
      if (!row) {
        await message.reply(errorNotice("Você não está em nenhuma batalha. Clique em **Batalhar** quando um Pokémon selvagem aparecer."));
        return;
      }
      const view = WildBattle.restore(container.gameData, row.state).view();
      const sent = await message.reply(await battleCard(container, userId, view, row.log, await cardOptions(container, userId, row.state, view)));
      await container.battles.save({ ...row, channelId: message.channelId, messageId: sent.id });
    });
  },
});
