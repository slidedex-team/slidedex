import { ContainerBuilder } from "discord.js";
import { defineCommand } from "../../core/commands/types.js";
import { partySlotOption, slashCommand } from "../../core/slash/build.js";
import { argsOf } from "../../core/slash/options.js";
import { defineSlash } from "../../core/slash/types.js";
import type { Container } from "../../core/container.js";
import { customId, defineButton, type ComponentInteraction } from "../../core/interactions/types.js";
import type { OwnedPokemon } from "../../db/repositories/PokemonRepository.js";
import { withCampaignLock } from "../../modules/campaign/lock.js";
import { pcNeighbors } from "../../modules/campaign/pcMoves.js";
import { giveHeldItem, HELD_PREFIX, heldChangeNotice, takeHeldItem, type HeldChange } from "../../modules/items/heldItems.js";
import type { SummaryPage } from "../../modules/summary-render/index.js";
import { pokemonSummaryCard, SUMMARY_BUTTON } from "../../modules/pokemon/summary.js";
import { trainerGender } from "../../modules/registration/flow.js";
import { IN_BATTLE_MESSAGE, inBattle } from "../../modules/battle/BattleService.js";
import { pokemonName } from "../../modules/pokemon/presentPokemon.js";
import { heldBagCard, isPocket } from "../../modules/trainers/presentBag.js";
import { partyCard } from "../../modules/trainers/presentParty.js";
import { PARTY_SIZE } from "../../modules/trainers/TrainerService.js";
import { row, selectMenu } from "../../modules/ui/picker.js";
import { COLORS, componentEmoji, errorNotice, ephemeral, noticeCard, text, v2, type V2Payload } from "../../modules/ui/v2.js";
import { partyChoices } from "../slashChoices.js";
import { closestName, plainName } from "../../shared/text.js";

// o select da tela de Pokémon (party:<userId>, o valor é a posição) e os ▲▼ das mensagens antigas (party:<userId>:<cursor>)
export const partyButton = defineButton({
  prefix: "party",
  async execute(interaction, [userId, cursor], container) {
    if (interaction.user.id !== userId) {
      await interaction.reply(ephemeral(errorNotice("Essa equipe não é sua.")));
      return;
    }
    const at = interaction.isStringSelectMenu() ? Number(interaction.values[0]) : Number(cursor);
    const payload = await partyCard(container, userId, interaction.user.username, interaction.guildId, at || 0);
    await interaction.update({ ...payload, attachments: [] });
  },
});

/** O Pokémon do dono (na equipe ou no PC), ou um aviso só para quem clicou. */
async function ownedBy(interaction: ComponentInteraction, container: Container, userId: string | undefined, pokemonId: string | undefined) {
  if (!userId || interaction.user.id !== userId) {
    await interaction.reply(ephemeral(errorNotice("Essa equipe não é sua.")));
    return undefined;
  }
  const owned = await container.pokemon.findById(Number(pokemonId));
  if (!owned || owned.ownerId !== userId) {
    await interaction.reply(ephemeral(errorNotice("Esse Pokémon não está mais com você.")));
    return undefined;
  }
  return owned;
}

async function partyAt(container: Container, interaction: ComponentInteraction, userId: string, pokemonId: number, notice?: string) {
  const party = await container.game.party(userId);
  return partyCard(container, userId, interaction.user.username, interaction.guildId, Math.max(0, party.findIndex((owned) => owned.id === pokemonId)), notice ? { notice } : {});
}

// Resumo, item, ordem e volta à equipe: partyact:<userId>:<pokemonId>:<info|item|party|pick|lider|trocar|swap> (no swap, o select traz com quem troca)
export const partyActionButton = defineButton({
  prefix: "partyact",
  async execute(interaction, [userId, pokemonId, action], container) {
    if (action === "close") {
      if (interaction.user.id !== userId) {
        await interaction.reply(ephemeral(errorNotice("Essa equipe não é sua.")));
        return;
      }
      await interaction.update({ ...noticeCard("Equipe fechada."), attachments: [] });
      return;
    }
    const picked = action === "pick" && interaction.isStringSelectMenu() ? interaction.values[0] : pokemonId;
    const owned = await ownedBy(interaction, container, userId, picked);
    if (!owned) return;
    if (action === "lider" || action === "trocar" || action === "swap") {
      await withCampaignLock(owned.ownerId, () => arrangeFromCard(interaction, container, owned, action));
      return;
    }
    await interaction.deferUpdate();
    if (action === "item") {
      await interaction.editReply({ ...(await heldBagCard(container, owned, interaction.guildId)), attachments: [] });
      return;
    }
    if (action === "party") {
      await interaction.editReply({ ...(await partyAt(container, interaction, owned.ownerId, owned.id)), attachments: [] });
      return;
    }
    const trainer = await container.trainers.find(owned.ownerId);
    const payload = await pokemonSummaryCard(container, owned, { viewerId: owned.ownerId, ownerName: interaction.user.username, ownerGender: trainerGender(trainer?.gender ?? "male"), guildId: interaction.guildId });
    await interaction.editReply({ ...payload, attachments: [] });
  },
});

/** Tornar líder e Trocar pela tela da equipe, na vez do jogador: as mesmas regras do .equipe lider e do .equipe posicao. */
async function arrangeFromCard(interaction: ComponentInteraction, container: Container, owned: OwnedPokemon, action: "lider" | "trocar" | "swap") {
  const userId = owned.ownerId;
  const party = await container.game.party(userId);
  const a = party.findIndex((member) => member.id === owned.id);
  const target = action === "swap" && interaction.isStringSelectMenu() ? Number(interaction.values[0]) : undefined;
  const b = target === undefined ? -1 : party.findIndex((member) => member.id === target);
  if (a < 0 || (action === "swap" && b < 0)) {
    await interaction.reply(ephemeral(errorNotice("A equipe mudou enquanto isso. Abra a equipe de novo.")));
    return;
  }
  const blocker = await partyOrderBlocker(container, userId, container.config.discord.prefix);
  if (blocker) {
    await interaction.reply(ephemeral(errorNotice(blocker)));
    return;
  }
  await interaction.deferUpdate();
  const show = async (cursor: number, options: { notice?: string; swap?: number }) =>
    interaction.editReply({ ...(await partyCard(container, userId, interaction.user.username, interaction.guildId, cursor, options)), attachments: [] });
  if (action === "trocar") {
    await show(a, { swap: owned.id });
    return;
  }
  if (action === "lider" && a === 0) {
    await show(0, { notice: monLabel(container, owned) + " já é o primeiro da equipe." });
    return;
  }
  const next = action === "lider" ? await container.game.arrangeParty(userId, 0, a, "lead") : await container.game.arrangeParty(userId, a, b);
  if (!next) {
    await show(a, { notice: "⚠️ A equipe mudou enquanto isso." });
    return;
  }
  const done = action === "lider" ? "⭐ " + monLabel(container, owned) + " agora é o primeiro da equipe." : "🔄 " + monLabel(container, owned) + " e " + monLabel(container, party[b]!) + " trocaram de lugar (posições " + (a + 1) + " e " + (b + 1) + ").";
  await show(action === "lider" ? 0 : b, { notice: done });
}

/**
 * ITEM da tela de equipe: held:<userId>:<pokemonId>:bag:<bolso>:<cursor> navega na mochila, give:<bolso>:<cursor>:<item> dá
 * (ou troca) e take tira; depois de dar ou tirar volta para a equipe com o aviso, como no jogo. party volta sem mudar nada.
 */
export const heldItemButton = defineButton({
  prefix: HELD_PREFIX,
  async execute(interaction, [userId, pokemonId, action, pocket, cursor, itemName], container) {
    const owned = await ownedBy(interaction, container, userId, pokemonId);
    if (!owned) return;
    await interaction.deferUpdate();
    if (action === "party") {
      await interaction.editReply({ ...(await partyAt(container, interaction, owned.ownerId, owned.id)), attachments: [] });
      return;
    }
    // os selects da mochila: cat escolhe o bolso, pick o item do bolso (só mostra; o botão é que dá)
    if (action === "cat" || action === "pick") {
      const value = interaction.isStringSelectMenu() ? interaction.values[0] : undefined;
      const where = action === "cat" ? (isPocket(value) ? value : "items") : isPocket(pocket) ? pocket : "items";
      await interaction.editReply({ ...(await heldBagCard(container, owned, interaction.guildId, where, action === "pick" ? Number(value) || 0 : 0)), attachments: [] });
      return;
    }
    const where = isPocket(pocket) ? pocket : "items";
    if (action === "bag") {
      await interaction.editReply({ ...(await heldBagCard(container, owned, interaction.guildId, where, Number(cursor) || 0)), attachments: [] });
      return;
    }
    // mensagens antigas tinham um menu com o item escolhido
    const item = interaction.isStringSelectMenu() ? interaction.values[0] : itemName;
    const change = (action === "give" && item) || action === "take" ? await changeHeldItem(container, owned, action === "give" ? item : undefined) : undefined;
    if (!change?.ok) {
      const notice = change ? "⚠️ " + change.reason : undefined;
      await interaction.editReply({ ...(await heldBagCard(container, owned, interaction.guildId, where, Number(cursor) || 0, notice)), attachments: [] });
      return;
    }
    await interaction.editReply({ ...(await partyAt(container, interaction, owned.ownerId, owned.id, heldChangeNotice(container, owned, change))), attachments: [] });
  },
});

/** Dá (com o item) ou tira o item na vez do jogador, com o Pokémon lido de novo: duas telas não mexem no mesmo item. */
function changeHeldItem(container: Container, { id, ownerId }: OwnedPokemon, item: string | undefined): Promise<HeldChange> {
  return withCampaignLock(ownerId, async () => {
    const current = await container.pokemon.findById(id);
    if (current?.ownerId !== ownerId) return { ok: false, reason: "Esse Pokémon não está mais com você." };
    return item ? giveHeldItem(container, ownerId, current, item) : takeHeldItem(container, ownerId, current);
  });
}

/** As páginas do resumo (Dados, Atributos, Golpes): psum:<quem vê>:<pokemonId>:<página>:<cursor do golpe>:<botão>[:pc, aberto pelo PC]. */
export const summaryButton = defineButton({
  prefix: SUMMARY_BUTTON,
  async execute(interaction, [viewerId, pokemonId, page, cursor, , from], container) {
    if (!interaction.isButton() || !viewerId) return;
    if (interaction.user.id !== viewerId) {
      await interaction.reply(ephemeral(errorNotice("Esse resumo não é seu. Use `.equipe info` para ver os seus Pokémon.")));
      return;
    }
    const [trainer, owned] = await Promise.all([container.trainers.find(viewerId), container.pokemon.findById(Number(pokemonId))]);
    if (!trainer || !owned || owned.ownerId !== viewerId) {
      await interaction.reply(ephemeral(errorNotice("Esse Pokémon não está mais com você.")));
      return;
    }
    await interaction.deferUpdate();
    const campaign = from === "pc" ? await container.campaigns.get(viewerId) : undefined;
    const payload = await pokemonSummaryCard(container, owned, {
      ...(campaign ? { pc: await pcNeighbors(container, viewerId, campaign.state, owned.id) } : {}),
      viewerId,
      ownerName: interaction.user.username,
      ownerGender: trainerGender(trainer.gender),
      guildId: interaction.guildId,
      page: page as SummaryPage,
      moveCursor: Number(cursor) || 0,
    });
    await interaction.editReply({ ...payload, attachments: [] });
  },
});

type PartyAction = "info" | "lider" | "posicao" | "item" | "pc";

const PARTY_ACTIONS: Record<string, PartyAction> = {
  info: "info",
  resumo: "info",
  lider: "lider",
  líder: "lider",
  lead: "lider",
  primeiro: "lider",
  posicao: "posicao",
  posição: "posicao",
  pos: "posicao",
  item: "item",
  adicionar: "pc",
  add: "pc",
  retirar: "pc",
  remover: "pc",
  depositar: "pc",
  pc: "pc",
};

const USAGE: Record<Exclude<PartyAction, "pc">, [string, string]> = {
  info: ["info <posição>", "info 2"],
  lider: ["lider <posição>", "lider 3"],
  posicao: ["posicao <posição> <posição>", "posicao 1 2"],
  item: ["item <posição>", "item 1"],
};

/** A posição na equipe digitada (1 a 6) como índice, "usage" se não é uma posição, ou o aviso se ela está vazia. */
export function partySlot(container: Container, raw: string | undefined, party: OwnedPokemon[]): number | string {
  const size = party.length;
  if (!raw) return "usage";
  // pelo nome também (.equipe info charizard): o apelido ou a espécie de quem está na equipe
  if (!/^\d+$/.test(raw)) {
    const typed = plainName(raw);
    const exact = party.findIndex((owned) => plainName(pokemonName(container, owned.data)) === typed || plainName(container.gameData.species(owned.data.species)?.displayName ?? "") === typed);
    if (exact >= 0) return exact;
    const guess = closestName(raw, party, (owned) => [pokemonName(container, owned.data), container.gameData.species(owned.data.species)?.displayName ?? ""]);
    return guess ? party.indexOf(guess) : "usage";
  }
  const value = Number(raw);
  if (value < 1 || value > PARTY_SIZE) return "usage";
  if (value > size) return size ? "Só tem " + size + " Pokémon na equipe. Use uma posição de 1 a " + size + " ou o nome." : "Sua equipe está vazia.";
  return value - 1;
}

/**
 * Mudar a ordem da equipe é o TROCAR da tela de Pokémon, que o jogo só abre com o jogador livre no mapa: não vale
 * na batalha, no Cable Club, no meio de uma conversa ou tela do jogo (loja, PC, escolher um Pokémon) nem andando
 * numa viagem (o primeiro da equipe conta para os encontros e o Repel do caminho).
 */
export async function partyOrderBlocker(container: Container, userId: string, prefix: string): Promise<string | undefined> {
  if (await inBattle(container, userId)) return IN_BATTLE_MESSAGE;
  const state = (await container.campaigns?.get(userId))?.state;
  if (!state) return undefined;
  if (state.battle && !state.battleResult) return IN_BATTLE_MESSAGE;
  if (state.link || state.script?.pause?.kind === "link") return "Você está no Cable Club agora. Saia da sala para mudar a ordem da equipe.";
  if (state.journey?.until !== undefined) return "Você está viajando agora. A ordem da equipe muda quando a viagem parar (`" + prefix + "viagem`).";
  if (state.script) return "Termine o que está aberto no `" + prefix + "jogar` (conversa, loja, PC...) antes de mudar a ordem da equipe.";
  return undefined;
}

function monLabel(container: Container, owned: OwnedPokemon): string {
  return container.emojis.pokemon(owned.data.species) + " **" + pokemonName(container, owned.data) + "**";
}

/** `.equipe info` sem a posição: um select com a equipe; escolher abre o resumo na mesma mensagem. */
function summaryPicker(container: Container, userId: string, party: OwnedPokemon[]): V2Payload {
  const card = new ContainerBuilder().setAccentColor(COLORS.brand).addTextDisplayComponents(text("### 📋 Resumo", "Escolha o Pokémon da equipe."));
  card.addActionRowComponents(
    row(
      selectMenu(
        customId("partyact", userId, 0, "pick"),
        "Escolha um Pokémon",
        party.map((owned, slot) => ({
          label: slot + 1 + ". " + pokemonName(container, owned.data) + (owned.data.isEgg ? "" : " · Nv. " + owned.data.level),
          value: String(owned.id),
          emoji: componentEmoji(container.emojis.pokemon(owned.data.species)),
        })),
      ),
    ),
  );
  return v2(card);
}

export default defineCommand({
  name: "equipe",
  description: "Mostra sua equipe (até 6), como o POKéMON do menu do jogo. Pela posição na equipe (1 a 6) ou pelo nome: info abre o resumo, lider põe em primeiro, posicao troca dois de lugar e item dá ou tira o item. Ex.: .equipe info 2, .equipe info charizard, .equipe lider 3, .equipe posicao 1 2.",
  aliases: ["pokemon", "party", "time"],
  usage: "[info|lider|item <posição> | posicao <posição> <posição>]",
  slash: defineSlash({
    data: slashCommand("equipe", "Sua equipe: resumo, líder, ordem e item segurado")
      .addSubcommand((sub) => sub.setName("ver").setDescription("Mostra a sua equipe"))
      .addSubcommand((sub) => sub.setName("info").setDescription("Abre o resumo de um Pokémon da equipe").addIntegerOption((option) => partySlotOption(option, false)))
      .addSubcommand((sub) => sub.setName("lider").setDescription("Põe um Pokémon em primeiro na equipe").addIntegerOption((option) => partySlotOption(option, true)))
      .addSubcommand((sub) =>
        sub
          .setName("posicao")
          .setDescription("Troca dois Pokémon de lugar na equipe")
          .addIntegerOption((option) => partySlotOption(option, true, "de", "Posição de um deles (1 a 6)"))
          .addIntegerOption((option) => partySlotOption(option, true, "para", "Posição do outro (1 a 6)")),
      )
      .addSubcommand((sub) => sub.setName("item").setDescription("Dá ou tira o item segurado de um Pokémon").addIntegerOption((option) => partySlotOption(option, true))),
    args: (options) => (!options.subcommand || options.subcommand === "ver" ? [] : [options.subcommand, ...argsOf(options, "posicao", "de", "para")]),
    defer: true,
    autocomplete: (focus, { userId, container }) => partyChoices(container, userId, focus.value),
  }),
  async execute({ message, args, prefix, container }) {
    const trainer = await container.trainers.find(message.author.id);
    if (!trainer) {
      await message.reply(errorNotice("Você ainda não começou! Use `" + prefix + "cadastro`."));
      return;
    }
    const [word, ...rest] = args;
    if (!word) {
      await message.reply(await partyCard(container, trainer.userId, message.author.username, message.guildId));
      return;
    }
    const action = Object.hasOwn(PARTY_ACTIONS, word.toLowerCase()) ? PARTY_ACTIONS[word.toLowerCase()] : undefined;
    const code = (line: string) => "`" + prefix + line + "`";
    // o .pokemon era um atalho da Pokédex: quem digita um nome ou número de espécie ganha a dica do .dex
    if (!action) {
      await message.reply(errorNotice("O " + code("equipe") + " mostra a sua equipe. Para ver uma espécie na Pokédex, use " + code("dex " + args.join(" ")) + ". Com a posição na equipe: " + code("equipe info 2") + ", " + code("equipe lider 3") + ", " + code("equipe posicao 1 2") + "."));
      return;
    }
    if (action === "pc") {
      await message.reply(errorNotice("Para guardar ou tirar Pokémon, use o PC do Centro Pokémon no jogo (" + code("jogar") + ")."));
      return;
    }
    const party = await container.game.party(trainer.userId);
    const usage = "Use " + code("equipe " + USAGE[action][0]) + ", por exemplo " + code("equipe " + USAGE[action][1]) + ".";
    if (action === "info" && !rest[0]) {
      await message.reply(party.length ? summaryPicker(container, trainer.userId, party) : errorNotice("Sua equipe está vazia."));
      return;
    }
    const slots = rest.slice(0, action === "posicao" ? 2 : 1).map((raw) => partySlot(container, raw, party));
    if (slots.length < (action === "posicao" ? 2 : 1) || slots.includes("usage")) {
      await message.reply(errorNotice(usage));
      return;
    }
    const problem = slots.find((slot): slot is string => typeof slot === "string");
    if (problem) {
      await message.reply(errorNotice(problem));
      return;
    }
    const [a = 0, b = 0] = slots as number[];
    const owned = party[a]!;
    if (action === "info") {
      await message.reply(await pokemonSummaryCard(container, owned, { viewerId: trainer.userId, ownerName: message.author.username, ownerGender: trainerGender(trainer.gender), guildId: message.guildId }));
      return;
    }
    if (action === "item") {
      await message.reply(await heldBagCard(container, owned, message.guildId));
      return;
    }
    if (action === "lider" && a === 0) {
      await message.reply(errorNotice(monLabel(container, owned) + " já é o primeiro da equipe."));
      return;
    }
    if (action === "posicao" && a === b) {
      await message.reply(errorNotice("Escolha duas posições diferentes. " + usage));
      return;
    }
    const { blocker, next } = await withCampaignLock(trainer.userId, async () => {
      const blocker = await partyOrderBlocker(container, trainer.userId, prefix);
      const current = await container.game.party(trainer.userId);
      if (blocker || current[a]?.id !== owned.id || current[b]?.id !== party[b]?.id) return { blocker, next: undefined };
      return { blocker, next: action === "lider" ? await container.game.arrangeParty(trainer.userId, 0, a, "lead") : await container.game.arrangeParty(trainer.userId, a, b) };
    });
    if (blocker) {
      await message.reply(errorNotice(blocker));
      return;
    }
    if (!next) {
      await message.reply(errorNotice("A equipe mudou enquanto isso. Veja de novo no " + code("equipe") + "."));
      return;
    }
    const done = action === "lider" ? "⭐ " + monLabel(container, owned) + " agora é o primeiro da equipe." : "🔄 " + monLabel(container, owned) + " e " + monLabel(container, party[b]!) + " trocaram de lugar (posições " + (a + 1) + " e " + (b + 1) + ").";
    await message.reply(await partyCard(container, trainer.userId, message.author.username, message.guildId, action === "lider" ? 0 : b, { notice: done }));
  },
});
