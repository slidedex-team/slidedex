import type { Container } from "../../core/container.js";
import type { PokemonInstance } from "../../domain/pokemon/types.js";
import { regionOf } from "../../db/saves.js";
import { HOENN_BADGES } from "../../domain/badges.js";
import { badgeEmojiName } from "../campaign/overworldEmojis.js";
import { monMention } from "../pokemon/monEmoji.js";
import { metPlaceLabel } from "../pokemon/metLocation.js";

/** O que os jogadores fazem e vale contar no canal de atividade (o logdex). */
export type Activity =
  | { kind: "registered"; userId: string; female: boolean }
  | { kind: "caught"; userId: string; pokemon: PokemonInstance }
  | { kind: "received"; userId: string; pokemon: PokemonInstance }
  | { kind: "hatched"; userId: string; pokemon: PokemonInstance }
  | { kind: "evolved"; userId: string; from: PokemonInstance; to: PokemonInstance }
  | { kind: "badge"; userId: string; badge: number }
  | { kind: "hall-of-fame"; userId: string; species: number[]; count: number }
  | { kind: "traded"; a: { userId: string; pokemon: PokemonInstance }; b: { userId: string; pokemon: PokemonInstance } }
  | { kind: "minigame"; game: string; userIds: string[]; summary: string[] }
  /** Batalha contra treinador do jogo: as vitórias contra o rival, a Elite dos Quatro, o Campeão e a Equipe Rocket, e toda derrota. */
  | { kind: "trainer-battle"; userId: string; trainer: string; victory: boolean; tower?: boolean; /** o treinador do jogo (TRAINER_*), para a página dele no site */ trainerId?: string; /** app emoji do sprite do treinador (npc_*) */ emoji?: string }
  /** Apagou numa batalha contra Pokémon selvagem. */
  | { kind: "blackout"; userId: string; foe: PokemonInstance }
  /** Shiny ou lendário selvagem: quando aparece e como acabou se não foi capturado. */
  | { kind: "rare-wild"; userId: string; pokemon: PokemonInstance; end?: "fainted" | "fled" | "foe-fled" }
  /** Batalha entre jogadores (simples, dupla ou multi); format é o título ("Batalha Simples"). */
  | { kind: "link-battle"; format: string; winners: string[]; losers: string[]; draw: boolean }
  /** Item-chave ou HM recebido pela primeira vez (Bicycle, Silph Scope, HM01…). */
  | { kind: "key-item"; userId: string; item: string }
  /** Conquista desbloqueada (vira título no cartão). */
  | { kind: "achievement"; userId: string; title: string; emoji: string };

/** Vitórias que valem aviso no canal (os líderes já aparecem pela insígnia). */
export const NOTABLE_TRAINER = /^TRAINER_(RIVAL_|CHAMPION_|ELITE_FOUR_|BOSS_|TEAM_ROCKET_ADMIN|COLLECTOR_BELIAL)|^EREADER$/;

/** Shiny ou lendário: o encontro vale aviso. */
export function isRareWild(pokemon: Pick<PokemonInstance, "species" | "shiny">): boolean {
  return Boolean(pokemon.shiny) || LEGENDARIES.has(pokemon.species);
}

/** Lendários e míticos da Gen 3 (os pássaros, Mewtwo, Mew, os cães, Lugia, Ho-Oh, Celebi e os de Hoenn). */
const LEGENDARIES = new Set([144, 145, 146, 150, 151, 243, 244, 245, 249, 250, 251, 377, 378, 379, 380, 381, 382, 383, 384, 385, 386]);

const BADGES = [
  ["Boulder Badge", "Brock", "npc_brock"],
  ["Cascade Badge", "Misty", "npc_misty"],
  ["Thunder Badge", "Lt. Surge", "npc_lt_surge"],
  ["Rainbow Badge", "Erika", "npc_erika"],
  ["Soul Badge", "Koga", "npc_koga"],
  ["Marsh Badge", "Sabrina", "npc_sabrina"],
  ["Volcano Badge", "Blaine", "npc_blaine"],
  ["Earth Badge", "Giovanni", "npc_giovanni"],
] as const;

type Deps = Pick<Container, "gameData" | "emojis">;

/** O emoji do sprite (npc_*, place_*) antes do texto, quando o app tem. */
function withUi(deps: Deps, emoji: string | undefined, label: string): string {
  return ((emoji ? (deps.emojis.ui?.(emoji, "") ?? "") : "") + " " + label).trim();
}

const POKEMON_CENTER = (deps: Deps) => withUi(deps, "place_pokecenter", "Centro Pokémon");

function wild(deps: Deps, pokemon: PokemonInstance): string {
  const legendary = LEGENDARIES.has(pokemon.species);
  return (legendary ? "o lendário " : "um ") + mon(deps, { ...pokemon, shiny: false }) + (pokemon.shiny ? " **shiny**" : "");
}

function speciesName(deps: Deps, species: number): string {
  return deps.gameData.species(species)?.displayName ?? "#" + species;
}

/** O Pokémon com emoji e nome em negrito (o apelido entre parênteses), nível e o brilho do shiny. */
function mon(deps: Deps, pokemon: PokemonInstance, level = true): string {
  const name = speciesName(deps, pokemon.species);
  const nick = pokemon.nickname && pokemon.nickname !== name ? " (" + pokemon.nickname + ")" : "";
  return (pokemon.shiny ? "✨ " : "") + monMention(deps as Container, pokemon.species, name) + nick + (level ? " Nv. " + pokemon.level : "");
}

function where(pokemon: PokemonInstance): string {
  return pokemon.metLocation ? " em " + metPlaceLabel(pokemon.metLocation) : "";
}

/** A linha do canal para um acontecimento; name devolve o nome do jogador no Discord. */
export async function describeActivity(deps: Deps, event: Activity, name: (userId: string) => Promise<string>): Promise<string> {
  const who = async (userId: string) => "**" + (await name(userId)) + "**";
  switch (event.kind) {
    case "registered":
      if (regionOf(event.userId) === "hoenn") return "🆕 " + (await who(event.userId)) + " começou a jornada em Littleroot Town como " + (event.female ? "menina" : "menino") + ".";
      return "🆕 " + (await who(event.userId)) + " começou a jornada em Pallet Town como " + withUi(deps, event.female ? "npc_green_normal" : "npc_red_normal", event.female ? "menina" : "menino") + ".";
    case "caught": {
      const legendary = LEGENDARIES.has(event.pokemon.species);
      // a bola em que ele foi capturado (a Great Ball, a Ultra Ball…), como no resumo do jogo
      const icon = deps.emojis.item(event.pokemon.ball || "poke-ball", event.pokemon.shiny ? "✨" : legendary ? "🌟" : "🔴");
      return icon + " " + (await who(event.userId)) + " capturou " + (legendary ? "o lendário " : "") + mon(deps, event.pokemon) + where(event.pokemon) + (event.pokemon.shiny ? ". **É shiny!**" : ".");
    }
    case "received":
      if (event.pokemon.isEgg) return "🥚 " + (await who(event.userId)) + " recebeu um Ovo" + where(event.pokemon) + ".";
      return "🎁 " + (await who(event.userId)) + " recebeu " + mon(deps, event.pokemon) + where(event.pokemon) + ".";
    case "hatched":
      return "🐣 " + (await who(event.userId)) + " chocou um Ovo e nasceu " + mon(deps, event.pokemon, false) + (event.pokemon.shiny ? ". **É shiny!**" : ".");
    case "evolved":
      return "🎉 O " + mon(deps, event.from, false) + " de " + (await who(event.userId)) + " evoluiu para " + monMention(deps as Container, event.to.species, speciesName(deps, event.to.species)) + "!";
    case "badge": {
      if (regionOf(event.userId) === "hoenn" && HOENN_BADGES[event.badge - 1]) {
        const [badge, leader] = HOENN_BADGES[event.badge - 1]!;
        return "🏅 " + (await who(event.userId)) + " venceu " + leader + " e ganhou a **" + badge + "** (" + event.badge + "ª insígnia).";
      }
      const [badge, leader, emoji] = BADGES[event.badge - 1] ?? ["insígnia " + event.badge, "o líder", undefined];
      return "🏅 " + (await who(event.userId)) + " venceu " + withUi(deps, emoji, leader) + " e ganhou a " + withUi(deps, badgeEmojiName(event.badge), "**" + badge + "**") + " (" + event.badge + "ª insígnia).";
    }
    case "hall-of-fame": {
      const team = event.species.map((species) => monMention(deps as Container, species, speciesName(deps, species))).join(", ");
      return "🏆 " + (await who(event.userId)) + " venceu a Liga e entrou no **Hall da Fama**" + (event.count > 1 ? " pela " + event.count + "ª vez" : "") + "! Equipe: " + team + ".";
    }
    case "traded":
      return "🔁 " + (await who(event.a.userId)) + " trocou " + mon(deps, event.a.pokemon) + " com " + (await who(event.b.userId)) + " por " + mon(deps, event.b.pokemon) + ".";
    case "minigame": {
      const players = (await Promise.all(event.userIds.map(who))).join(", ");
      const summary = event.summary.map((line) => line.replace(/^-# /, "")).join(" · ");
      return "🎮 **" + event.game + "** com " + players + ": " + summary;
    }
    case "trainer-battle": {
      const place = event.tower ? " na Trainer Tower" : "";
      const trainer = withUi(deps, event.emoji, "**" + event.trainer + "**");
      return event.victory ? "⚔️ " + (await who(event.userId)) + " venceu " + trainer + place + "!" : "💀 " + (await who(event.userId)) + " perdeu para " + trainer + place + ".";
    }
    case "blackout":
      return "💀 " + (await who(event.userId)) + " ficou sem Pokémon de pé contra " + mon(deps, event.foe) + " selvagem" + where(event.foe) + " e correu para o " + POKEMON_CENTER(deps) + ".";
    case "rare-wild": {
      const icon = event.pokemon.shiny ? "✨" : "🌟";
      const player = await who(event.userId);
      if (!event.end) return icon + " " + player + " encontrou " + wild(deps, event.pokemon) + where(event.pokemon) + "!";
      if (event.end === "fainted") return icon + " " + player + " derrotou " + wild(deps, event.pokemon) + " sem capturar.";
      const legendary = LEGENDARIES.has(event.pokemon.species);
      const named = wild(deps, event.pokemon).replace(/^(um|o lendário) /, "");
      if (event.end === "fled") return icon + " " + player + " fugiu " + (legendary ? "do lendário " : "de um ") + named + ".";
      return icon + " " + (legendary ? "O lendário " : "Um ") + named + " fugiu de " + player + ".";
    }
    case "link-battle": {
      const winners = (await Promise.all(event.winners.map(who))).join(" e ");
      const losers = (await Promise.all(event.losers.map(who))).join(" e ");
      if (event.draw) return "🤝 " + winners + " e " + losers + " empataram na " + event.format + ".";
      return "🏆 " + winners + (event.winners.length > 1 ? " venceram " : " venceu ") + losers + " na " + event.format + ".";
    }
    case "key-item": {
      const item = deps.gameData.item(event.item);
      return "🔑 " + (await who(event.userId)) + " recebeu " + (deps.emojis.item(event.item, "") + " **" + (item?.displayName ?? event.item) + "**").trim() + ".";
    }
    case "achievement":
      return "🏅 " + (await who(event.userId)) + " desbloqueou a conquista " + event.emoji + " **" + event.title + "**.";
  }
}
