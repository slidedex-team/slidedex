import { PLAY_GAP_MS } from "../../db/repositories/TrainerRepository.js";
import type { MultichoiceWindow } from "../pc-render/menus.js";
import { isWarp, type Destination } from "./engine.js";
import { journeyTrail, planJourney } from "./journey.js";
import { avatarAt, biking, facingBetween, opposite, step } from "./script.js";
import type { Arrival, CampaignState, Facing, FieldAbilities, Position, SceneFrame } from "./state.js";
import { cellCollision, isSurfable, liveCell, type World } from "./world.js";

/**
 * Os outros jogadores no mapa do .jogar: quem conta como presente, onde e como cada um aparece. Batalhar e trocar com eles
 * é pelo mapa do site (commands/battle/siteMeet.ts), com as regras da Union Room.
 */

/** O personagem de outro jogador na cena (service.ts otherPlayers). */
export const PLAYER_OBJECT = "player:";

/**
 * Quanto tempo depois da última ação no bot (TrainerRepository.touch: qualquer comando ou clique, inclusive na tela do
 * .jogar) a pessoa ainda conta como no mapa: seis pausas do relógio de jogo (PLAY_GAP_MS), 30 minutos. Dá para ficar
 * lendo a tela ou conversando sem sumir; quem saiu há mais tempo some da tela e não recebe convite.
 */
export const PRESENCE_MS = 6 * PLAY_GAP_MS;

/** Jogou há pouco: a última ação no bot foi dentro de PRESENCE_MS. */
export function isPresent(lastActiveAt: number | null | undefined, now = Date.now()): boolean {
  return lastActiveAt != null && now - lastActiveAt <= PRESENCE_MS;
}

/** Onde o personagem do outro jogador está na tela: andando, ainda no ponto de onde saiu (como o mapa desenha). */
export function playerSpot(state: Pick<CampaignState, "map" | "player" | "travel">, now = Date.now()): { map: string; player: Position } {
  const travel = state.travel;
  return travel && now < travel.until ? travel.scene : state;
}

/**
 * Como o outro jogador aparece (snapshot do script.ts, o mesmo do próprio jogador): na prancha surfando, de Bicycle onde
 * ela vale (biking) ou a pé. Andando, o que a tela dele mostra no ponto de onde saiu.
 */
export function avatarOf(world: World, state: CampaignState, now = Date.now()): SceneFrame["avatar"] {
  const travel = state.travel;
  if (travel && now < travel.until) return travel.scene.avatar;
  return avatarAt(world.maps[state.map], state);
}

/** Um outro jogador na tela: onde está, para que lado olha e como aparece. */
export interface PlayerSpot {
  map: string;
  player: Position;
  avatar?: SceneFrame["avatar"];
}

type TrailPoint = { map: string; x: number; y: number; t: number; water?: boolean };
const trails = new Map<string, { key: string; trail: TrailPoint[] }>();

/**
 * Onde está quem viaja (journey.ts): a viagem anda sozinha e o save só muda nas paradas, então o ponto do caminho
 * (journeyTrail) no tempo andado desde o último passo salvo (journey.clock), surfando nos trechos de água e de Bicycle
 * onde ela vale. Sem caminho (mudou algo), fica onde parou.
 */
export function travelerSpot(world: World, userId: string, state: CampaignState, abilities: FieldAbilities | undefined, now = Date.now()): PlayerSpot {
  const journey = state.journey;
  const avatar = avatarOf(world, state, now);
  const still: PlayerSpot = { ...playerSpot(state, now), ...(avatar ? { avatar } : {}) };
  if (!journey || journey.until === undefined) return still;
  const key = [journey.key, journey.clock, journey.steps, state.map, state.player.x, state.player.y].join(":");
  let cached = trails.get(userId);
  if (cached?.key !== key) {
    let plan: ReturnType<typeof planJourney> = null;
    try {
      plan = planJourney({ world, state, ...(abilities ? { abilities } : {}) }, journey);
    } catch {
      plan = null;
    }
    const nodes = plan ? plan.legs.flatMap((leg) => leg.path) : [];
    const trail = plan ? journeyTrail({ world, state }, plan).map((point, index) => (nodes[index]?.water ? { ...point, water: true } : point)) : [];
    cached = { key, trail };
    trails.set(userId, cached);
  }
  const walked = Math.max(0, now - journey.clock);
  let at = -1;
  for (let index = 0; index < cached.trail.length && cached.trail[index]!.t <= walked; index++) at = index;
  const point = cached.trail[at];
  if (!point) return still;
  const before = cached.trail[at - 1];
  const facing = before && before.map === point.map && (before.x !== point.x || before.y !== point.y) ? facingBetween(before, point) : state.player.facing;
  const map = world.maps[point.map];
  const ride = map?.type === "MAP_TYPE_UNDERWATER" ? "dive" : point.water ? "surf" : map && biking(map, { ...state, map: point.map, surfing: false }) ? "bike" : undefined;
  return { map: point.map, player: { x: point.x, y: point.y, facing }, ...(ride ? { avatar: ride } : {}) };
}

const NUDGES: { x: number; y: number }[] = [
  { x: 0, y: 1 },
  { x: -1, y: 0 },
  { x: 1, y: 0 },
  { x: 0, y: -1 },
  { x: -1, y: 1 },
  { x: 1, y: 1 },
  { x: -1, y: -1 },
  { x: 1, y: -1 },
];

/**
 * Dois jogadores no mesmo bloco (os dois chegaram pela mesma porta, ou estão no balcão da enfermeira): no jogo um
 * objeto não entra no bloco de outro, então quem está no bloco ocupado aparece no bloco livre mais perto (sem parede,
 * porta nem gente; na água só surfando). Sem lugar livre do lado, undefined (não aparece).
 */
export function freeSpot(world: World, map: string, spot: { x: number; y: number }, taken: { x: number; y: number }[], water = false, tiles?: CampaignState["session"]["tiles"]): { x: number; y: number } | undefined {
  const blocked = (x: number, y: number) => taken.some((other) => other.x === x && other.y === y);
  if (!blocked(spot.x, spot.y)) return spot;
  const here = world.maps[map];
  if (!here) return undefined;
  for (const nudge of NUDGES) {
    const x = spot.x + nudge.x;
    const y = spot.y + nudge.y;
    const cell = liveCell(here, tiles, x, y);
    if (cell === undefined || blocked(x, y) || cellCollision(cell) || isWarp(here, x, y) || isSurfable(world, cell) !== water) continue;
    return { x, y };
  }
  return undefined;
}

/**
 * CableClub_EventScript_CheckPartyUnionRoomRequirements e o FLAG_SYS_POKEDEX_GET do Centro Pokémon: antes da Pokédex o
 * 2º andar está "em ajustes", e para entrar na Union Room são pelo menos 2 Pokémon (sem contar ovos).
 */
export function meetProblem(state: Pick<CampaignState, "flags">, nonEggMons: number): "no-dex" | "party" | undefined {
  if (!state.flags.includes("FLAG_SYS_POKEDEX_GET")) return "no-dex";
  if (nonEggMons < 2) return "party";
  return undefined;
}

/** CableClub_Text_NeedTwoMonsForUnionRoom, para quem chama outro jogador pelo mapa do site. */
export const MEET_NEED_TWO_MONS = "Para batalhar ou trocar com outro treinador, você precisa ter pelo menos dois Pokémon.";
