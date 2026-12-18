import type { Container } from "../../core/container.js";
import { MAX_LEVEL, MAX_MON_MOVES } from "../../domain/pokemon/types.js";
import { CARD_SUBTITLE_WIDTH, CARD_TITLE_WIDTH, WONDER_TEXT_LENGTH, wonderTextWidth, wrapWonderText } from "./render.js";
import { CARD_BODY_LINES, NEWS_BODY_LINES, type ItemReward, type MysteryGiftKind, type PokemonReward } from "./types.js";

/** As regras de criação de uma distribuição (o que cabe nas janelas do cartão e da notícia do FireRed). */

/** PLAYER_NAME_LENGTH: o nome do treinador original tem até 7 letras. */
export const OT_NAME_LENGTH = 7;
/** Espécies da Gen 3 (até o Deoxys). */
const LAST_SPECIES = 386;
/** Validade máxima, em dias. */
export const MAX_VALID_DAYS = 365;

export interface GiftText {
  title: string;
  subtitle: string;
  body: string;
  validDays: number | null;
}

/** Confere o texto digitado: título e subtítulo cabem no cabeçalho e o texto nas linhas do cartão (4) ou da notícia (10). */
export async function checkGiftText(kind: MysteryGiftKind, raw: { title: string; subtitle?: string; body: string; days?: string }): Promise<GiftText | { error: string }> {
  const title = raw.title.replace(/\s+/g, " ").trim();
  const subtitle = (raw.subtitle ?? "").replace(/\s+/g, " ").trim();
  const body = raw.body.replace(/\r/g, "").trim();
  if (!title) return { error: "Escreva um título." };
  const titleWidth = await wonderTextWidth(title);
  const titleMax = kind === "card" ? CARD_TITLE_WIDTH : 224;
  if (title.length > WONDER_TEXT_LENGTH || titleWidth > titleMax) return { error: "O título não cabe no cabeçalho (" + titleWidth + " de " + titleMax + " pixels). Encurte um pouco." };
  if (kind === "card" && subtitle) {
    const width = await wonderTextWidth(subtitle);
    if (subtitle.length > WONDER_TEXT_LENGTH || width > CARD_SUBTITLE_WIDTH) return { error: "O subtítulo não cabe (" + width + " de " + CARD_SUBTITLE_WIDTH + " pixels). Encurte um pouco." };
  }
  if (!body) return { error: "Escreva o texto." };
  const lines = kind === "card" ? CARD_BODY_LINES : NEWS_BODY_LINES;
  if ((await wrapWonderText(body, lines)).overflow) return { error: "O texto passa de " + lines + " linhas " + (kind === "card" ? "do cartão" : "da notícia") + ". Encurte um pouco." };
  const daysText = (raw.days ?? "").trim();
  const days = daysText ? Number(daysText) : null;
  if (days !== null && (!Number.isInteger(days) || days < 1 || days > MAX_VALID_DAYS)) return { error: "A validade é um número de dias (1 a " + MAX_VALID_DAYS + "), ou deixe em branco para não ter prazo." };
  return { title, subtitle: kind === "card" ? subtitle : "", body, validDays: days };
}

export function parseItemReward(container: Pick<Container, "gameData">, query: string, quantityText: string): ItemReward | { error: string } {
  const item = container.gameData.item(query.trim());
  if (!item) return { error: "Não achei o item \"" + query.trim() + "\". Use o nome em inglês, como Rare Candy." };
  const quantity = quantityText.trim() ? Number(quantityText) : 1;
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) return { error: "A quantidade vai de 1 a 99." };
  return { kind: "item", item: item.name, quantity };
}

export function parsePokemonReward(container: Pick<Container, "gameData">, raw: { species: string; level: string; moves: string; otName: string; otId: string }, defaultOtId: number): PokemonReward | { error: string } {
  const query = raw.species.trim().toLowerCase();
  const species = container.gameData.species(/^\d+$/.test(query) ? Number(query) : query.replace(/\s+/g, "-"));
  if (!species || species.dex > LAST_SPECIES) return { error: "Não achei o Pokémon \"" + raw.species.trim() + "\" (vale do #1 ao #386)." };
  const level = raw.level.trim() ? Number(raw.level) : 5;
  if (!Number.isInteger(level) || level < 1 || level > MAX_LEVEL) return { error: "O nível vai de 1 a " + MAX_LEVEL + "." };
  const names = raw.moves.split(/[,;\n]/).map((name) => name.trim()).filter(Boolean);
  if (names.length > MAX_MON_MOVES) return { error: "São no máximo " + MAX_MON_MOVES + " golpes." };
  const moves: string[] = [];
  for (const name of names) {
    const move = container.gameData.move(name.toLowerCase().replace(/\s+/g, "-"));
    if (!move) return { error: "Não achei o golpe \"" + name + "\". Use o nome em inglês, como Thunderbolt." };
    if (!moves.includes(move.name)) moves.push(move.name);
  }
  const otName = raw.otName.replace(/\s+/g, " ").trim();
  if (!otName || [...otName].length > OT_NAME_LENGTH) return { error: "O nome do treinador original (OT) tem de 1 a " + OT_NAME_LENGTH + " letras." };
  const otId = raw.otId.trim() ? Number(raw.otId) : defaultOtId;
  if (!Number.isInteger(otId) || otId < 0 || otId > 65535) return { error: "O ID do treinador original vai de 0 a 65535." };
  return { kind: "pokemon", species: species.dex, level, moves, otName, otId };
}
