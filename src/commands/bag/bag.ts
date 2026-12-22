import { ActionRowBuilder, MessageFlags, ModalBuilder, TextInputBuilder, TextInputStyle } from "discord.js";
import { defineCommand } from "../../core/commands/types.js";
import { partySlotOption, slashCommand } from "../../core/slash/build.js";
import { argsOf } from "../../core/slash/options.js";
import { defineSlash } from "../../core/slash/types.js";
import { bagChoices, partyChoices } from "../slashChoices.js";
import { customId, defineButton } from "../../core/interactions/types.js";
import { withCampaignLock } from "../../modules/campaign/lock.js";
import { giveHeldItem, heldChangeNotice, type HeldChange } from "../../modules/items/heldItems.js";
import { bagCard, canToss, isPocket } from "../../modules/trainers/presentBag.js";
import { IN_BATTLE_MESSAGE, inBattle } from "../../modules/battle/BattleService.js";
import { partyCard } from "../../modules/trainers/presentParty.js";
import { errorNotice, notice, ephemeral, noticeCard } from "../../modules/ui/v2.js";
import { useCommand, useItem } from "./use.js";

const POCKET_ALIASES: Record<string, string> = {
  itens: "items",
  items: "items",
  bolas: "poke-balls",
  balls: "poke-balls",
  pokebolas: "poke-balls",
  tm: "tm-hm",
  tms: "tm-hm",
  hm: "tm-hm",
  berries: "berries",
  berry: "berries",
  chave: "key-items",
  key: "key-items",
};

export const bagButton = defineButton({
  prefix: "bag",
  async execute(interaction, [userId, pocket, cursor], container) {
    if (interaction.user.id !== userId) {
      await interaction.reply(ephemeral(errorNotice("Essa mochila não é sua.")));
      return;
    }
    if (!isPocket(pocket) || !interaction.guildId) return;
    // a posição na lista ou o nome do item (voltando da tela de usar, o cursor fica no item)
    const at = cursor !== undefined && /^\d+$/.test(cursor) ? Number(cursor) : (cursor ?? 0);
    const payload = await bagCard(container, userId, interaction.user.username, interaction.guildId, pocket, at);
    await interaction.update({ ...payload, attachments: [] });
  },
});

/** Os selects da mochila: bagcat:<userId> troca de bolso, bagitem:<userId>:<bolso> escolhe o item (só mostra a descrição). */
export const bagPickSelect = defineButton({
  prefix: "bagcat",
  async execute(interaction, [userId], container) {
    if (interaction.user.id !== userId) {
      await interaction.reply(ephemeral(errorNotice("Essa mochila não é sua.")));
      return;
    }
    const pocket = interaction.isStringSelectMenu() ? interaction.values[0] : undefined;
    await interaction.update({ ...(await bagCard(container, userId, interaction.user.username, interaction.guildId ?? "", isPocket(pocket) ? pocket : "items")), attachments: [] });
  },
});

export const bagItemSelect = defineButton({
  prefix: "bagitem",
  async execute(interaction, [userId, pocket], container) {
    if (interaction.user.id !== userId) {
      await interaction.reply(ephemeral(errorNotice("Essa mochila não é sua.")));
      return;
    }
    const index = interaction.isStringSelectMenu() ? Number(interaction.values[0]) || 0 : 0;
    await interaction.update({ ...(await bagCard(container, userId, interaction.user.username, interaction.guildId ?? "", isPocket(pocket) ? pocket : "items", index)), attachments: [] });
  },
});

/** O Usar da mochila: abre a tela do item (Pokémon, Teachy TV, Fame Checker) na mesma mensagem; o Repel vale na hora. */
export const bagUseButton = defineButton({
  prefix: "baguse",
  async execute(interaction, [userId, item], container) {
    if (interaction.user.id !== userId || !item) {
      await interaction.reply(ephemeral(errorNotice("Essa mochila não é sua.")));
      return;
    }
    await interaction.deferUpdate();
    const payload = await useItem(container, userId, interaction.user.username, interaction.guildId, item, undefined, { client: interaction.client, guild: interaction.guild });
    const pocket = container.gameData.item(item)?.pocket;
    const back = isPocket(pocket) ? pocket : "items";
    // o que não abre outra tela (Repel, erro) aparece na própria mochila, com o cursor no item
    if ("content" in payload) {
      await interaction.editReply({ ...(await bagCard(container, userId, interaction.user.username, interaction.guildId ?? "", back, item, payload.content)), attachments: [] });
      return;
    }
    await interaction.editReply({ ...payload, attachments: [] });
  },
});

/** Fechar mochila (a linha CANCELAR do jogo): a mensagem vira só um aviso. */
export const bagCloseButton = defineButton({
  prefix: "bagclose",
  async execute(interaction, [userId]) {
    if (interaction.user.id !== userId) {
      await interaction.reply(ephemeral(errorNotice("Essa mochila não é sua.")));
      return;
    }
    await interaction.update({ ...noticeCard("🎒 Mochila fechada."), attachments: [] });
  },
});

/**
 * DAR da mochila: baggive:<userId>:<item> abre a tela da equipe perguntando a quem dar; baggive:<userId>:<item>:nav:<cursor>
 * move o cursor e baggive:<userId>:<item>:to[:<pokemonId>] (botão ou menu) entrega e volta para a mochila, como no jogo.
 */
export const bagGiveButton = defineButton({
  prefix: "baggive",
  async execute(interaction, [userId, item, step, arg], container) {
    if (interaction.user.id !== userId || !item) {
      await interaction.reply(ephemeral(errorNotice("Essa mochila não é sua.")));
      return;
    }
    await interaction.deferUpdate();
    const choose = (cursor: number, notice?: string) => partyCard(container, userId, interaction.user.username, interaction.guildId, cursor, { give: { item }, ...(notice ? { notice } : {}) });
    if (step !== "to") {
      const at = interaction.isStringSelectMenu() && step === "nav" ? Number(interaction.values[0]) : Number(arg);
      await interaction.editReply({ ...(await choose(step === "nav" ? at || 0 : 0)), attachments: [] });
      return;
    }
    const pokemonId = interaction.isStringSelectMenu() ? interaction.values[0] : arg;
    const owned = await container.pokemon.findById(Number(pokemonId));
    const party = await container.game.party(userId);
    const slot = Math.max(0, party.findIndex((member) => member.id === owned?.id));
    if (!owned || owned.ownerId !== userId) {
      await interaction.editReply({ ...(await choose(0, "⚠️ Esse Pokémon não está mais com você.")), attachments: [] });
      return;
    }
    // na vez do jogador e com o Pokémon lido de novo: outra tela pode ter mudado o item dele neste instante
    const change = await withCampaignLock(userId, async (): Promise<HeldChange> => {
      const current = await container.pokemon.findById(owned.id);
      return current?.ownerId === userId ? giveHeldItem(container, userId, current, item) : { ok: false, reason: "Esse Pokémon não está mais com você." };
    });
    if (!change.ok) {
      await interaction.editReply({ ...(await choose(slot, "⚠️ " + change.reason)), attachments: [] });
      return;
    }
    const pocket = container.gameData.item(item)?.pocket;
    const payload = await bagCard(container, userId, interaction.user.username, interaction.guildId ?? "", isPocket(pocket) ? pocket : "items", 0, heldChangeNotice(container, owned, change));
    await interaction.editReply({ ...payload, attachments: [] });
  },
});

/**
 * JOGAR FORA (Task_ItemMenuAction_Toss, item_menu.c:1484): bagtoss:<userId>:<item> pergunta quantos; :q:<n> (ou o modal
 * de :ask) pede a confirmação; :yes:<n> joga fora e :no volta para a mochila com o cursor no item.
 */
export const bagTossButton = defineButton({
  prefix: "bagtoss",
  async execute(interaction, [userId, item, step, arg], container) {
    if (interaction.user.id !== userId || !item) {
      await interaction.reply(ephemeral(errorNotice("Essa mochila não é sua.")));
      return;
    }
    const data = container.gameData.item(item);
    const have = (await container.bag.get(userId))[item] ?? 0;
    if (step === "ask") {
      const max = Math.max(1, Math.min(have, Number(arg) || have));
      const input = new TextInputBuilder().setCustomId("qty").setLabel(("Quantidade (1 a " + max + ")").slice(0, 45)).setStyle(TextInputStyle.Short).setMinLength(1).setMaxLength(String(max).length).setRequired(true);
      await interaction.showModal(new ModalBuilder().setCustomId(customId("bagtoss", userId, item)).setTitle(("Jogar fora " + (data?.displayName ?? item)).slice(0, 45)).addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(input)));
      return;
    }
    await interaction.deferUpdate();
    await interaction.editReply({ ...(await tossScreen(container, interaction.user.username, interaction.guildId ?? "", userId, item, step, Number(arg))), attachments: [] });
  },
  async modal(interaction, [userId, item], container) {
    if (interaction.user.id !== userId || !item) return;
    await interaction.deferUpdate();
    const typed = interaction.fields.getTextInputValue("qty").trim();
    await interaction.editReply({ ...(await tossScreen(container, interaction.user.username, interaction.guildId ?? "", userId, item, "q", /^\d+$/.test(typed) ? Number(typed) : NaN)), attachments: [] });
  },
});

async function tossScreen(container: Parameters<typeof bagCard>[0], username: string, guildId: string, userId: string, item: string, step: string | undefined, quantity: number) {
  const data = container.gameData.item(item);
  const pocket = isPocket(data?.pocket) ? data!.pocket : "items";
  const have = (await container.bag.get(userId))[item] ?? 0;
  const back = (notice?: string) => bagCard(container, userId, username, guildId, pocket, item, notice);
  if (!data || !canToss(data)) return back("⚠️ Esse item não pode ser jogado fora.");
  if (await inBattle(container, userId)) return back("⚠️ " + IN_BATTLE_MESSAGE);
  if (!have) return back("Você não tem " + data.displayName + ".");
  if (step === "no") return back();
  if (step === "q" || step === "yes") {
    if (!(Number.isInteger(quantity) && quantity >= 1 && quantity <= have)) return bagCard(container, userId, username, guildId, pocket, item, "⚠️ Digite um número de 1 a " + have + " (é o que você tem).", {});
    if (step === "q") return bagCard(container, userId, username, guildId, pocket, item, undefined, { quantity });
    // Task_TossItem_Yes: gText_ThrewAwayStrVar2StrVar1s
    if (!(await container.bag.take(userId, item, quantity))) return back("Você não tem tudo isso.");
    return back("🗑️ Você jogou fora " + quantity + "× " + (container.emojis.item(item, "") + " **" + data.displayName + "**").trim() + ".");
  }
  return bagCard(container, userId, username, guildId, pocket, item, undefined, {});
}

const USE_WORDS = new Set(["usar", "use"]);

export default defineCommand({
  name: "mochila",
  description: "Abre a sua mochila, separada em bolsos como no jogo. Com usar <item>, usa um item direto; com a posição na equipe (1 a 6), já usa nesse Pokémon. Ex.: .mochila usar potion 1.",
  aliases: ["bolsa", "bag", "itens", "inventario", "inventário"],
  usage: "[itens|bolas|tm|berries|chave] | usar <item> [posição na equipe]",
  slash: defineSlash({
    data: slashCommand("mochila", "Sua mochila: ver os bolsos ou usar um item")
      .addSubcommand((sub) =>
        sub
          .setName("ver")
          .setDescription("Abre a sua mochila")
          .addStringOption((option) =>
            option
              .setName("bolso")
              .setDescription("O bolso que abre primeiro")
              .addChoices({ name: "Itens", value: "itens" }, { name: "Poké Balls", value: "bolas" }, { name: "TMs e HMs", value: "tm" }, { name: "Berries", value: "berries" }, { name: "Itens-chave", value: "chave" }),
          ),
      )
      .addSubcommand((sub) =>
        sub
          .setName("usar")
          .setDescription("Usa um item da mochila")
          .addStringOption((option) => option.setName("item").setDescription("O item (escolha da lista)").setRequired(true).setAutocomplete(true).setMaxLength(60))
          .addIntegerOption((option) => partySlotOption(option, false, "posicao", "Em qual Pokémon da equipe (1 a 6)")),
      ),
    args: (options) => (options.subcommand === "usar" ? ["usar", ...argsOf(options, "item", "posicao")] : argsOf(options, "bolso")),
    defer: true,
    autocomplete: (focus, { userId, container }) => (focus.name === "item" ? bagChoices(container, userId, focus.value) : partyChoices(container, userId, focus.value)),
  }),
  async execute(context) {
    const { message, args, prefix, container } = context;
    if (USE_WORDS.has(args[0]?.toLowerCase() ?? "")) {
      await useCommand({ ...context, args: args.slice(1) });
      return;
    }
    if (!(await container.trainers.find(message.author.id))) {
      await message.reply(errorNotice(`Você ainda não começou! Use \`${prefix}cadastro\`.`));
      return;
    }
    const pocket = POCKET_ALIASES[args[0]?.toLowerCase() ?? ""] ?? "items";
    await message.reply(await bagCard(container, message.author.id, message.author.username, message.guildId, isPocket(pocket) ? pocket : "items"));
  },
});
