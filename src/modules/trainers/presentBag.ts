import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, StringSelectMenuBuilder, type AttachmentBuilder, type MessageActionRowComponentBuilder } from "discord.js";
import type { Container } from "../../core/container.js";
import { customId } from "../../core/interactions/types.js";
import type { ItemData } from "../../domain/gamedata.js";
import { DEFAULT_REGION, REGIONS } from "../../domain/games.js";
import type { OwnedPokemon } from "../../db/repositories/PokemonRepository.js";
import { renderBagScreen } from "../bag-render/index.js";
import { battleRenderVersionGroup, type BattleRenderVersionGroup } from "../battle-render/index.js";
import { canHold, HELD_PREFIX } from "../items/heldItems.js";
import { pokemonName } from "../pokemon/presentPokemon.js";
import { isFieldUsable } from "../items/itemFlow.js";
import { POCKET_LABELS } from "../presentation/labels.js";
import { berryPowderOf } from "../campaign/script.js";
import { attachment, COLORS, componentEmoji, gallery, separator, text, v2, type V2Payload } from "../ui/v2.js";

export const POCKETS = ["items", "poke-balls", "tm-hm", "berries", "key-items"] as const;
export type Pocket = (typeof POCKETS)[number];

const GAME_POCKETS = {
  "firered-leafgreen": ["items", "key-items", "poke-balls"],
  emerald: ["items", "poke-balls", "tm-hm", "berries", "key-items"],
} as const satisfies Record<string, readonly Pocket[]>;

const FRLG_CASES: Partial<Record<Pocket, string>> = { "tm-hm": "TM Case", berries: "Berry Pouch" };

export function isPocket(value: string | undefined): value is Pocket {
  return POCKETS.includes(value as Pocket);
}

export interface BagViewOptions {
  bag: Record<string, number>;
  versionGroup: BattleRenderVersionGroup;
  gender: "male" | "female";
  pocket: Pocket;
  cursor: number;
}

export interface BagView {
  versionGroup: BattleRenderVersionGroup;
  current: Pocket;
  /** Bolsos navegáveis com ◀▶ (no FRLG a TM Case e a Berry Pouch ficam fora, em botões próprios). */
  main: readonly Pocket[];
  entries: { item: ItemData | undefined; name: string; quantity: number }[];
  row: number;
  image?: { file: AttachmentBuilder; url: string };
  caption: string;
}

export function bagPockets(versionGroup: BattleRenderVersionGroup): readonly Pocket[] {
  return [...GAME_POCKETS[versionGroup], ...(versionGroup === "firered-leafgreen" ? (["tm-hm", "berries"] as const) : [])];
}

/** Monta a tela da mochila (imagem do jogo) para um bolso e uma posição do cursor; usada no `.mochila` e na batalha. */
export async function bagView(container: Container, options: BagViewOptions): Promise<BagView> {
  const { bag, versionGroup } = options;
  const pockets = bagPockets(versionGroup);
  const current: Pocket = pockets.includes(options.pocket) ? options.pocket : "items";
  const machineMoves = new Map(container.gameData.machines(versionGroup).map((machine) => [machine.item, container.gameData.move(machine.move)] as const));
  // TM Case do FRLG (SortPocketAndPlaceHMsFirst): HMs primeiro, depois os TMs por número.
  const hmsFirst = versionGroup === "firered-leafgreen" && current === "tm-hm";
  const isHm = (name: string) => hmsFirst && /^hm\d+$/.test(name);
  const entries = Object.entries(bag)
    .filter(([, quantity]) => quantity > 0)
    .map(([name, quantity]) => ({ item: container.gameData.item(name), name, quantity }))
    .filter((entry) => (entry.item?.pocket ?? "items") === current)
    .sort((a, b) => Number(isHm(b.name)) - Number(isHm(a.name)) || (a.item?.id ?? 0) - (b.item?.id ?? 0));
  const row = Math.min(Math.max(0, options.cursor), entries.length);
  const selected = entries[row];
  const description = selected?.item ? (container.text.itemDescription(selected.item) ?? selected.item.shortEffect) : undefined;
  const png = await renderBagScreen({
    versionGroup,
    gender: options.gender,
    pocket: current,
    items: entries.map(({ item, name, quantity }) => {
      const move = machineMoves.get(name);
      return {
        name,
        displayName: item?.displayName ?? name,
        quantity,
        ...(move ? { moveName: move.displayName, move: { type: move.type, power: move.power, accuracy: move.accuracy, pp: move.pp } } : {}),
      };
    }),
    cursor: row,
    scroll: Math.max(0, row - 3),
    description,
  }).catch((error: unknown) => {
    container.logger?.warn("Falha ao desenhar a mochila", error);
    return undefined;
  });
  const caseName = versionGroup === "firered-leafgreen" ? FRLG_CASES[current] : undefined;
  return {
    versionGroup,
    current,
    main: GAME_POCKETS[versionGroup],
    entries,
    row,
    image: png ? attachment(png, "mochila.png") : undefined,
    caption: caseName ?? `Mochila: ${POCKET_LABELS[current]}`,
  };
}

/** Linhas da lista em texto, quando a imagem não sai. */
export function bagTextFallback(container: Container, view: BagView): string[] {
  const lines = view.entries.map(({ item, name, quantity }, index) => `${index === view.row ? "▶ " : ""}${container.emojis.item(name, "▫️")} **${item?.displayName ?? name}** · ×${quantity}`);
  return [`**${FRLG_CASES[view.current] ?? POCKET_LABELS[view.current]}**`, lines.length ? lines.join("\n") : "-# Vazio."];
}

/** ◀ ▲ ▼ ▶ e, no FRLG, Mochila / TM Case / Berry Pouch; `id` monta o customId de cada destino. */
export function bagNavRows(view: BagView, id: (pocket: Pocket, cursor: number, label: string) => string, cases: readonly Pocket[] = ["tm-hm", "berries"]): ActionRowBuilder<MessageActionRowComponentBuilder>[] {
  const nav = (label: string, nextPocket: Pocket, nextCursor: number, disabled = false) =>
    new ButtonBuilder().setCustomId(id(nextPocket, nextCursor, label)).setLabel(label).setStyle(ButtonStyle.Secondary).setDisabled(disabled);
  const { main, current, row, entries } = view;
  const inMain = main.includes(current);
  const mainIndex = Math.max(0, main.indexOf(current));
  const rows = [
    new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
      nav("◀", main[(mainIndex + main.length - 1) % main.length]!, 0, !inMain),
      nav("▲", current, row - 1, row <= 0),
      nav("▼", current, row + 1, row >= entries.length),
      nav("▶", main[(mainIndex + 1) % main.length]!, 0, !inMain),
    ),
  ];
  if (view.versionGroup === "firered-leafgreen" && cases.length) {
    rows.push(
      new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
        nav("Mochila", "items", 0, inMain),
        ...cases.map((pocket) => nav(FRLG_CASES[pocket]!, pocket, 0, current === pocket)),
      ),
    );
  }
  return rows;
}

/** Item de um Pokémon (o "ITEM" da tela de equipe): a mochila do jogo para escolher o que ele vai segurar. */
export async function heldBagCard(container: Container, owned: OwnedPokemon, guildId: string | null, pocket: Pocket = "items", cursor = 0, notice?: string): Promise<V2Payload> {
  const userId = owned.ownerId;
  const [bag, trainer, settings] = await Promise.all([container.bag.get(userId), container.trainers.find(userId), guildId ? container.guildSettings.get(guildId) : undefined]);
  const versionGroup = battleRenderVersionGroup(REGIONS[settings?.region ?? DEFAULT_REGION].spritePriority[0]);
  const view = await bagView(container, { bag, versionGroup, gender: trainer?.gender === "female" ? "female" : "male", pocket, cursor });
  const name = pokemonName(container, owned.data);
  const heldName = owned.data.heldItem ? (container.gameData.item(owned.data.heldItem)?.displayName ?? owned.data.heldItem) : undefined;
  const card = new ContainerBuilder()
    .setAccentColor(COLORS.brand)
    .addTextDisplayComponents(
      text(
        "### " + container.emojis.pokemon(owned.data.species) + " Item de " + name,
        heldName ? name + " está segurando " + container.emojis.item(owned.data.heldItem!, "🎒") + " **" + heldName + "**." : name + " não está segurando nada.",
      ),
    );
  if (view.image) card.addMediaGalleryComponents(gallery({ url: view.image.url, description: view.caption }));
  else card.addTextDisplayComponents(text(...bagTextFallback(container, view)));
  if (notice) card.addTextDisplayComponents(text(notice));
  card.addSeparatorComponents(separator()).addTextDisplayComponents(text("-# Escolha na mochila o que " + name + " vai segurar. TMs, HMs e itens-chave não podem ser segurados."));
  for (const navRow of bagNavRows(view, (nextPocket, nextCursor, label) => customId(HELD_PREFIX, userId, owned.id, "bag", nextPocket, nextCursor, label))) card.addActionRowComponents(navRow);
  const selected = view.entries[view.row];
  const actions = new ActionRowBuilder<MessageActionRowComponentBuilder>();
  if (selected && canHold(selected.item) && selected.name !== owned.data.heldItem) {
    const label = (heldName ? "Trocar por " : "Dar ") + (selected.item?.displayName ?? selected.name) + (heldName ? "" : " a " + name);
    actions.addComponents(new ButtonBuilder().setCustomId(customId(HELD_PREFIX, userId, owned.id, "give", view.current, view.row, selected.name)).setLabel(label.slice(0, 80)).setStyle(ButtonStyle.Primary).setEmoji("🤲"));
  }
  if (owned.data.heldItem) actions.addComponents(new ButtonBuilder().setCustomId(customId(HELD_PREFIX, userId, owned.id, "take", view.current, view.row)).setLabel("Tirar o item").setStyle(ButtonStyle.Danger));
  actions.addComponents(new ButtonBuilder().setCustomId(customId(HELD_PREFIX, userId, owned.id, "party")).setLabel("Voltar à equipe").setStyle(ButtonStyle.Secondary));
  card.addActionRowComponents(actions);
  return v2(card, view.image ? [view.image.file] : []);
}

export async function bagCard(container: Container, userId: string, ownerName: string, guildId: string, pocket: Pocket, cursor = 0, notice?: string): Promise<V2Payload> {
  const [bag, trainer, settings, party] = await Promise.all([
    container.bag.get(userId),
    container.trainers.find(userId),
    container.guildSettings.get(guildId),
    container.game.party(userId),
  ]);
  const versionGroup = battleRenderVersionGroup(REGIONS[settings.region].spritePriority[0]);
  const view = await bagView(container, { bag, versionGroup, gender: trainer?.gender === "female" ? "female" : "male", pocket, cursor });
  const money = `₽${(trainer?.money ?? 0).toLocaleString("pt-BR")}`;

  const card = new ContainerBuilder().setAccentColor(COLORS.brand).addTextDisplayComponents(text(`### 🎒 Mochila de ${ownerName}`));
  if (view.image) card.addMediaGalleryComponents(gallery({ url: view.image.url, description: view.caption }));
  else card.addTextDisplayComponents(text(...bagTextFallback(container, view)));
  if (notice) card.addTextDisplayComponents(text(notice));
  card.addSeparatorComponents(separator()).addTextDisplayComponents(text(`-# Dinheiro: ${money}`));
  for (const navRow of bagNavRows(view, (nextPocket, nextCursor, label) => customId("bag", userId, nextPocket, nextCursor, label))) card.addActionRowComponents(navRow);
  // o que no jogo é o menu do item (DAR) e a linha CANCELAR da lista viram botões
  const selected = view.entries[view.row];
  const actions = new ActionRowBuilder<MessageActionRowComponentBuilder>();
  if (selected && canHold(selected.item) && party.length) {
    actions.addComponents(new ButtonBuilder().setCustomId(customId("baggive", userId, selected.name)).setLabel(("Dar " + (selected.item?.displayName ?? selected.name) + " a um Pokémon").slice(0, 80)).setStyle(ButtonStyle.Secondary).setEmoji("🤲"));
  }
  // FieldUseFunc_PowderJar: "POWDER QTY: {quantidade}"
  if (selected?.name === "powder-jar") {
    const campaign = await container.campaigns?.get(userId).catch(() => undefined);
    card.addTextDisplayComponents(text("🫙 **Berry Powder:** " + (campaign ? berryPowderOf(campaign.state) : 0) + " · troque com o homem da casa de Cerulean ao lado da loja de bicicletas."));
  }
  if (selected?.name === "teachy-tv") actions.addComponents(new ButtonBuilder().setCustomId(customId("ttv", userId, "menu")).setLabel("Ligar a Teachy TV").setStyle(ButtonStyle.Primary).setEmoji("📺"));
  if (selected?.name === "fame-checker") actions.addComponents(new ButtonBuilder().setCustomId(customId("fc", userId, "p", 0, "main")).setLabel("Abrir o Fame Checker").setStyle(ButtonStyle.Primary).setEmoji(componentEmoji(container.emojis.item("fame-checker")) ?? "📇"));
  // o FECHAR da TM Case e da Berry Pouch guarda o estojo e volta para a mochila; o CANCELAR da mochila fecha tudo
  const inCase = versionGroup === "firered-leafgreen" && (pocket === "tm-hm" || pocket === "berries");
  actions.addComponents(
    inCase
      ? new ButtonBuilder().setCustomId(customId("bag", userId, "items", 0, "fechar")).setLabel("Fechar").setStyle(selected ? ButtonStyle.Secondary : ButtonStyle.Primary).setEmoji("✖️")
      : new ButtonBuilder().setCustomId(customId("bagclose", userId)).setLabel("Fechar mochila").setStyle(selected ? ButtonStyle.Secondary : ButtonStyle.Primary).setEmoji("✖️"),
  );
  card.addActionRowComponents(actions);

  const usable = view.entries.filter(({ name }) => party.some((owned) => isFieldUsable(name, owned.data.versionGroup))).slice(0, 25);
  if (usable.length) {
    card.addActionRowComponents(
      new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(customId("bagsel", userId, view.current))
          .setPlaceholder("Usar um item...")
          .addOptions(usable.map(({ item, name, quantity }) => ({ label: `${item?.displayName ?? name} ×${quantity}`.slice(0, 100), value: name, description: item?.shortEffect?.slice(0, 100) || undefined, emoji: componentEmoji(container.emojis.item(name)) }))),
      ),
    );
  }
  return v2(card, view.image ? [view.image.file] : []);
}
