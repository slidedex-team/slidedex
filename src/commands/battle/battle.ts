import { MessageFlags } from "discord.js";
import { defineCommand } from "../../core/commands/types.js";
import { slashCommand } from "../../core/slash/build.js";
import { defineSlash } from "../../core/slash/types.js";
import { defineButton, type ComponentInteraction } from "../../core/interactions/types.js";
import { busyOf } from "../../core/interactions/busy.js";
import type { Container } from "../../core/container.js";
import { itemKind } from "../../domain/battle/index.js";
import type { BattlerId, SafariAction } from "../../domain/battle/types.js";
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
  scheduleStillSwap,
  type BattleMenu,
} from "../../modules/battle/BattleService.js";
import { activeTeamBattle } from "../../modules/multibattle/MultiBattleService.js";
import { isPocket } from "../../modules/trainers/presentBag.js";
import { hpOf } from "../../modules/trainers/presentParty.js";
import { siteUrl } from "../../modules/ui/siteLink.js";
import { errorNotice, notice, type V2Payload, ephemeral } from "../../modules/ui/v2.js";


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
  scheduleStillSwap(userId, payload, (still) => (messageId ? interaction.webhook.editMessage(messageId, still) : interaction.editReply(still)));
}

/** Escolhas que rodam um turno (e podem virar GIF): enquanto processa, a mensagem fica travada com um aviso. */
const ACTION_VERBS = new Set(["choose", "pick", "move", "switch", "send", "use", "run", "noshift", "watch", "target", "go", "learn", "pokeblock"]);
const INTERACTIVE_TYPES = new Set([2, 3, 5, 6, 7, 8]);
/** O clique não muda a tela (fica como está) ou a escolha não fez nada (volta a mensagem de antes). */
const SKIP = Symbol("skip");
const RESTORE = Symbol("restore");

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

/** A imagem do card escurece com a ampulheta (sem imagem, o aviso de texto embaixo). */
async function showProcessing(interaction: ComponentInteraction): Promise<void> {
  if (await busyOf(interaction)?.now()) return;
  await lockMessage(interaction, true);
}

/** Escolha que acabou não fazendo nada: devolve a mensagem como estava antes do "Processando...". */
async function restoreMessage(interaction: ComponentInteraction): Promise<void> {
  if (await busyOf(interaction)?.restore()) return;
  await interaction.editReply({ components: interaction.message.components.map((component) => component.toJSON()) as never }).catch(() => undefined);
}

async function ended(interaction: ComponentInteraction) {
  await busyOf(interaction)?.restore();
  await lockMessage(interaction, false);
  const payload = ephemeral(errorNotice("Essa batalha já acabou."));
  await (interaction.deferred || interaction.replied ? interaction.followUp(payload) : interaction.reply(payload));
}

export const battleButton = defineButton({
  prefix: "bt",
  async execute(interaction, [userId, verb, ...args], container) {
    if (!(await ownerOnly(interaction, userId))) return;
    // O turno pode virar GIF (até alguns segundos): responde já e edita depois.
    await interaction.deferUpdate();
    // a ampulheta (baixar a imagem, escurecer, enviar) vai ao mesmo tempo que o turno; as edições esperam por ela
    const processing = ACTION_VERBS.has(verb!) ? showProcessing(interaction) : undefined;
    // o erro da ampulheta aparece no finally abaixo; sem isso ele vira "promessa rejeitada sem tratamento" se vier antes
    processing?.catch(() => undefined);
    await withBattleLock(userId!, async () => {
      const outcome = await nextScreen().finally(() => processing);
      if (outcome === SKIP) return;
      if (outcome === RESTORE) return restoreMessage(interaction);
      if (!outcome) await ended(interaction);
      else {
        await interaction.editReply({ ...outcome, attachments: [] });
        scheduleStill(interaction, userId!, outcome);
      }
    }).catch(async (error: unknown) => {
      await restoreMessage(interaction);
      throw error;
    });

    async function nextScreen(): Promise<V2Payload | undefined | typeof SKIP | typeof RESTORE> {
      let payload: V2Payload | undefined;
      switch (verb) {
        case "menu":
          payload = await battleMenu(container, userId!, { kind: args[0] } as BattleMenu);
          break;
        case "bag":
          payload = await battleMenu(container, userId!, { kind: "bag", pocket: isPocket(args[0]) ? args[0] : "items", cursor: Number(args[1]) || 0 });
          break;
        // os selects da mochila: o bolso e o item (só mostram; o Usar é que gasta o turno)
        case "bagcat": {
          const pocket = interaction.isStringSelectMenu() ? interaction.values[0] : undefined;
          payload = await battleMenu(container, userId!, { kind: "bag", pocket: isPocket(pocket) ? pocket : "items", cursor: 0 });
          break;
        }
        case "bagpick":
          payload = await battleMenu(container, userId!, { kind: "bag", pocket: isPocket(args[0]) ? args[0] : "items", cursor: interaction.isStringSelectMenu() ? Number(interaction.values[0]) || 0 : 0 });
          break;
        case "pmenu": {
          // o select (o valor é a posição) ou os ▲▼ das mensagens antigas: só move o cursor
          const [mode, cursorText, item] = args;
          const cursor = Number(interaction.isStringSelectMenu() ? interaction.values[0] : cursorText) || 0;
          payload = await battleMenu(container, userId!, mode === "use" && item && item !== "-" ? { kind: "item-target", item, cursor } : { kind: "party", cursor });
          break;
        }
        case "choose": {
          if (!interaction.isStringSelectMenu()) return SKIP;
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
          if (picked === null) return RESTORE;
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
        case "safari":
          payload = await battleAction(container, userId!, { kind: "safari", action: args[0] as SafariAction });
          break;
        case "pokeblock":
          if (!interaction.isStringSelectMenu()) return SKIP;
          payload = await battleAction(container, userId!, { kind: "pokeblock", index: Number(interaction.values[0]) });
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
        case "watch":
          payload = await battleAction(container, userId!, { kind: "watch" });
          break;
        case "go":
          payload = await continueIntro(container, userId!);
          break;
        case "learn":
          payload = await battleAction(container, userId!, { kind: "learn", slot: Number(args[0]) < 0 ? null : Number(args[0]) });
          break;
        case "replay": {
          const replay = turnReplay(userId!);
          if (!replay || battleCardVersion(userId!) !== replay.version) return SKIP;
          payload = replay.animated;
          break;
        }
        default:
          return SKIP;
      }
      return payload;
    }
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
    const processing = showProcessing(interaction);
    processing.catch(() => undefined);
    await withBattleLock(userId!, async () => {
      const payload = await chooseItem(container, userId!, item).finally(() => processing);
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
  slash: defineSlash({ data: slashCommand("batalha", "Mostra de novo a sua batalha em andamento"), visibility: "public", defer: true }),
  async execute({ message, prefix, container }) {
    const userId = message.author.id;
    await withBattleLock(userId, async () => {
      await expireIfIdle(container, userId);
      const row = await container.battles.get(userId);
      if (!row) {
        const team = await activeTeamBattle(container, userId);
        if (team) {
          const where = team.messageId && team.guildId ? "https://discord.com/channels/" + team.guildId + "/" + team.channelId + "/" + team.messageId : "<#" + team.channelId + ">";
          await message.reply(notice((team.status === "lobby" ? "⚔️ A sua sala do Colosseum está aqui: " : "⚔️ A sua batalha do Colosseum está aqui: ") + where));
          return;
        }
        await message.reply(errorNotice("Você não está em nenhuma batalha. Pokémon selvagens aparecem no mato enquanto você anda pelo jogo (`" + prefix + "jogar`), e para batalhar com outro treinador é só clicar nele no mapa do site (" + siteUrl(container, "/mapa") + ")."));
        return;
      }
      const { view, npc } = currentBattleView(container, row);
      const sent = await message.reply(await battleCard(container, userId, view, row.log, await cardOptions(container, userId, row.state, view, npc)));
      await container.battles.setMessage(userId, { channelId: message.channelId, messageId: sent.id });
    });
  },
});
