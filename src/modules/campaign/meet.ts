import { PLAY_GAP_MS } from "../../db/repositories/TrainerRepository.js";
import type { MultichoiceWindow } from "../pc-render/menus.js";
import { isWarp, type Destination } from "./engine.js";
import { journeyTrail, planJourney } from "./journey.js";
import { biking, facingBetween, opposite, step } from "./script.js";
import type { Arrival, CampaignState, Facing, FieldAbilities, Position, SceneFrame } from "./state.js";
import { cellCollision, isSurfable, liveCell, type World } from "./world.js";

/**
 * Encontrar outro jogador no mapa: como falar com alguém na Union Room (UR_STATE_DO_SOMETHING_PROMPT), só que em
 * qualquer lugar. Quem aparece na tela vira "Falar com <nome>" no menu do mapa; o jogador anda até ficar do lado,
 * virado para ele, e abre o que dá para fazer juntos (batalhar, trocar ou ver o cartão).
 */

/** O destino do menu do mapa para falar com outro jogador ("p:<userId>"). */
export const MEET_KEY = "p:";
/** O personagem de outro jogador na cena (service.ts otherPlayers) e o "talk" da chegada até ele. */
export const PLAYER_OBJECT = "player:";

/**
 * Quanto tempo depois da última ação no bot (TrainerRepository.touch: qualquer comando ou clique, inclusive na tela do
 * .jogar) a pessoa ainda conta como no mapa: seis pausas do relógio de jogo (PLAY_GAP_MS), 30 minutos. Dá para ficar
 * lendo a tela ou conversando sem sumir; quem saiu há mais tempo some da tela e do menu, e não recebe convite.
 */
export const PRESENCE_MS = 6 * PLAY_GAP_MS;

/**
 * Onde não se encontra ninguém: o quarto e a sala de casa (de cada um), a Union Room (que tem o menu dela) e as salas
 * do cabo (BattleColosseum_2P/4P, TradeCenter, RecordCorner), onde já se está numa batalha ou troca.
 */
export const NO_MEET_MAPS = new Set([
  "MAP_PALLET_TOWN_PLAYERS_HOUSE_1F",
  "MAP_PALLET_TOWN_PLAYERS_HOUSE_2F",
  "MAP_UNION_ROOM",
  "MAP_BATTLE_COLOSSEUM_2P",
  "MAP_BATTLE_COLOSSEUM_4P",
  "MAP_TRADE_CENTER",
  "MAP_RECORD_CORNER",
]);

const FACINGS: Facing[] = ["down", "up", "left", "right"];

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
  const map = world.maps[state.map];
  return state.surfing ? "surf" : map && biking(map, state) ? "bike" : undefined;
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
  const ride = point.water ? "surf" : map && biking(map, { ...state, map: point.map, surfing: false }) ? "bike" : undefined;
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

/** CableClub_Text_NeedTwoMonsForUnionRoom, para quem fala com outro jogador no mapa. */
export const MEET_NEED_TWO_MONS = "Para batalhar ou trocar com outro treinador, você precisa ter pelo menos dois Pokémon.";

/** O destino "Falar com <nome>": ficar do lado dele, virado para ele (os 4 lados, como falar com uma pessoa do mapa). */
export function meetDestination(other: { userId: string; name: string; x: number; y: number }): Destination {
  const arrival: Arrival = { kind: "talk", object: PLAYER_OBJECT + other.userId };
  return {
    key: MEET_KEY + other.userId,
    label: "Falar com " + other.name,
    emoji: "👥",
    goals: FACINGS.map((facing) => ({ ...step(other, opposite(facing)), facing, arrival })),
    x: other.x,
    targets: [{ x: other.x, y: other.y }],
  };
}

/** A chegada até outro jogador: o id dele (o "talk" com o personagem dele, que não é um objeto do mapa). */
export function meetTarget(arrival: Arrival | undefined): string | undefined {
  return arrival?.kind === "talk" && arrival.object.startsWith(PLAYER_OBJECT) ? arrival.object.slice(PLAYER_OBJECT.length) : undefined;
}

/** UpdateUnionRoomMemberFacing: quem foi chamado se vira para quem chamou. */
export function faceToward(from: { x: number; y: number }, to: { x: number; y: number }): Facing {
  return facingBetween(from, to);
}

/**
 * sInviteToActivityMenuItems sem o EXIT (a saída é o botão Voltar): a BATTLE já aberta em SINGLE BATTLE e DOUBLE
 * BATTLE, a troca do Trade Center e o cartão (GREETINGS mostra o cartão de treinador dele).
 */
export const MEET_OPTIONS = ["Batalha Simples", "Batalha Dupla", "Trocar", "Cartão"] as const;

/** A janela da lista no canto de cima à direita, como o menu do jogo, com o cursor na primeira opção. */
export function meetWindow(cursor = 0): MultichoiceWindow {
  return { x: 28, y: 0, options: [...MEET_OPTIONS], cursor };
}

/** gTexts_UR_HiDoSomething: o que o outro jogador diz quando alguém fala com ele (sText_HiDoSomethingMale/Female). */
export function meetGreeting(female: boolean): string {
  return female ? "Olá!\nQuer fazer alguma coisa?" : "Opa! Tem alguma coisa que você\nqueria fazer?";
}
