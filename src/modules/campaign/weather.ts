import { blit, type RgbaImage } from "../battle-render/image.js";
import type { CampaignState } from "./state.js";
import type { World, WorldMap } from "./world.js";

/** src/field_weather.c e src/field_weather_effect.c do Emerald: o clima parado numa foto (Kanto só tem a sombra e a névoa, em render.ts). */

/** WEATHER_CYCLE_LENGTH: o clima da Rota 119 e da 123 muda a cada dia (UpdateWeatherPerDay soma os dias que passaram). */
const CYCLES: Record<string, string[]> = {
  "route119-cycle": ["sunny", "rain", "rain-thunderstorm", "rain"],
  "route123-cycle": ["sunny", "sunny", "rain", "sunny"],
};

/** TranslateWeatherNum: o clima de verdade do nome guardado no mapa ou no bloco; `stage` é o weatherCycleStage do save. */
export function weatherNow(weather: string | undefined, stage = 0): string | undefined {
  const cycle = weather === undefined ? undefined : CYCLES[weather];
  if (cycle) return cycle[((stage % cycle.length) + cycle.length) % cycle.length];
  // WEATHER_ABNORMAL (Kyogre e Groudon): começa na chuva forte e alterna com a seca a cada 10 segundos
  return weather === "abnormal" ? "downpour" : weather;
}

/** O nome do clima do script (WEATHER_*) como o overworld.json guarda. */
const weatherName = (constant: string) => (constant === "WEATHER_FOG_HORIZONTAL" ? "fog" : constant.replace(/^WEATHER_/, "").toLowerCase().replace(/_/g, "-"));

/** gSaveBlock1Ptr->weather: o do script ou do bloco de clima em que pisou, senão o do mapa. Só Hoenn troca de clima. */
export function savedWeather(world: Pick<World, "maps" | "region">, state: Pick<CampaignState, "map" | "session">, days: number): string | undefined {
  if (world.region !== "hoenn") return undefined;
  const saved = state.session.weather;
  return weatherNow(saved === undefined ? world.maps[state.map]?.weather : weatherName(saved), days);
}

/** DoCoordEventWeather: pisar num bloco de clima troca o clima até sair do mapa. */
export function stepWeather(map: WorldMap, state: Pick<CampaignState, "player" | "session">): void {
  const { x, y, elevation } = state.player;
  const coord = map.weatherCoords?.find((entry) => entry.x === x && entry.y === y && (entry.elevation === 0 || entry.elevation === elevation));
  if (coord) state.session.weather = coord.weather;
}

/** targetColorMapIndex 3: a chuva e a sombra escurecem as paletas do mapa. */
export function darkensMap(weather: string | undefined): boolean {
  return weather === "shade" || weather === "rain" || weather === "rain-thunderstorm" || weather === "downpour" || weather === "snow";
}

/** targetRainSpriteCount e isDownpour de cada chuva. */
const RAIN: Record<string, { drops: number; heavy: boolean }> = {
  rain: { drops: 10, heavy: false },
  "rain-thunderstorm": { drops: 16, heavy: false },
  downpour: { drops: 24, heavy: true },
};
/** sRainSpriteMovement (Q28.4) e sRainSpriteFallingDurations: normal e forte. */
const RAIN_MOVE = [{ x: -0x68, y: 0xd0, falling: 18, wait: 7 }, { x: -0xa0, y: 0x140, falling: 12, wait: 10 }] as const;
/** sRainSpriteSplashAnimCmd e sRainSpriteHeavySplashAnimCmd: o quadro e quanto ele dura. */
const SPLASH = [[[1, 3], [4, 2], [5, 2]], [[1, 3], [2, 3], [3, 4]]] as const;
/** O momento da chuva que a foto mostra, em quadros do GBA. */
const RAIN_MOMENT = 240;

/** ISO_RANDOMIZE2 */
const nextRandom = (seed: number) => (Math.imul(seed, 1103515245) + 12345) >>> 0;

/** As gotas (centro e quadro do desenho) depois de RAIN_MOMENT quadros: caem na diagonal e estouram no chão. */
function raindrops(heavy: boolean, drops: number): { x: number; y: number; frame: number }[] {
  const move = RAIN_MOVE[heavy ? 1 : 0];
  const splash = SPLASH[heavy ? 1 : 0];
  const splashing = splash.reduce((sum, [, time]) => sum + time, 0);
  const found: { x: number; y: number; frame: number }[] = [];
  for (let index = 0; index < drops; index++) {
    let random = (index * 145) % 600;
    let time = RAIN_MOMENT + ((index * 9) % (move.falling + move.wait));
    const fall = () => {
      random = ((nextRandom(random || 361) & 0x7fff0000) >>> 16) % 600;
      return { x: (random % 30) * 8, y: Math.floor(random / 30) * 8 };
    };
    let ground = fall();
    while (time >= move.falling + splashing) {
      time -= move.falling + splashing;
      ground = fall();
    }
    if (time < move.falling) {
      const left = move.falling - time;
      found.push({ x: ground.x - ((move.x * left) >> 4), y: ground.y - ((move.y * left) >> 4), frame: 0 });
      continue;
    }
    let step = time - move.falling;
    const at = splash.find(([, length]) => (step -= length) < 0)!;
    found.push({ ...ground, frame: at[0] });
  }
  return found;
}

/** Um desenho de 64x64 repetido pela tela e preso ao mapa, com as cores somadas em dezesseis avos (BLDALPHA). */
export function overlay(canvas: RgbaImage, tile: RgbaImage, originX: number, originY: number, eva: number, evb: number): void {
  for (let y = 0; y < canvas.height; y++) {
    const ty = (((y + originY) % 64) + 64) % 64;
    for (let x = 0; x < canvas.width; x++) {
      const tx = (((x + originX) % 64) + 64) % 64;
      const f = (ty * tile.width + tx) * 4;
      if (!tile.data[f + 3]) continue;
      const i = (y * canvas.width + x) * 4;
      for (let c = 0; c < 3; c++) canvas.data[i + c] = Math.min(31, ((tile.data[f + c]! >> 3) * eva + (canvas.data[i + c]! >> 3) * evb) >> 4) << 3;
    }
  }
}

/** sBubbleStartCoords com cada bolha num ponto da subida (3 pixels por quadro, 120 quadros). */
const BUBBLES = [[120, 160, 14], [40, 140, 31], [180, 130, 22], [60, 160, 45], [220, 180, 38], [10, 90, 9]] as const;
/** CreateSwirlSandstormSprites: os redemoinhos sobem girando, cada um saindo num tempo (sSwirlEntranceDelays). */
const SWIRLS = [[24, 40], [72, 128], [120, 84], [168, 150], [216, 62]] as const;

/** O que o clima desenha por cima do mapa e das pessoas (sprites de prioridade 1). */
export async function drawWeather(canvas: RgbaImage, world: World, weather: string | undefined, originX: number, originY: number, load: (file: string) => Promise<RgbaImage>): Promise<void> {
  const sheet = async (key: string) => {
    const info = world.graphics[key];
    return info ? { info, picture: await load(info.file) } : undefined;
  };
  const rain = weather === undefined ? undefined : RAIN[weather];
  if (rain) {
    const drops = await sheet("WEATHER_RAIN");
    if (drops) for (const drop of raindrops(rain.heavy, rain.drops)) blit(canvas, drops.picture, drop.x - 8, drop.y - 16, { sx: drop.frame * 16, sy: 0, width: 16, height: 32 });
  } else if (weather === "volcanic-ash") {
    const ash = await sheet("WEATHER_ASH");
    if (ash) overlay(canvas, ash.picture, originX, originY, 16, 0);
  } else if (weather === "sandstorm") {
    const sand = await sheet("WEATHER_SANDSTORM");
    if (sand) overlay(canvas, sand.picture, originX, originY, 16, 0);
    const swirl = await sheet("WEATHER_SANDSTORM_SWIRL");
    if (swirl) for (const [x, y] of SWIRLS) blit(canvas, swirl.picture, x - 16, y - 16);
  } else if (weather === "underwater-bubbles") {
    const bubble = await sheet("WEATHER_BUBBLE");
    if (bubble) for (const [x, y, time] of BUBBLES) blit(canvas, bubble.picture, x - 4 + (time % 5), y - 4 - time * 3 + (time * 3 > y ? canvas.height : 0), { sx: time >= 16 ? 8 : 0, sy: 0, width: 8, height: 8 });
  } else if (weather === "drought") {
    // ApplyColorMap com índice negativo: cada cor troca pela da tabela da seca, no mapa e nos bonecos
    const table = await sheet("WEATHER_DROUGHT");
    if (!table) return;
    for (let i = 0; i < canvas.data.length; i += 4) {
      const color = (canvas.data[i]! >> 4) | (canvas.data[i + 1]! & 0xf0) | ((canvas.data[i + 2]! & 0xf0) << 4);
      for (let c = 0; c < 3; c++) canvas.data[i + c] = table.picture.data[color * 4 + c]!;
    }
  }
}
