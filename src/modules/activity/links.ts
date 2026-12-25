import type { Container } from "../../core/container.js";
import { regionOf } from "../../db/saves.js";
import { dexLink, mapPath, type SiteLink } from "../ui/siteLink.js";
import type { Activity } from "./activity.js";

/** Onde o jogador estava quando aconteceu (o mapa e o bloco do jogo). */
export interface Spot {
  map: string;
  x: number;
  y: number;
}

/** O líder de cada insígnia de Kanto: o nome e o treinador do jogo (a página NPCs acha a ficha por ele). */
const LEADERS = [
  ["Brock", "TRAINER_LEADER_BROCK"],
  ["Misty", "TRAINER_LEADER_MISTY"],
  ["Lt. Surge", "TRAINER_LEADER_LT_SURGE"],
  ["Erika", "TRAINER_LEADER_ERIKA"],
  ["Koga", "TRAINER_LEADER_KOGA"],
  ["Sabrina", "TRAINER_LEADER_SABRINA"],
  ["Blaine", "TRAINER_LEADER_BLAINE"],
  ["Giovanni", "TRAINER_LEADER_GIOVANNI"],
] as const;

export const leaderPath = (badge: number) => (LEADERS[badge - 1] ? "/npcs/" + LEADERS[badge - 1]![1] : undefined);

/** Onde o jogador está agora. Em Hoenn não: o mapa do site é o da região de quem abre, e quase todo mundo está em Kanto. */
export async function spotOf(container: Pick<Container, "campaigns">, event: Activity): Promise<Spot | undefined> {
  if (!("userId" in event) || regionOf(event.userId) === "hoenn") return undefined;
  const state = (await container.campaigns.get(event.userId).catch(() => undefined))?.state;
  return state ? { map: state.map, x: state.player.x, y: state.player.y } : undefined;
}

/**
 * A página do site de cada acontecimento: o bloco do mapa onde foi (captura, encontro, derrota), o item, a ficha do
 * treinador, o Pokémon novo, o ranking ou o perfil de quem fez.
 */
export async function activityLink(deps: Pick<Container, "gameData">, event: Activity, spot: Spot | undefined, name: (userId: string) => Promise<string>): Promise<SiteLink | undefined> {
  const onMap = (): SiteLink | undefined => spot && { label: "Ver no mapa", path: mapPath(spot.map, spot) };
  const dex = (species: number): SiteLink | undefined => dexLink(deps, species)[0];
  const profile = async (userId: string): Promise<SiteLink> => ({ label: "Ver perfil", path: "/perfil/" + encodeURIComponent(await name(userId)) });
  switch (event.kind) {
    case "caught":
    case "hatched":
    case "rare-wild":
      return onMap() ?? dex(event.pokemon.species);
    case "received":
      return onMap() ?? (event.pokemon.isEgg ? undefined : dex(event.pokemon.species));
    case "blackout":
      return onMap() ?? dex(event.foe.species);
    case "evolved":
      return dex(event.to.species);
    case "badge": {
      const path = regionOf(event.userId) === "hoenn" ? undefined : leaderPath(event.badge);
      return path ? { label: "Ver " + LEADERS[event.badge - 1]![0], path } : profile(event.userId);
    }
    case "trainer-battle":
      return event.trainerId && !event.tower && regionOf(event.userId) !== "hoenn" ? { label: "Ver treinador", path: "/npcs/" + event.trainerId } : (onMap() ?? profile(event.userId));
    case "key-item": {
      const item = deps.gameData.item(event.item);
      return item && { label: "Ver item", path: "/itens/" + item.name };
    }
    case "traded":
      return dex(event.b.pokemon.species);
    case "minigame":
    case "link-battle":
      return { label: "Ver ranking", path: "/ranking" };
    case "registered":
    case "hall-of-fame":
    case "achievement":
      return profile(event.userId);
  }
}
