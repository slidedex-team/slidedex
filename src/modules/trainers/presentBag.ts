import { gameOf } from "../../db/saves.js";
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, StringSelectMenuBuilder, type AttachmentBuilder, type MessageActionRowComponentBuilder } from "discord.js";
import type { Container } from "../../core/container.js";
import { customId } from "../../core/interactions/types.js";
import type { ItemData } from "../../domain/gamedata.js";
import type { OwnedPokemon } from "../../db/repositories/PokemonRepository.js";
import { renderBagScreen } from "../bag-render/index.js";
import type { BattleRenderVersionGroup } from "../battle-render/index.js";
import { canHold, HELD_PREFIX } from "../items/heldItems.js";
import { pokemonName } from "../pokemon/presentPokemon.js";
import { isFieldUsable, machineMove } from "../items/itemFlow.js";
import { POCKET_LABELS } from "../presentation/labels.js";
import { berryPowderOf } from "../campaign/script.js";
import { regionOf } from "../../db/saves.js";
import { isMail } from "../mail/mail.js";
import { MAIL_PREFIX, writeMailButton } from "../mail/present.js";
import { attachment, COLORS, componentEmoji, gallery, separator, text, v2, type V2Payload } from "../ui/v2.js";
import { pageButtons, pagedSelect, row, selectMenu, type PickOption, type Row } from "../ui/picker.js";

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
  /** A posição na lista do bolso, ou o nome do item (voltar para a mochila com o cursor nele). */
  cursor: number | string;
}

export interface BagView {
  versionGroup: BattleRenderVersionGroup;
  current: Pocket;
  /** Bolsos navegáveis com ◀▶ (no FRLG a TM Case e a Berry Pouch ficam fora, em botões próprios). */
  main: readonly Pocket[];
  entries: { item: ItemData | undefined; name: string; quantity: number; /** O golpe do TM/HM. */ move?: string }[];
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
    .map(([name, quantity]) => {
      const move = machineMoves.get(name)?.displayName;
      return { item: container.gameData.item(name), name, quantity, ...(move ? { move } : {}) };
    })
    .filter((entry) => (entry.item?.pocket ?? "items") === current)
    .sort((a, b) => Number(isHm(b.name)) - Number(isHm(a.name)) || (a.item?.id ?? 0) - (b.item?.id ?? 0));
  // sem a linha CANCELAR do jogo: o cursor fica sempre num item (o select escolhe, não há o que cancelar)
  const at = typeof options.cursor === "string" ? Math.max(0, entries.findIndex((entry) => entry.name === options.cursor)) : options.cursor;
  const row = Math.min(Math.max(0, at), Math.max(0, entries.length - 1));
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

const POCKET_EMOJI: Record<Pocket, [string, string]> = {
  items: ["potion", "🎒"],
  "key-items": ["bicycle", "🔑"],
  "poke-balls": ["poke-ball", "⚪"],
  "tm-hm": ["tm-case", "💿"],
  berries: ["berry-pouch", "🍓"],
};

/** O nome de um bolso (no FRLG, a TM Case e a Berry Pouch) e o emoji dele. */
export function pocketLabel(container: Container, view: Pick<BagView, "versionGroup">, pocket: Pocket): { label: string; emoji: ReturnType<typeof componentEmoji> } {
  const caseName = view.versionGroup === "firered-leafgreen" ? FRLG_CASES[pocket] : undefined;
  const [item, fallback] = POCKET_EMOJI[pocket];
  return { label: caseName ?? POCKET_LABELS[pocket] ?? pocket, emoji: componentEmoji(container.emojis.item(item, fallback)) ?? componentEmoji(fallback) };
}

/** A linha de um item no select: nome, quantidade (os itens-chave não têm) e o golpe do TM. */
export function bagEntryOption(container: Container, entry: BagView["entries"][number], index: number): PickOption {
  const name = entry.item?.displayName ?? entry.name;
  const amount = entry.item?.pocket === "key-items" ? "" : " ×" + entry.quantity;
  const description = entry.item ? (container.text.itemDescription(entry.item) ?? entry.item.shortEffect) : undefined;
  return {
    label: name + (entry.move ? " · " + entry.move : "") + amount,
    value: String(index),
    description: description?.replace(/\s+/g, " "),
    emoji: componentEmoji(container.emojis.item(entry.name)),
  };
}

export interface BagPickerIds {
  /** Select do bolso (o valor é o bolso). */
  pocket: string;
  /** Select do item (o valor é a posição na lista do bolso). */
  item: string;
  /** Botões de página: o índice do primeiro item da página de destino. */
  page: (start: number, label: string) => string;
}

/**
 * Os selects da mochila: o bolso (no FRLG também a TM Case e a Berry Pouch) e o item do bolso, com a página quando
 * passa de 25. Devolve as linhas e os botões de página (que vão junto dos botões de ação, na mesma linha).
 */
export function bagPicker(container: Container, view: BagView, ids: BagPickerIds, cases: readonly Pocket[] = ["tm-hm", "berries"]): { rows: Row[]; pages: ButtonBuilder[] } {
  const pockets = [...view.main, ...(view.versionGroup === "firered-leafgreen" ? cases : [])];
  const pocketMenu = selectMenu(
    ids.pocket,
    "Bolso",
    pockets.map((pocket) => ({ value: pocket, ...pocketLabel(container, view, pocket) })),
    view.current,
  );
  const rows = [row(pocketMenu)];
  if (!view.entries.length) return { rows, pages: [] };
  const items = pagedSelect(ids.item, "Escolha um item", view.entries.map((entry, index) => bagEntryOption(container, entry, index)), view.row);
  rows.push(row(items.menu));
  return { rows, pages: pageButtons(items, ids.page) };
}

/** Item de um Pokémon (o "ITEM" da tela de equipe): a mochila do jogo para escolher o que ele vai segurar. */
export async function heldBagCard(container: Container, owned: OwnedPokemon, guildId: string | null, pocket: Pocket = "items", cursor = 0, notice?: string): Promise<V2Payload> {
  const userId = owned.ownerId;
  const [bag, trainer] = await Promise.all([container.bag.get(userId), container.trainers.find(userId)]);
  const versionGroup = gameOf(userId);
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
  const picker = bagPicker(container, view, {
    pocket: customId(HELD_PREFIX, userId, owned.id, "cat"),
    item: customId(HELD_PREFIX, userId, owned.id, "pick", view.current),
    page: (start, label) => customId(HELD_PREFIX, userId, owned.id, "bag", view.current, start, label),
  });
  for (const pickerRow of picker.rows) card.addActionRowComponents(pickerRow);
  const selected = view.entries[view.row];
  const actions: ButtonBuilder[] = [...picker.pages];
  if (selected && canHold(selected.item) && selected.name !== owned.data.heldItem) {
    const label = (heldName ? "Trocar por " : "Dar ") + (selected.item?.displayName ?? selected.name) + (heldName ? "" : " a " + name);
    actions.push(
      isMail(selected.name) && !isMail(owned.data.heldItem)
        ? writeMailButton(userId, owned.id, selected.name, "party", "Escrever e dar " + (selected.item?.displayName ?? selected.name))
        : new ButtonBuilder().setCustomId(customId(HELD_PREFIX, userId, owned.id, "give", view.current, view.row, selected.name)).setLabel(label.slice(0, 80)).setStyle(ButtonStyle.Primary).setEmoji("🤲"),
    );
  }
  if (isMail(owned.data.heldItem)) actions.push(new ButtonBuilder().setCustomId(customId(MAIL_PREFIX, userId, "read", owned.id)).setLabel("Carta").setStyle(ButtonStyle.Secondary).setEmoji(container.emojis.item(owned.data.heldItem!, "✉️")));
  else if (owned.data.heldItem) actions.push(new ButtonBuilder().setCustomId(customId(HELD_PREFIX, userId, owned.id, "take", view.current, view.row)).setLabel("Tirar o item").setStyle(ButtonStyle.Danger));
  actions.push(new ButtonBuilder().setCustomId(customId(HELD_PREFIX, userId, owned.id, "party")).setLabel("Equipe").setStyle(ButtonStyle.Secondary).setEmoji("🐾"));
  card.addActionRowComponents(row(...actions.slice(0, 5)));
  return v2(card, view.image ? [view.image.file] : []);
}

/** Itens que o botão Usar da mochila resolve (os de usar num Pokémon e os que abrem a própria tela ou valem na hora). */
const USE_FROM_BAG = new Set(["repel", "super-repel", "max-repel", "teachy-tv", "fame-checker", "town-map", "poke-flute", "escape-rope", "dowsing-machine", "white-flute", "black-flute", "wailmer-pail", "pokeblock-case"]);

export function canUseFromBag(item: string, party: { data: { versionGroup: OwnedPokemon["data"]["versionGroup"] } }[]): boolean {
  return USE_FROM_BAG.has(item) || party.some((owned) => isFieldUsable(item, owned.data.versionGroup));
}

/**
 * TOSS (sContextMenuItems_Field, item_menu.c:209, e o da Berry Pouch): Itens, Poké Balls e Berries podem ser jogados
 * fora; itens-chave não têm a opção e a TM Case não tem TOSS (tm_case.c:221).
 */
export function canToss(item: ItemData | undefined): boolean {
  return Boolean(item && ["items", "poke-balls", "berries"].includes(item.pocket));
}

/** Jogar fora: sem quantidade é a pergunta "quantos?"; com ela, a confirmação do jogo. */
export interface BagToss {
  quantity?: number;
}

export async function bagCard(container: Container, userId: string, ownerName: string, guildId: string, pocket: Pocket, cursor: number | string = 0, notice?: string, toss?: BagToss): Promise<V2Payload> {
  const [bag, trainer, party] = await Promise.all([
    container.bag.get(userId),
    container.trainers.find(userId),
    container.game.party(userId),
  ]);
  const versionGroup = gameOf(userId);
  const view = await bagView(container, { bag, versionGroup, gender: trainer?.gender === "female" ? "female" : "male", pocket, cursor });
  const money = `₽${(trainer?.money ?? 0).toLocaleString("pt-BR")}`;

  const card = new ContainerBuilder().setAccentColor(COLORS.brand).addTextDisplayComponents(text(`### 🎒 Mochila de ${ownerName}`));
  if (view.image) card.addMediaGalleryComponents(gallery({ url: view.image.url, description: view.caption }));
  else card.addTextDisplayComponents(text(...bagTextFallback(container, view)));
  if (notice) card.addTextDisplayComponents(text(notice));
  const selected = view.entries[view.row];
  // FieldUseFunc_PowderJar: "POWDER QTY: {quantidade}"
  if (selected?.name === "powder-jar") {
    const campaign = await container.campaigns?.get(userId).catch(() => undefined);
    card.addTextDisplayComponents(text("🫙 **Berry Powder:** " + (campaign ? berryPowderOf(campaign.state) : 0) + " · troque com o homem da casa de Cerulean ao lado da loja de bicicletas."));
  }
  card.addSeparatorComponents(separator()).addTextDisplayComponents(text(`-# Dinheiro: ${money}`));
  // o bolso e o item nos selects; escolher só mostra a descrição, e o botão faz (o menu USAR/DAR do jogo)
  const picker = bagPicker(container, view, {
    pocket: customId("bagcat", userId),
    item: customId("bagitem", userId, view.current),
    page: (start, label) => customId("bag", userId, view.current, start, label),
  });
  for (const pickerRow of picker.rows) card.addActionRowComponents(pickerRow);
  if (toss && selected && canToss(selected.item)) {
    const name = selected.item?.displayName ?? selected.name;
    const tossId = (...args: (string | number)[]) => customId("bagtoss", userId, selected.name, ...args);
    if (toss.quantity === undefined) {
      // Task_ItemMenuAction_Toss: gText_TossOutHowManyStrVar1s
      card.addTextDisplayComponents(text("Jogar fora quantos " + container.emojis.item(selected.name, "") + " **" + name + "**? Você tem ×" + selected.quantity + "."));
      const amounts = [1, 5, 10].filter((amount) => amount < selected.quantity);
      card.addActionRowComponents(
        row(
          ...amounts.map((amount) => new ButtonBuilder().setCustomId(tossId("q", amount)).setLabel("×" + amount).setStyle(ButtonStyle.Secondary)),
          new ButtonBuilder().setCustomId(tossId("q", selected.quantity)).setLabel("Todos (" + selected.quantity + ")").setStyle(ButtonStyle.Danger),
          ...(selected.quantity > 1 ? [new ButtonBuilder().setCustomId(tossId("ask", selected.quantity)).setLabel("Outra quantidade…").setStyle(ButtonStyle.Secondary).setEmoji("✏️")] : []),
        ),
        row(new ButtonBuilder().setCustomId(tossId("no")).setLabel("Cancelar").setStyle(ButtonStyle.Secondary)),
      );
    } else {
      // Task_ConfirmTossItems: gText_ThrowAwayStrVar2OfThisItemQM com Sim/Não
      card.addTextDisplayComponents(text("Jogar fora " + toss.quantity + " deste item? (" + container.emojis.item(selected.name, "") + " **" + name + "**)"));
      card.addActionRowComponents(row(new ButtonBuilder().setCustomId(tossId("yes", toss.quantity)).setLabel("Sim").setStyle(ButtonStyle.Danger), new ButtonBuilder().setCustomId(tossId("no")).setLabel("Não").setStyle(ButtonStyle.Secondary)));
    }
    return v2(card, view.image ? [view.image.file] : []);
  }
  const actions: ButtonBuilder[] = [...picker.pages];
  const taught = selected ? machineMove(container, selected.name) : undefined;
  // GetItemFieldFunc: em Hoenn toda Berry se planta na terra fofa, até a que nenhum Pokémon come
  const plantable = selected?.item?.pocket === "berries" && regionOf(userId) === "hoenn";
  if (selected && (canUseFromBag(selected.name, party) || plantable || (taught && party.length))) {
    const name = selected.item?.displayName ?? selected.name;
    const label = selected.name === "teachy-tv" ? "Ligar a Teachy TV" : selected.name === "fame-checker" ? "Abrir o Fame Checker" : selected.name === "town-map" ? "Abrir o Town Map" : selected.name === "pokeblock-case" ? "Abrir o Pokéblock Case" : taught ? "Usar " + name + " (" + (container.gameData.move(taught)?.displayName ?? taught) + ")" : "Usar " + name;
    actions.push(new ButtonBuilder().setCustomId(customId("baguse", userId, selected.name)).setLabel(label.slice(0, 80)).setStyle(ButtonStyle.Primary).setEmoji(componentEmoji(container.emojis.item(selected.name)) ?? "🎒"));
  }
  // FieldUseFunc_Mail: o VER da carta mostra o papel sem mensagem
  if (selected && isMail(selected.name)) actions.push(new ButtonBuilder().setCustomId(customId(MAIL_PREFIX, userId, "paper", selected.name)).setLabel("Ver " + (selected.item?.displayName ?? selected.name)).setStyle(ButtonStyle.Secondary).setEmoji(componentEmoji(container.emojis.item(selected.name)) ?? "✉️"));
  if (selected && canHold(selected.item) && party.length) {
    actions.push(new ButtonBuilder().setCustomId(customId("baggive", userId, selected.name)).setLabel("Dar a um Pokémon").setStyle(ButtonStyle.Secondary).setEmoji("🤲"));
  }
  if (actions.length) card.addActionRowComponents(row(...actions));
  if (selected && canToss(selected.item)) card.addActionRowComponents(row(new ButtonBuilder().setCustomId(customId("bagtoss", userId, selected.name)).setLabel("Jogar fora").setStyle(ButtonStyle.Danger).setEmoji("🗑️")));
  return v2(card, view.image ? [view.image.file] : []);
}
