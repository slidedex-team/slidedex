import type { Container } from "../../core/container.js";
import type { PokemonInstance } from "../../domain/pokemon/types.js";
import { monMention } from "../pokemon/monEmoji.js";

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
  | { kind: "minigame"; game: string; userIds: string[]; summary: string[] };

/** Lendários e míticos da Gen 3 (os pássaros, Mewtwo, Mew, os cães, Lugia, Ho-Oh, Celebi e os de Hoenn). */
const LEGENDARIES = new Set([144, 145, 146, 150, 151, 243, 244, 245, 249, 250, 251, 377, 378, 379, 380, 381, 382, 383, 384, 385, 386]);

const BADGES = [
  ["Boulder Badge", "Brock"],
  ["Cascade Badge", "Misty"],
  ["Thunder Badge", "Lt. Surge"],
  ["Rainbow Badge", "Erika"],
  ["Soul Badge", "Koga"],
  ["Marsh Badge", "Sabrina"],
  ["Volcano Badge", "Blaine"],
  ["Earth Badge", "Giovanni"],
] as const;

type Deps = Pick<Container, "gameData" | "emojis">;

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
  return pokemon.metLocation ? " em " + pokemon.metLocation : "";
}

/** A linha do canal para um acontecimento; name devolve o nome do jogador no Discord. */
export async function describeActivity(deps: Deps, event: Activity, name: (userId: string) => Promise<string>): Promise<string> {
  const who = async (userId: string) => "**" + (await name(userId)) + "**";
  switch (event.kind) {
    case "registered":
      return "🆕 " + (await who(event.userId)) + " começou a jornada em Pallet Town como " + (event.female ? "menina" : "menino") + ".";
    case "caught": {
      const legendary = LEGENDARIES.has(event.pokemon.species);
      const icon = event.pokemon.shiny ? "✨" : legendary ? "🌟" : "🔴";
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
      const [badge, leader] = BADGES[event.badge - 1] ?? ["insígnia " + event.badge, "o líder"];
      return "🏅 " + (await who(event.userId)) + " venceu " + leader + " e ganhou a **" + badge + "** (" + event.badge + "ª insígnia).";
    }
    case "hall-of-fame": {
      const team = event.species.map((species) => monMention(deps as Container, species, speciesName(deps, species))).join(", ");
      return "🏆 " + (await who(event.userId)) + " venceu a Liga e entrou no **Hall of Fame**" + (event.count > 1 ? " pela " + event.count + "ª vez" : "") + "! Equipe: " + team + ".";
    }
    case "traded":
      return "🔁 " + (await who(event.a.userId)) + " trocou " + mon(deps, event.a.pokemon) + " com " + (await who(event.b.userId)) + " por " + mon(deps, event.b.pokemon) + ".";
    case "minigame": {
      const players = (await Promise.all(event.userIds.map(who))).join(", ");
      const summary = event.summary.map((line) => line.replace(/^-# /, "")).join(" · ");
      return "🎮 **" + event.game + "** com " + players + ": " + summary;
    }
  }
}
