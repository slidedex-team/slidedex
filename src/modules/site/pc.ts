import type { Container } from "../../core/container.js";
import type { OwnedPokemon } from "../../db/repositories/PokemonRepository.js";
import { abilityOf } from "../../domain/pokemon/stats.js";
import { NATURE_NAMES } from "../../domain/stats.js";
import { pcBoxName, pcBoxWallpaper } from "../campaign/service.js";
import { daycareIds } from "../campaign/state.js";
import { summaryMon } from "../pokemon/summary.js";
import { memoInput } from "../summary-render/common.js";
import { SUMMARY_TEXT } from "../summary-render/labels.js";
import { PC_BOX_COUNT, PC_BOX_SIZE } from "../trainers/storage.js";

/** O Ovo no PC: só o que o resumo do FRLG mostra de um ovo (o nome, quanto falta para chocar e de onde veio). */
export interface SitePcEgg {
  ovo: true;
  nome: string;
  frase: string;
  memo: string;
}

/** Um Pokémon no PC do site: o que o resumo do jogo mostra (sem IVs e EVs, que o jogo também não mostra). */
export interface SitePcMon {
  ovo?: undefined;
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

/** O PC de Kanto de um jogador, como o PC do Bill mostra: as 14 caixas e a equipe. */
export interface SitePc {
  caixas: SitePcBox[];
  equipe: SitePcEntry[];
}

const oneLine = (text: string) => text.replace(/\s*\n\s*/g, " ").trim();

/** O resumo de um Pokémon para o site (o mesmo do resumo do jogo no Discord, sem os números escondidos). */
export function sitePcEntry(container: Container, owned: OwnedPokemon, owner: Parameters<typeof summaryMon>[3]): SitePcEntry {
  const { data } = owned;
  const text = SUMMARY_TEXT["firered-leafgreen"];
  const mon = summaryMon(container, owned, "firered-leafgreen", owner);
  if (mon.egg) {
    const { cycles, origin } = mon.egg;
    // sEggHatchTimeTexts: a frase pelos ciclos que faltam (PrintInfoPage com isEgg)
    const hatch = cycles <= 5 ? 3 : cycles <= 10 ? 2 : cycles <= 40 ? 1 : 0;
    return { ovo: true, nome: "Ovo", frase: oneLine(text.eggHatch[hatch]!), memo: oneLine(text.eggOrigin[origin]) };
  }
  const species = container.gameData.species(data.species)!;
  const ability = container.gameData.ability(abilityOf(data, species));
  const item = data.heldItem ? container.gameData.item(data.heldItem) : undefined;
  const ball = data.ball ?? "poke-ball";
  return {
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
 * O PC de quem pediu no site, montado como o PC do Bill no Discord (pcState): as caixas de 30 na ordem em que os
 * Pokémon chegaram, sem a equipe e sem os da Day-Care, com o nome e o papel de parede de cada caixa. undefined: sem jogo.
 */
export async function sitePc(container: Container, userId: string, ownerName: string): Promise<SitePc | undefined> {
  const [row, trainer] = await Promise.all([container.campaigns.get(userId), container.trainers.find(userId)]);
  if (!row || !trainer) return undefined;
  const [party, all] = await Promise.all([container.game.party(userId), container.pokemon.page(userId, 0, 1000)]);
  const away = daycareIds(row.state);
  const owner = { name: ownerName, gender: trainer.gender === "female" ? ("female" as const) : ("male" as const), otId: container.game.otId(trainer) };
  const boxed = all.items.filter((owned) => owned.partySlot === null && !away.includes(owned.id)).slice(0, PC_BOX_COUNT * PC_BOX_SIZE);
  const entry = (owned: OwnedPokemon) => sitePcEntry(container, owned, owner);
  return {
    caixas: Array.from({ length: PC_BOX_COUNT }, (_, box) => ({
      nome: pcBoxName(row.state, box),
      papel: pcBoxWallpaper(row.state, box),
      pokemon: Array.from({ length: PC_BOX_SIZE }, (_, slot) => {
        const owned = boxed[box * PC_BOX_SIZE + slot];
        return owned ? entry(owned) : null;
      }),
    })),
    equipe: party.slice(0, 6).map(entry),
  };
}
