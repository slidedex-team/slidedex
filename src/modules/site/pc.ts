import type { Container } from "../../core/container.js";
import type { OwnedPokemon } from "../../db/repositories/PokemonRepository.js";
import { gameOf, inRegion, regionOf } from "../../db/saves.js";
import type { RegionId } from "../../domain/games.js";
import { abilityOf } from "../../domain/pokemon/stats.js";
import { NATURE_NAMES } from "../../domain/stats.js";
import { friendsOf } from "../campaign/emerald/walda.js";
import { pcBoxName, pcBoxWallpaper, pcStorage } from "../campaign/service.js";
import { summaryMon } from "../pokemon/summary.js";
import { memoInput } from "../summary-render/common.js";
import { SUMMARY_TEXT } from "../summary-render/labels.js";
import { canPlay } from "../region/switch.js";
import { PC_BOX_COUNT, PC_BOX_SIZE } from "../trainers/storage.js";
import { boxRef, lockedParty, stuckMon } from "./transfer.js";

/** O Ovo no PC: só o que o resumo do FRLG mostra de um ovo (o nome, quanto falta para chocar e de onde veio). */
export interface SitePcEgg {
  ovo: true;
  /** Por que não sai do lugar (stuckMon). */
  preso?: string;
  /** Qual Pokémon é nas escritas do site (boxRef: um apelido curto, não o número do banco, igual nos dois saves). */
  ref: string;
  nome: string;
  frase: string;
  memo: string;
}

/** Um Pokémon no PC do site: o que o resumo do jogo mostra (sem IVs e EVs, que o jogo também não mostra). */
export interface SitePcMon {
  ovo?: undefined;
  preso?: string;
  ref: string;
  nome: string;
  especie: string;
  numero: number;
  nomeEspecie: string;
  forma?: string;
  nivel: number;
  genero?: "male" | "female";
  shiny?: true;
  tipos: string[];
  natureza: string;
  habilidade: { nome: string; descricao: string };
  item?: { slug: string; nome: string };
  bola: { slug: string; nome: string };
  ps: { atual: number; max: number };
  atributos: { ataque: number; defesa: number; atEsp: number; dfEsp: number; veloc: number };
  exp: { atual: number; falta: number | null };
  status?: string;
  golpes: { slug: string; nome: string; tipo: string; pp: number; ppMax: number }[];
  ot: { nome: string; genero: "male" | "female"; id: string };
  memo: string;
}

export type SitePcEntry = SitePcMon | SitePcEgg;

/** Uma caixa do PC: o nome, o papel de parede (0 a 15, gWallpaperTable) e as 30 vagas (null é vaga livre). */
export interface SitePcBox {
  nome: string;
  papel: number;
  pokemon: (SitePcEntry | null)[];
}

/** O PC de um save, como o PC do jogo mostra: as 14 caixas e a equipe. */
export interface SitePc {
  /** Hoenn: o papel de parede da Walda (WALLPAPER_FRIENDS, o de número 16): desenho, ícone e as duas cores. */
  amigos?: string;
  caixas: SitePcBox[];
  equipe: SitePcEntry[];
  /** Por que a equipe não muda agora (lockedParty); as caixas mudam a qualquer momento. */
  equipePresa?: string;
  /** Quem não tem vaga (só um PC com mais de 420, de antes do limite): aparece à parte, nunca some. */
  semVaga?: SitePcEntry[];
}

const oneLine = (text: string) => text.replace(/\s*\n\s*/g, " ").trim();

/** O resumo de um Pokémon para o site (o mesmo do resumo do jogo no Discord, sem os números escondidos). */
export function sitePcEntry(container: Container, owned: OwnedPokemon, owner: Parameters<typeof summaryMon>[3], game: ReturnType<typeof gameOf> = "firered-leafgreen"): SitePcEntry {
  const { data } = owned;
  const ref = boxRef(owned);
  const text = SUMMARY_TEXT[game];
  const mon = summaryMon(container, owned, game, owner);
  if (mon.egg) {
    const { cycles, origin } = mon.egg;
    // sEggHatchTimeTexts: a frase pelos ciclos que faltam (PrintInfoPage com isEgg)
    const hatch = cycles <= 5 ? 3 : cycles <= 10 ? 2 : cycles <= 40 ? 1 : 0;
    return { ovo: true, ref, nome: "Ovo", frase: oneLine(text.eggHatch[hatch]!), memo: oneLine(text.eggOrigin[origin]) };
  }
  const species = container.gameData.species(data.species)!;
  const ability = container.gameData.ability(abilityOf(data, species));
  const item = data.heldItem ? container.gameData.item(data.heldItem) : undefined;
  const ball = data.ball ?? "poke-ball";
  return {
    ref,
    nome: data.nickname || species.displayName,
    especie: species.name,
    numero: species.dex,
    nomeEspecie: species.displayName,
    ...(data.form && data.form !== "default" ? { forma: data.form } : {}),
    nivel: data.level,
    ...(data.gender === "male" || data.gender === "female" ? { genero: data.gender } : {}),
    ...(data.shiny ? { shiny: true as const } : {}),
    tipos: [...mon.types],
    natureza: NATURE_NAMES[data.nature] ?? data.nature,
    habilidade: { nome: ability?.displayName ?? "-", descricao: oneLine(mon.ability.description) },
    ...(data.heldItem ? { item: { slug: data.heldItem, nome: item?.displayName ?? data.heldItem } } : {}),
    bola: { slug: ball, nome: container.gameData.item(ball)?.displayName ?? ball },
    ps: { atual: mon.hp, max: mon.maxHp },
    atributos: { ataque: mon.stats.attack, defesa: mon.stats.defense, atEsp: mon.stats.spAttack, dfEsp: mon.stats.spDefense, veloc: mon.stats.speed },
    exp: { atual: mon.exp.current, falta: mon.exp.nextLevel === null ? null : Math.max(0, mon.exp.nextLevel - mon.exp.current) },
    ...(mon.status ? { status: mon.status } : {}),
    golpes: mon.moves.flatMap((move) => (move ? [{ slug: move.id ?? move.name.toLowerCase(), nome: (move.id && container.gameData.move(move.id)?.displayName) || move.name, tipo: move.type, pp: move.pp, ppMax: move.maxPp }] : [])),
    ot: { nome: mon.otName, genero: mon.otGender ?? "male", id: String((mon.otId >>> 0) & 0xffff).padStart(5, "0") },
    memo: oneLine(text.memo(memoInput(mon)).map((part) => part.text).join("")),
  };
}

/**
 * O PC de quem pediu no site, o mesmo do PC do Bill no Discord (pcStorage): cada Pokémon na caixa e na vaga dele, com
 * os buracos, sem a equipe e sem os da Day-Care, e o nome e o papel de parede de cada caixa. undefined: sem jogo.
 */
export async function sitePc(container: Container, userId: string, ownerName: string): Promise<SitePc | undefined> {
  const [row, trainer] = await Promise.all([container.campaigns.get(userId), container.trainers.find(userId)]);
  if (!row || !trainer) return undefined;
  const { party, layout } = await pcStorage(container, userId, row.state);
  // a lista de vagas consertada (ou criada, no save de antes) fica guardada: a próxima tela é a mesma
  if (layout.changed) await container.campaigns.save(userId, row.state);
  const owner = { name: ownerName, gender: trainer.gender === "female" ? ("female" as const) : ("male" as const), otId: container.game.otId(trainer) };
  const game = gameOf(userId);
  const entry = (owned: OwnedPokemon): SitePcEntry => {
    const preso = stuckMon(row.state, owned);
    return { ...sitePcEntry(container, owned, owner, game), ...(preso ? { preso } : {}) };
  };
  const { pattern, icon, colors } = friendsOf(row.state);
  const equipePresa = await lockedParty(container, userId, regionOf(userId), row.state);
  return {
    caixas: Array.from({ length: PC_BOX_COUNT }, (_, box) => ({
      nome: pcBoxName(row.state, box),
      papel: pcBoxWallpaper(row.state, box),
      pokemon: layout.slots.slice(box * PC_BOX_SIZE, (box + 1) * PC_BOX_SIZE).map((owned) => (owned ? entry(owned) : null)),
    })),
    equipe: party.slice(0, 6).map(entry),
    ...(equipePresa ? { equipePresa } : {}),
    ...(game === "emerald" ? { amigos: [pattern, icon, ...colors.map((color) => color.map((value) => value.toString(16).padStart(2, "0")).join(""))].join("-") } : {}),
    ...(layout.overflow.length ? { semVaga: layout.overflow.map(entry) } : {}),
  };
}

/** Os PCs da página Pokémon Box: o do save de quem pediu ou, para quem joga nas duas regiões, os dois. */
export async function sitePcs(container: Container, userId: string, ownerName: string): Promise<{ pc?: SitePc; hoenn?: SitePc }> {
  if (container.saves && (await canPlay(container, userId, "hoenn"))) {
    const read = (region: RegionId) => inRegion(region, () => sitePc(container, userId, ownerName));
    const [pc, hoenn] = [await read("kanto"), await read("hoenn")];
    if (pc && hoenn) return { pc, hoenn };
  }
  const pc = await sitePc(container, userId, ownerName);
  return pc ? { pc } : {};
}
