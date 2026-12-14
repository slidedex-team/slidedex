import { MessageFlags } from "discord.js";
import { defineCommand } from "../../core/commands/types.js";
import { defineButton, type ComponentInteraction } from "../../core/interactions/types.js";
import type { Container } from "../../core/container.js";
import { itemKind } from "../../domain/battle/index.js";
import type { BattlerId } from "../../domain/battle/types.js";
import {
  battleAction,
  battleCard,
  battleCardVersion,
  battleMenu,
  cardOptions,
  continueIntro,
  currentBattleView,
  expireIfIdle,
  itemMenu,
  startBattle,
  turnReplay,
  withBattleLock,
  type BattleMenu,
} from "../../modules/battle/BattleService.js";
import { playbackStartDelay } from "../../modules/battle/turnAnimation.js";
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

/**
 * Depois de mostrar um turno animado: quando o GIF acaba, troca pela imagem parada com o botão de rever. Se outro
 * card de batalha aparecer antes disso (nova ação, menu), a troca é cancelada.
 */
function scheduleStill(interaction: ComponentInteraction, userId: string, payload: V2Payload, messageId?: string): void {
  const replay = turnReplay(userId);
  if (!replay || replay.animated !== payload) return;
  setTimeout(() => {
    void withBattleLock(userId, async () => {
      if (turnReplay(userId) !== replay || battleCardVersion(userId) !== replay.version) return;
      const still = { ...replay.still, attachments: [] };
      await (messageId ? interaction.webhook.editMessage(messageId, still) : interaction.editReply(still)).catch(() => undefined);
    });
  }, replay.durationMs + playbackStartDelay(replay.bytes)).unref();
}

/** Escolhas que rodam um turno (e podem virar GIF): enquanto processa, a mensagem fica travada com um aviso. */
const ACTION_VERBS = new Set(["choose", "pick", "move", "switch", "send", "use", "run", "noshift", "target", "go", "learn"]);
const INTERACTIVE_TYPES = new Set([2, 3, 5, 6, 7, 8]);

type RawComponent = { type: number; disabled?: boolean; components?: RawComponent[]; accessory?: RawComponent };

function disabledCopy(component: RawComponent): RawComponent {
  const copy = { ...component };
  if (INTERACTIVE_TYPES.has(copy.type)) copy.disabled = true;
  if (copy.components) copy.components = copy.components.map(disabledCopy);
  if (copy.accessory) copy.accessory = disabledCopy(copy.accessory);
  return copy;
}

/**
 * Desativa os botões da mensagem atual e, com aviso, mostra "Processando..." até o card do turno ficar pronto.
 * Sem aviso serve para travar de vez uma batalha que já acabou.
 */
async function lockMessage(interaction: ComponentInteraction, withNotice: boolean): Promise<void> {
  const components = interaction.message.components.map((component) => disabledCopy(component.toJSON() as RawComponent));
  const last = components.at(-1);
  if (withNotice) {
    const notice: RawComponent & { content: string } = { type: 10, content: "⏳ Processando..." };
    if (last?.type === 17) last.components = [...(last.components ?? []), notice];
    else components.push(notice);
  }
  await interaction.editReply({ components: components as never }).catch(() => undefined);
}

const showProcessing = (interaction: ComponentInteraction) => lockMessage(interaction, true);

/** Escolha que acabou não fazendo nada: devolve a mensagem como estava antes do "Processando...". */
async function restoreMessage(interaction: ComponentInteraction): Promise<void> {
  await interaction.editReply({ components: interaction.message.components.map((component) => component.toJSON()) as never }).catch(() => undefined);
}

async function ended(interaction: ComponentInteraction) {
  await lockMessage(interaction, false);
  const payload = ephemeral(errorNotice("Essa batalha já acabou."));
  await (interaction.deferred || interaction.replied ? interaction.followUp(payload) : interaction.reply(payload));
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
      // a abertura vira GIF (pode levar alguns segundos): responde já e manda a batalha depois
      await interaction.update(engagedCard(container, spawn, userId));
      const started = await startBattle(container, userId, spawn, interaction.channelId);
      if ("error" in started) {
        await interaction.followUp(ephemeral(errorNotice(started.error)));
        return;
      }
      const sent = await interaction.followUp({ ...started.payload, flags: MessageFlags.IsComponentsV2 });
      await container.battles.save({ ...started.row, messageId: sent.id });
      scheduleStill(interaction, userId, started.payload, sent.id);
    });
  },
});

export const battleButton = defineButton({
  prefix: "bt",
  async execute(interaction, [userId, verb, ...args], container) {
    if (!(await ownerOnly(interaction, userId))) return;
    // O turno pode virar GIF (até alguns segundos): responde já e edita depois.
    await interaction.deferUpdate();
    if (ACTION_VERBS.has(verb!)) await showProcessing(interaction);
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
          if (picked === null) return restoreMessage(interaction);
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
        case "noshift":
          payload = await battleAction(container, userId!, { kind: "noshift" });
          break;
        case "target":
          payload = await battleAction(container, userId!, { kind: "target", index: Number(args[0]), target: args[1] as BattlerId });
          break;
        case "undo":
          payload = await battleAction(container, userId!, { kind: "undo" });
          break;
        case "go":
          payload = await continueIntro(container, userId!);
          break;
        case "learn":
          payload = await battleAction(container, userId!, { kind: "learn", slot: Number(args[0]) < 0 ? null : Number(args[0]) });
          break;
        case "replay": {
          const replay = turnReplay(userId!);
          if (!replay || battleCardVersion(userId!) !== replay.version) return;
          payload = replay.animated;
          break;
        }
        default:
          return;
      }
      if (!payload) await ended(interaction);
      else {
        await interaction.editReply({ ...payload, attachments: [] });
        scheduleStill(interaction, userId!, payload);
      }
    }).catch(async (error: unknown) => {
      await restoreMessage(interaction);
      throw error;
    });
  },
});

/** Item escolhido na mochila da batalha: pede o alvo/golpe quando precisa, senão usa direto. */
async function chooseItem(container: Container, userId: string, item: string): Promise<V2Payload | undefined | null> {
  const row = await container.battles.get(userId);
  if (!row) return undefined;
  const { view, npc } = currentBattleView(container, row);
  if (!view.bag[item] || itemKind(item) === "unusable") return null;
  const menu = itemMenu(item, view);
  return menu
    ? battleCard(container, userId, view, row.log, { ...(await cardOptions(container, userId, row.state, view, npc)), menu })
    : battleAction(container, userId, { kind: "item", item });
}

export const battleItemSelect = defineButton({
  prefix: "btitem",
  async execute(interaction, [userId], container) {
    if (!(await ownerOnly(interaction, userId)) || !interaction.isStringSelectMenu()) return;
    const [item] = interaction.values;
    if (!item) return;
    await interaction.deferUpdate();
    await showProcessing(interaction);
    await withBattleLock(userId!, async () => {
      const payload = await chooseItem(container, userId!, item);
      if (payload === null) return restoreMessage(interaction);
      if (!payload) return ended(interaction);
      await interaction.editReply({ ...payload, attachments: [] });
      scheduleStill(interaction, userId!, payload);
    }).catch(async (error: unknown) => {
      await restoreMessage(interaction);
      throw error;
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
      const { view, npc } = currentBattleView(container, row);
      const sent = await message.reply(await battleCard(container, userId, view, row.log, await cardOptions(container, userId, row.state, view, npc)));
      await container.battles.save({ ...row, channelId: message.channelId, messageId: sent.id });
    });
  },
});
