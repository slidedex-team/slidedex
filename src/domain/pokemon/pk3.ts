import type { SpeciesData } from "../gamedata.js";
import { genderFromPersonality, isShiny, unownFormFromPersonality } from "../personality.js";
import { natureFromPersonality, type StatBlock } from "../stats.js";
import { SPECIES_UNOWN, type PokemonInstance } from "./types.js";

/**
 * O .pk3: o struct BoxPokemon do jogo (include/pokemon.h, 80 bytes) sem a cifra e com os quatro blocos na ordem
 * Growth, Attacks, EVs e Misc, que é como o PKHeX e os editores de save da Gen 3 guardam um Pokémon num arquivo.
 */
export const PK3_SIZE = 80;

/** Os números que o jogo usa para o que o bot guarda por nome. */
export interface Pk3Numbers {
  /** SPECIES_* (a ordem interna da Gen 3, diferente da Pokédex a partir de Hoenn) */
  species: number;
  /** ITEM_* */
  heldItem: number;
  /** MOVE_* de cada golpe, na ordem */
  moves: readonly number[];
  /** ITEM_* da bola em que ele está */
  ball: number;
  /** MAPSEC_* ou METLOC_* */
  metLocation: number;
  /** VERSION_*: o jogo em que foi encontrado */
  game: number;
}

export interface Pk3Owner {
  name: string;
  gender: "male" | "female";
}

const LANGUAGE_JAPANESE = 1;
const LANGUAGE_ENGLISH = 2;
const EOS = 0xff;
const NAME_LENGTH = 10;
const OT_LENGTH = 7;
/** _("タマゴ"): o apelido de todo ovo (sJapaneseEggNickname, com a língua japonesa). */
const EGG_NAME = [0x60, 0x6f, 0x8b];

/** charmap.txt: as letras e os sinais que os nomes usam. O que não está aqui perde o acento ou sai do nome. */
const CHARS = new Map<string, number>();
const range = (from: number, chars: string) => [...chars].forEach((char, index) => CHARS.set(char, from + index));
range(0x01, "ÀÁÂÇÈÉÊËÌ");
range(0x0b, "ÎÏÒÓÔŒÙÚÛÑßàá");
range(0x19, "çèéêëì");
range(0x20, "îïòóôœùúûñºª");
range(0xa1, "0123456789!?.-·…“”‘’♂♀");
range(0xb8, ",×/ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz");
range(0xf0, ":ÄÖÜäöü");
CHARS.set(" ", 0x00).set("&", 0x2d).set("+", 0x2e).set("Í", 0x5a).set("(", 0x5c).set(")", 0x5d).set("â", 0x68).set("í", 0x6f).set("'", 0xb4);

/** Um nome nos bytes do jogo, com o fim (EOS) no resto do espaço. */
export function gameText(value: string, length: number): Buffer {
  const bytes: number[] = [];
  for (const char of value.normalize("NFC")) {
    const code = CHARS.get(char) ?? CHARS.get(char.normalize("NFD")[0]!);
    if (code !== undefined) bytes.push(code);
  }
  // só espaço (ou nada que o jogo escreva) não é nome
  const text = bytes.some((code) => code !== 0) ? bytes.slice(0, length) : [];
  return Buffer.from([...text, ...Array<number>(length - text.length).fill(EOS)]);
}

/**
 * No jogo, brilhante, natureza, gênero, habilidade e a letra do Unown saem da personalidade. Um Pokémon do bot que
 * brilha por fora dela (os de evento) ganha no arquivo a primeira personalidade que dá o mesmo resultado em tudo.
 */
export function exportPersonality(mon: PokemonInstance, species: SpeciesData): { personality: number; changed: boolean } {
  const fits = (value: number) =>
    isShiny(mon.otId >>> 0, value) === mon.shiny &&
    natureFromPersonality(value) === mon.nature &&
    (mon.isEgg || genderFromPersonality(species.genderRate, value) === mon.gender) &&
    (species.abilities.length < 2 || (value & 1) === mon.abilitySlot) &&
    (species.dex !== SPECIES_UNOWN || unownFormFromPersonality(value) === mon.form);
  const own = mon.personality >>> 0;
  if (fits(own)) return { personality: own, changed: false };
  const trainer = ((mon.otId & 0xffff) ^ (mon.otId >>> 16)) & 0xffff;
  for (let step = 0; step < 0x10000; step++) {
    const low = (own + step) & 0xffff;
    for (let bits = 0; bits < 8; bits++) {
      const high = mon.shiny ? trainer ^ low ^ bits : ((own >>> 16) + bits) & 0xffff;
      const value = ((high << 16) | low) >>> 0;
      if (fits(value)) return { personality: value, changed: true };
    }
  }
  return { personality: own, changed: false };
}

const sumWords = (buffer: Buffer, from: number, to: number) => {
  let sum = 0;
  for (let at = from; at < to; at += 2) sum = (sum + buffer.readUInt16LE(at)) & 0xffff;
  return sum;
};

const packIvs = (ivs: StatBlock) => ivs.hp | (ivs.attack << 5) | (ivs.defense << 10) | (ivs.speed << 15) | (ivs.spAttack << 20) | (ivs.spDefense << 25);

export function toPk3(mon: PokemonInstance, species: SpeciesData, numbers: Pk3Numbers, owner: Pk3Owner, personality = exportPersonality(mon, species).personality): Buffer {
  const out = Buffer.alloc(PK3_SIZE);
  const egg = Boolean(mon.isEgg);
  out.writeUInt32LE(personality, 0x00);
  out.writeUInt32LE(mon.otId >>> 0, 0x04);
  if (egg) Buffer.from([...EGG_NAME, ...Array<number>(NAME_LENGTH - EGG_NAME.length).fill(EOS)]).copy(out, 0x08);
  else {
    const nickname = gameText(mon.nickname ?? "", NAME_LENGTH);
    (nickname[0] === EOS ? gameText(species.displayName.toUpperCase(), NAME_LENGTH) : nickname).copy(out, 0x08);
  }
  out.writeUInt8(egg ? LANGUAGE_JAPANESE : LANGUAGE_ENGLISH, 0x12);
  // hasSpecies e isEgg
  out.writeUInt8(0b010 | (egg ? 0b100 : 0), 0x13);
  const name = gameText(owner.name, OT_LENGTH);
  (name[0] === EOS ? gameText("PLAYER", OT_LENGTH) : name).copy(out, 0x14);

  // PokemonSubstruct0
  out.writeUInt16LE(numbers.species, 0x20);
  out.writeUInt16LE(numbers.heldItem, 0x22);
  out.writeUInt32LE(mon.experience, 0x24);
  out.writeUInt8(mon.moves.reduce((bits, slot, index) => bits | ((slot.ppUps & 3) << (index * 2)), 0), 0x28);
  out.writeUInt8(mon.friendship, 0x29);
  // PokemonSubstruct1
  mon.moves.forEach((slot, index) => {
    out.writeUInt16LE(numbers.moves[index] ?? 0, 0x2c + index * 2);
    out.writeUInt8(slot.pp, 0x34 + index);
  });
  // PokemonSubstruct2
  const { hp, attack, defense, speed, spAttack, spDefense } = mon.evs;
  [hp, attack, defense, speed, spAttack, spDefense].forEach((value, index) => out.writeUInt8(value, 0x38 + index));
  // PokemonSubstruct3
  out.writeUInt8(numbers.metLocation, 0x45);
  out.writeUInt16LE((mon.metLevel & 0x7f) | ((numbers.game & 0xf) << 7) | ((numbers.ball & 0xf) << 11) | (owner.gender === "female" ? 0x8000 : 0), 0x46);
  out.writeUInt32LE((packIvs(mon.ivs) | (egg ? 1 << 30 : 0) | (mon.abilitySlot === 1 ? 1 << 31 : 0)) >>> 0, 0x48);
  // modernFatefulEncounter: sem ele, o Mew e o Deoxys não obedecem no jogo
  if (FATEFUL.has(species.dex)) out.writeUInt32LE((1 << 31) >>> 0, 0x4c);
  out.writeUInt16LE(sumWords(out, 0x20, PK3_SIZE), 0x1c);
  return out;
}

/** CreateEventMon: Mew, Lugia, Ho-Oh e Deoxys, os das ilhas de evento. */
const FATEFUL = new Set([151, 249, 250, 386]);
