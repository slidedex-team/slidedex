import { discordId, gameOf } from "../../db/saves.js";
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, type MessageActionRowComponentBuilder } from "discord.js";
import type { Container } from "../../core/container.js";
import { customId } from "../../core/interactions/types.js";
import type { OwnedPokemon } from "../../db/repositories/PokemonRepository.js";
import { abilityOf, pokemonStats } from "../../domain/pokemon/stats.js";
import { NATURE_NAMES } from "../../domain/stats.js";
import { KANTO_DEX_COUNT, nationalDexEnabled } from "../pokedex/dex.js";
import { TYPE_COLORS } from "../presentation/labels.js";
import { renderSummaryScreen, type SummaryMon, type SummaryMove, type SummaryPage, type SummaryVersionGroup } from "../summary-render/index.js";
import { attachment, COLORS, gallery, text, v2, type V2Payload } from "../ui/v2.js";
import { EXPORT_BUTTON } from "./exportPk3.js";
import { originalTrainer, type OriginalTrainer } from "./originalTrainer.js";
import { emeraldMetPlace, IN_GAME_TRADE, metLocationOf, summaryMetPlace } from "./metLocation.js";
import { ivPercent, pokemonInfoCard } from "./presentPokemon.js";

export const SUMMARY_BUTTON = "psum";

export const PAGE_BUTTONS: Record<SummaryVersionGroup, { page: SummaryPage; label: string; detail?: SummaryPage }[]> = {
  "firered-leafgreen": [
    { page: "info", label: "Dados" },
    { page: "skills", label: "Atributos" },
    { page: "moves", label: "Golpes", detail: "move-detail" },
  ],
  emerald: [
    { page: "info", label: "Dados" },
    { page: "skills", label: "Atributos" },
    { page: "moves", label: "Golpes", detail: "move-detail" },
    { page: "contest-moves", label: "Concursos", detail: "contest-detail" },
  ],
};

export interface SummaryView {
  viewerId: string;
  ownerName: string;
  ownerGender: "male" | "female";
  guildId: string | null;
  page?: SummaryPage;
  moveCursor?: number;
  /** Aberto pelo SUMMARY do PC (pcNeighbors): o antes e o depois são os da caixa ou da equipe, e o botão volta para o PC. */
  pc?: readonly number[];
}

function metInfo(location: string, level: number, versionGroup: SummaryVersionGroup): Pick<SummaryMon, "metLocation" | "origin"> {
  if (location === "Presente") return { metLocation: null, origin: "fateful" };
  // METLOC_IN_GAME_TRADE: o OT é o NPC e o lugar fica fora de Kanto e Sevii, então o memo é o gText_PokeSum_MetInATrade
  if (location === IN_GAME_TRADE) return { metLocation: null, origin: "trade" };
  // chocado: metLevel 0 (o memo mostra nv. 5) e o lugar onde chocou
  const origin = level === 0 ? "hatched" : "met";
  if (!location || location === "unknown") return { metLocation: null, origin };
  if (metLocationOf(location).startsWith("MAPSEC_")) return { metLocation: versionGroup === "emerald" ? emeraldMetPlace(location) : summaryMetPlace(location), origin };
  return { metLocation: location.toUpperCase(), origin };
}

/** metLocation de um ovo dado por alguém (ScriptGiveEgg: METLOC_SPECIAL_EGG); o da Day-Care fica "Day-Care". */
export const EGG_ORIGIN_GIFT = "Ovo especial";

/** `owner`: o dono atual (nome, gênero e OT ID), de quem é o Pokémon que não guardou o OT (originalTrainer). */
export function summaryMon(container: Container, owned: OwnedPokemon, versionGroup: SummaryVersionGroup, owner: OriginalTrainer & { otId?: number }): SummaryMon {
  const { data } = owned;
  const ot = originalTrainer(data, owner);
  const species = container.gameData.species(data.species)!;
  const stats = pokemonStats(data, species);
  const ability = container.gameData.ability(abilityOf(data, species));
  const types = species.forms.find((form) => form.key === data.form)?.types ?? species.types;
  const heldItem = data.heldItem ? container.gameData.item(data.heldItem) : undefined;
  const moves = data.moves.map((slot): SummaryMove => {
    const move = container.gameData.move(slot.move);
    if (!move) return { name: slot.move.toUpperCase(), type: "normal", pp: slot.pp, maxPp: slot.pp, power: null, accuracy: null, description: "" };
    const gameText = move.flavorText[versionGroup] ?? move.flavorText["firered-leafgreen"] ?? move.flavorText.emerald ?? "";
    return {
      id: move.name,
      name: move.displayName.toUpperCase(),
      type: move.type,
      pp: slot.pp,
      maxPp: Math.floor((move.pp * (5 + slot.ppUps)) / 5),
      power: move.power || null,
      accuracy: move.accuracy || null,
      description: container.text?.moveDescription(move) ?? gameText,
    };
  });
  return {
    species: data.species,
    form: data.form,
    shiny: data.shiny,
    personality: data.personality,
    gender: data.gender,
    speciesName: species.displayName.toUpperCase(),
    ...(data.nickname ? { nickname: data.nickname } : {}),
    level: data.level,
    nature: (NATURE_NAMES[data.nature] ?? data.nature).toUpperCase(),
    ability: {
      name: (ability?.displayName ?? "-").toUpperCase(),
      description: (ability && container.text?.abilityDescription(ability)) ?? ability?.description ?? "",
    },
    heldItem: heldItem ? { name: heldItem.displayName.toUpperCase() } : null,
    ball: data.ball,
    otName: [...ot.name].slice(0, 7).join("").trimEnd(),
    otGender: ot.gender,
    otId: data.otId,
    metLevel: data.metLevel,
    ...metInfo(data.metLocation, data.metLevel, versionGroup),
    // PokeSum_BufferOtName_IsEqualToCurrentOwner: de outro treinador pelo mesmo critério do bot (isTraded, só o OT ID)
    ...(owner.otId !== undefined && data.otId !== owner.otId ? { notHeldByOt: true } : {}),
    ...(data.isEgg ? { nickname: "OVO", ball: "poke-ball", egg: { cycles: data.friendship, origin: data.metLocation === EGG_ORIGIN_GIFT ? (versionGroup === "emerald" ? "hot-springs" : "traveling-man") : "daycare" } } : {}),
    types,
    hp: Math.max(0, data.hp ?? stats.hp),
    maxHp: stats.hp,
    stats: { attack: stats.attack, defense: stats.defense, spAttack: stats.spAttack, spDefense: stats.spDefense, speed: stats.speed },
    exp: {
      current: data.experience,
      levelStart: container.gameData.experienceForLevel(species.growthRate, data.level),
      nextLevel: data.level < 100 ? container.gameData.experienceForLevel(species.growthRate, data.level + 1) : null,
    },
    status: data.status,
    moves,
  };
}

function row(...buttons: ButtonBuilder[]) {
  return new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(...buttons);
}

/** Tela de resumo do jogo (FRLG em Kanto, Emerald em Hoenn) com botões de página, golpes e equipe. */
export async function pokemonSummaryCard(container: Container, owned: OwnedPokemon, view: SummaryView): Promise<V2Payload> {
  // ovo só tem a página INFO
  const egg = !!owned.data.isEgg;
  const versionGroup = gameOf(discordId(owned.ownerId));
  const pages = egg ? [] : PAGE_BUTTONS[versionGroup];
  const page = egg ? "info" : view.page && (pages.some((entry) => entry.page === view.page || entry.detail === view.page)) ? view.page : "info";
  const moveCount = owned.data.moves.length;
  const moveCursor = Math.min(Math.max(0, view.moveCursor ?? 0), Math.max(0, moveCount - 1));
  const ownerTrainer = await container.trainers.find(owned.ownerId);
  const mon = summaryMon(container, owned, versionGroup, { name: view.ownerName, gender: view.ownerGender, ...(ownerTrainer ? { otId: container.game.otId(ownerTrainer) } : {}) });
  if ((versionGroup === "emerald" || mon.species > KANTO_DEX_COUNT) && !(await nationalDexEnabled(container, owned.ownerId))) {
    if (versionGroup === "emerald") mon.dexNumber = container.gameData.species(mon.species)?.pokedex.hoenn ?? null;
    else mon.dexUnknown = true;
  }
  const png = await renderSummaryScreen({ versionGroup, page, moveCursor, mon }, { scale: 3, sprites: container.sprites }).catch((error: unknown) => {
    container.logger?.warn("Falha ao desenhar a tela de resumo", error);
    return undefined;
  });
  if (!png) return pokemonInfoCard(container, owned, view.ownerName);

  const species = container.gameData.species(owned.data.species)!;
  const image = attachment(png, "resumo.png");
  const button = (target: SummaryPage, cursor: number, tag: string) => customId(SUMMARY_BUTTON, view.viewerId, owned.id, target, cursor, tag, ...(view.pc ? ["pc"] : []));
  const card = new ContainerBuilder()
    .setAccentColor(egg ? COLORS.neutral : owned.data.shiny ? COLORS.shiny : TYPE_COLORS[mon.types[0]!])
    .addMediaGalleryComponents(gallery({ url: image.url, description: egg ? "Resumo de um Ovo" : "Resumo de " + (owned.data.nickname ?? species.displayName) }))
    .addTextDisplayComponents(
      text("-# #" + owned.index + " de " + view.ownerName + (egg ? "" : " · IV " + ivPercent(owned.data.ivs) + "%") + " · " + (owned.partySlot !== null ? "na equipe (" + (owned.partySlot + 1) + "º)" : "no PC")),
    );

  if (pages.length) card.addActionRowComponents(
    row(
      ...pages.map((entry) => {
        const current = entry.page === page || entry.detail === page;
        return new ButtonBuilder()
          .setCustomId(button(entry.page, 0, "p"))
          .setLabel(entry.label)
          .setStyle(current ? ButtonStyle.Primary : ButtonStyle.Secondary)
          .setDisabled(current && entry.page === page);
      }),
      ...(view.viewerId === owned.ownerId ? [new ButtonBuilder().setCustomId(customId(EXPORT_BUTTON, view.viewerId, owned.id)).setEmoji("📤").setLabel("Exportar").setStyle(ButtonStyle.Secondary)] : []),
    ),
  );

  const movesPage = pages.find((entry) => entry.page === page || entry.detail === page)?.detail;
  if (movesPage && moveCount > 0) {
    const detail = page === movesPage;
    card.addActionRowComponents(
      row(
        ...owned.data.moves.map((slot, index) => {
          const selected = detail && index === moveCursor;
          return new ButtonBuilder()
            .setCustomId(selected ? button(page === "move-detail" ? "moves" : "contest-moves", 0, "m" + index) : button(movesPage, index, "m" + index))
            .setLabel(container.gameData.move(slot.move)?.displayName ?? slot.move)
            .setStyle(selected ? ButtonStyle.Primary : ButtonStyle.Secondary);
        }),
        // de volta à página de golpes (o CANCELAR do jogo)
        ...(detail ? [new ButtonBuilder().setCustomId(button(page === "move-detail" ? "moves" : "contest-moves", 0, "x")).setLabel("Voltar aos golpes").setStyle(ButtonStyle.Secondary).setEmoji("↩️")] : []),
      ),
    );
  }

  if (view.pc || owned.partySlot !== null) {
    const around = view.pc ?? (await container.pokemon.party(owned.ownerId)).map((member) => member.id);
    const at = around.indexOf(owned.id);
    const buttons: ButtonBuilder[] = [];
    if (around.length > 1 && at >= 0) {
      const previous = around[(at - 1 + around.length) % around.length]!;
      const next = around[(at + 1) % around.length]!;
      const keep = page === "move-detail" ? "moves" : page === "contest-detail" ? "contest-moves" : page;
      buttons.push(
        new ButtonBuilder().setCustomId(customId(SUMMARY_BUTTON, view.viewerId, previous, keep, 0, "u", ...(view.pc ? ["pc"] : []))).setEmoji("⬆️").setLabel("Anterior").setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId(customId(SUMMARY_BUTTON, view.viewerId, next, keep, 0, "d", ...(view.pc ? ["pc"] : []))).setEmoji("⬇️").setLabel("Próximo").setStyle(ButtonStyle.Secondary),
      );
    }
    if (view.pc) buttons.push(new ButtonBuilder().setCustomId(customId("jg", view.viewerId, "pcpick", owned.id)).setEmoji("💻").setLabel("Voltar ao PC").setStyle(ButtonStyle.Secondary));
    // o dono vê o item e volta para a equipe daqui mesmo
    else if (view.viewerId === owned.ownerId) {
      buttons.push(
        new ButtonBuilder().setCustomId(customId("partyact", view.viewerId, owned.id, "item")).setEmoji("🎒").setLabel("Item").setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId(customId("partyact", view.viewerId, owned.id, "party")).setLabel("Equipe").setStyle(ButtonStyle.Secondary),
      );
      // a carta que ele segura (ReadMail), como o CARTA da tela de equipe
      if (owned.data.heldItem?.endsWith("-mail")) buttons.push(new ButtonBuilder().setCustomId(customId("mail", view.viewerId, "read", owned.id)).setEmoji(container.emojis.item(owned.data.heldItem, "✉️")).setLabel("Carta").setStyle(ButtonStyle.Secondary));
    }
    if (buttons.length) card.addActionRowComponents(row(...buttons));
  }

  return v2(card, [image.file]);
}
