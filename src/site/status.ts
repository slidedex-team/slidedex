import { createHash } from "node:crypto";
import { mapLabel, cellAt, cellBehavior, type World } from "../modules/campaign/world.js";
import { avatarAt, DARK_SIGHT, isDark } from "../modules/campaign/script.js";
import { DARK_RADIUS } from "../modules/campaign/render.js";
import type { CampaignState } from "../modules/campaign/state.js";
import type { SiteActivity } from "../modules/site/SiteSync.js";
import type { PlayerRecord } from "./players.js";

/** O que cada atividade vira no site: o texto do estado e o balão em cima do boneco. */
const ACTIVITY_TEXT: Record<SiteActivity, string> = {
  selvagem: "em batalha contra um Pokémon selvagem",
  treinador: "em batalha contra um treinador",
  jogador: "em batalha contra outro jogador",
  troca: "numa troca",
  loja: "fazendo compras",
  pc: "mexendo no PC",
  minijogo: "num minijogo",
  lendo: "lendo",
};

export type Balloon = SiteActivity | "viagem" | "parada" | "centro" | "mato";

/** Sem salvar nada há mais que isso, o jogador aparece como fora do jogo (visto há…). */
export const ONLINE_MS = 15 * 60_000;

/** Está jogando agora: salvou há pouco, ou a viagem dele ainda está andando. */
export function isOnline(record: PlayerRecord, now = Date.now()): boolean {
  const journey = record.state.journey;
  return now - record.updatedAt < ONLINE_MS || Boolean(journey && journey.until !== undefined && journey.until > now);
}

/**
 * Como o boneco aparece agora, como na tela do bot (surfando, ou de Bicycle onde o mapa deixa), o que ele está fazendo
 * (estado) e o balão em cima dele: a atividade, a viagem, o Centro Pokémon ou o mato alto.
 */
export function playerStatus(world: World, record: PlayerRecord): { forma?: "bike" | "acro" | "surf" | "dive"; estado?: string; balao?: Balloon } {
  const state = record.state;
  const map = world.maps[state.map];
  const avatar = avatarAt(map, state as CampaignState);
  const forma = avatar === "acro-bike" ? "acro" : avatar === "surf" || avatar === "bike" || avatar === "dive" ? avatar : undefined;
  const journey = state.journey;
  const center = /_POKEMON_CENTER_/.test(state.map);
  const cell = map ? cellAt(map, state.player.x, state.player.y) : undefined;
  const grass = !forma && cell !== undefined && world.behaviors.MB_TALL_GRASS !== undefined && cellBehavior(cell) === world.behaviors.MB_TALL_GRASS;
  const [estado, balao]: [string | undefined, Balloon | undefined] = record.activity
    ? [ACTIVITY_TEXT[record.activity], record.activity]
    : journey
      ? journey.until !== undefined
        ? ["viajando para " + journey.label, "viagem"]
        : ["viagem parada a caminho de " + journey.label, "parada"]
      : center
        ? ["no Centro Pokémon", "centro"]
        : forma === "surf"
          ? ["surfando", undefined]
          : forma === "dive"
            ? ["debaixo d'água", undefined]
          : forma
            ? [forma === "acro" ? "de Acro Bike" : state.region ? "de Mach Bike" : "de Bicycle", undefined]
            : grass
              ? ["no mato", "mato"]
              : [undefined, undefined];
  return { ...(forma ? { forma } : {}), ...(estado ? { estado } : {}), ...(balao ? { balao } : {}) };
}

/**
 * Caverna escura sem Flash (isDark, o mesmo do bot): a tela do bot fica preta fora de um círculo de DARK_RADIUS pixels
 * em volta do meio do bloco do jogador, e só dá para ver o que está a até DARK_SIGHT blocos dele.
 */
export function darknessOf(world: World, record: PlayerRecord): { raio: number; alcance: number } | undefined {
  const map = world.maps[record.state.map];
  return map && isDark(map, record.state as CampaignState) ? { raio: DARK_RADIUS, alcance: DARK_SIGHT } : undefined;
}

/** O nome do lugar onde o jogador está (a cidade, rota ou prédio). */
export const placeOf = (record: PlayerRecord) => mapLabel(record.state.map);

/**
 * Contadores de passos do save que mudam a cada passo e não mudam nada do que o mapa mostra (o sorteio dos itens
 * escondidos, o Repel, o Resort Gorgeous e a pedra da Birth Island).
 */
const STEP_COUNTERS = ["VAR_RENEWABLE_ITEM_STEP_COUNTER", "VAR_REPEL_STEP_COUNT", "VAR_RESORT_GOREGEOUS_STEP_COUNTER", "VAR_DEOXYS_INTERACTION_STEP_COUNTER"];
const MASSAGE = "VAR_MASSAGE_COOLDOWN_STEP_COUNTER";
/** Os do Emerald: as ligações do Match Call, a Secret Base, a cinza da Route 113, o gelo de Sootopolis e o S.S. Tidal. */
const HOENN_COUNTERS = /_STEP_COUNTER$|^VAR_(ICE|CRUISE)_STEP_COUNT$|^VAR_ASH_GATHER_COUNT$/;

/** As vars da história: sem os contadores de passos (da massagem da Daisy só importa se já dá para fazer outra). */
function storyVars({ vars, region }: Pick<PlayerRecord["state"], "vars" | "region">): PlayerRecord["state"]["vars"] {
  const story = { ...vars };
  if (region) for (const name of Object.keys(story)) if (HOENN_COUNTERS.test(name)) delete story[name];
  for (const name of STEP_COUNTERS) delete story[name];
  if (story[MASSAGE] !== undefined) story[MASSAGE] = Number(story[MASSAGE]) >= 500 ? 500 : 0;
  return story;
}

/**
 * Muda quando muda o que a imagem do mapa de quem entrou mostra (a história). Onde o jogador está, a viagem e a batalha
 * ficam de fora: o boneco é desenhado por cima, ao vivo, e um passo não faz o site desenhar o mapa todo de novo.
 */
export function stateVersion(record: PlayerRecord): string {
  const { player: _player, journey: _journey, surfing: _surfing, ...story } = record.state;
  return createHash("sha1").update(MAP_RENDER + JSON.stringify({ ...story, vars: storyVars(story) })).digest("hex").slice(0, 12);
}

/** A versão do chão: só o que as imagens do mapa mostram (blocos trocados e a caverna acesa), igual para quem está no mesmo ponto. */
export function groundVersion(content: unknown): string {
  return createHash("sha1").update(MAP_RENDER + "chao:" + JSON.stringify(content)).digest("hex").slice(0, 12);
}

/**
 * Muda quando muda o jeito de desenhar o mapa de quem entrou (a versão e o endereço das imagens mudam junto: nada fica
 * com o desenho de antes nem com um erro guardado no navegador ou na CDN). 2: a cena do mapa e os scripts de entrada.
 * 3: as cavernas escuras pretas para quem o jogo não mostraria e o mapa sempre no jogo de quem vê.
 */
const MAP_RENDER = "mapa-3:";

/** A versão do mapa de quem entrou e ainda não tem jogo (o começo do jogo). */
export const START_VERSION = createHash("sha1").update(MAP_RENDER + "inicio").digest("hex").slice(0, 12);
