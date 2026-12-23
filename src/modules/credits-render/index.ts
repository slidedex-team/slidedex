import { encodeGif } from "../battle-anim/gif.js";
import { renderCreditsOffThread } from "../battle-anim/pool.js";
import { drawText, encodeText } from "../battle-render/font.js";
import { blit, createImage, encodePng, type Rgb, type RgbaImage } from "../battle-render/image.js";
import { loadDefaultBattleAssets } from "../battle-render/scene.js";
import { composeOverworld, image } from "../campaign/render.js";
import type { World } from "../campaign/world.js";
import type { EmeraldCredits } from "../hoenn-render/credits.js";
import { hoennImage } from "../hoenn-render/kit.js";
import { CREDITS_TEXTS } from "./staff.js";

/**
 * Os créditos (credits.c): sCreditsScript passa pelos mapas de Kanto (sOverworldMapScenes, a câmera no ponto de
 * CREDITSOVWLDLOADMAP) com as páginas de sCreditsTexts na janela de 30x12 tiles em 0,4: o título em x 2 com a cor 5
 * (vermelho claro) e os nomes em x 8 com a cor 1 (branco), os dois com a sombra 2 (cinza-escuro) da paleta padrão.
 * No fim, o "THE END" (CREDITSCLOSING_THEEND).
 */
const SCENES: Record<string, { map: string; x: number; y: number }> = {
  ROUTE23: { map: "MAP_ROUTE23", x: 11, y: 107 },
  VIRIDIAN_CITY: { map: "MAP_VIRIDIAN_CITY", x: 30, y: 34 },
  PEWTER_CITY: { map: "MAP_PEWTER_CITY", x: 20, y: 26 },
  CERULEAN_CITY: { map: "MAP_CERULEAN_CITY", x: 8, y: 6 },
  ROUTE25: { map: "MAP_ROUTE25", x: 25, y: 6 },
  VERMILION_CITY: { map: "MAP_VERMILION_CITY", x: 9, y: 7 },
  ROUTE10: { map: "MAP_ROUTE10", x: 11, y: 68 },
  CELADON_CITY: { map: "MAP_CELADON_CITY", x: 48, y: 16 },
  SAFFRON_CITY: { map: "MAP_SAFFRON_CITY", x: 39, y: 5 },
  ROUTE17: { map: "MAP_ROUTE17", x: 7, y: 43 },
  FUCHSIA_CITY: { map: "MAP_FUCHSIA_CITY", x: 28, y: 5 },
  CINNABAR_ISLAND: { map: "MAP_CINNABAR_ISLAND", x: 13, y: 17 },
  ROUTE21_NORTH: { map: "MAP_ROUTE21_NORTH", x: 8, y: 20 },
};

/** sCreditsScript sem os DUMMY nem as cenas dos iniciais: [mapa, páginas com a duração em quadros]. */
const SCRIPT: [string, [string, number][]][] = [
  ["ROUTE23", [["DIRECTOR", 300], ["ART_DIRECTOR_BATTLE_DIRECTOR", 300], ["PROGRAM_LEADER_PLANNING_LEADER_GRAPHIC_DESIGN_LEADER", 300]]],
  ["VIRIDIAN_CITY", [["PROGRAMMERS", 211], ["SYSTEM_PROGRAMMERS", 211], ["GRAPHIC_DESIGNERS", 211]]],
  ["PEWTER_CITY", [["GRAPHIC_DESIGNERS_2", 211], ["MUSIC_COMPOSITION", 210], ["SOUND_EFFECTS", 210]]],
  ["CERULEAN_CITY", [["GAME_DESIGNERS", 211], ["GAME_DESIGNERS_2", 210], ["GAME_SCENARIO", 210]]],
  ["ROUTE25", [["SCRIPT_DESIGNER_MAP_DESIGNER", 211], ["PARAMETRIC_DESIGNERS", 210], ["POKEDEX_TEXT", 210]]],
  ["VERMILION_CITY", [["POKEMON_DESIGNERS", 211], ["POKEMON_DESIGNERS_2", 210], ["POKEMON_DESIGNERS_3", 210]]],
  ["ROUTE10", [["SUPPORTING_PROGRAMMERS", 211], ["NCL_PRODUCT_TESTING", 210], ["SPECIAL_THANKS", 210]]],
  ["CELADON_CITY", [["SPECIAL_THANKS_2", 221], ["SPECIAL_THANKS_3", 221], ["BRAILLE_CODE_CHECK", 221], ["INFORMATION_SUPERVISORS", 221]]],
  ["SAFFRON_CITY", [["COORDINATORS", 211], ["TASK_MANAGERS", 210], ["PRODUCERS", 210]]],
  ["ROUTE17", [["EXECUTIVE_DIRECTOR", 331], ["EXECUTIVE_PRODUCER", 331], ["EXECUTIVE_PRODUCER_2", 331]]],
  ["FUCHSIA_CITY", [["ENGLISH_VERSION_COORDINATORS", 221], ["TRANSLATOR_TEXT_EDITOR", 221], ["PROGRAMMERS_2", 221], ["ENVIRONMENT_TOOL_PROGRAMMERS", 221]]],
  ["CINNABAR_ISLAND", [["GRAPHIC_DESIGNER", 210], ["NOA_PRODUCT_TESTING", 210], ["BRAILLE_CODE_CHECK_2", 211]]],
  ["ROUTE21_NORTH", [["BRAILLE_CODE_CHECK_3", 221], ["BRAILLE_CODE_CHECK_4", 221], ["SPECIAL_THANKS_4", 221], ["SPECIAL_THANKS_5", 221]]],
];

const WINDOW = { x: 0, y: 32, width: 240, height: 96 };
const WHITE: Rgb = [255, 255, 255];
const LIGHT_RED: Rgb = [255, 131, 131];
const DARK_GRAY: Rgb = [98, 98, 98];
/** Uma página por PRINT e o fim; a escala menor deixa o GIF de quase três minutos leve. */
export async function composeCreditsFrames(world: World, female: boolean): Promise<{ image: RgbaImage; duration: number }[]> {
  const assets = await loadDefaultBattleAssets();
  const fonts = await assets.fontSet("firered-leafgreen");
  const lineSpacing = 0;
  const frames: { image: RgbaImage; duration: number }[] = [];
  for (const [scene, pages] of SCRIPT) {
    const spot = SCENES[scene]!;
    if (!world.maps[spot.map]) continue;
    const camera = { originX: spot.x * 16 - 112, originY: spot.y * 16 - 64, viewW: 240, viewH: 160 };
    const field = await composeOverworld(world, { map: spot.map, player: { x: spot.x, y: spot.y, facing: "down" }, objects: [] }, camera, { female, hidePlayer: true });
    frames.push({ image: field, duration: 40 });
    for (const [key, duration] of pages) {
      const text = CREDITS_TEXTS[key];
      if (!text) continue;
      const page = createImage(240, 160);
      blit(page, field, 0, 0);
      drawText(page, encodeText(text.title, fonts.charmap), { fonts: fonts.faces, font: "normal", x: WINDOW.x + 2, y: WINDOW.y + 6, colors: { fg: LIGHT_RED, shadow: DARK_GRAY, bg: null }, clip: WINDOW, lineSpacing });
      drawText(page, encodeText(text.names, fonts.charmap), { fonts: fonts.faces, font: "normal", x: WINDOW.x + 8, y: WINDOW.y + 6, colors: { fg: WHITE, shadow: DARK_GRAY, bg: null }, clip: WINDOW, lineSpacing });
      frames.push({ image: page, duration });
    }
  }
  const end = createImage(240, 160);
  blit(end, await image("assets/credits/the-end.png"), 0, 0);
  frames.push({ image: end, duration: 240 });
  return frames;
}

let cached: { female: boolean; result: Promise<{ gif: Buffer; png: Buffer }> }[] = [];

/** Os créditos do Emerald, que mostram os Pokémon de cada jogador, e o "THE END" parado. */
export async function renderEmeraldCredits(credits: EmeraldCredits, scale = 2): Promise<{ gif: Buffer; png: Buffer }> {
  const [gif, png] = await Promise.all([renderCreditsOffThread(credits, scale), hoennImage("ending/the-end.png").then((end) => encodePng(end, scale))]);
  return { gif, png };
}

/** O GIF dos créditos (o mesmo para todo mundo do mesmo gênero; o mapa não muda) e o "THE END" parado. */
export function renderCredits(world: World, female: boolean, scale = 2): Promise<{ gif: Buffer; png: Buffer }> {
  const hit = cached.find((entry) => entry.female === female);
  if (hit) return hit.result;
  const result = (async () => {
    const frames = await composeCreditsFrames(world, female);
    const gif = await encodeGif(frames.map((frame) => frame.image), frames.map((frame) => frame.duration), scale, 1);
    return { gif, png: await encodePng(frames.at(-1)!.image, scale) };
  })();
  result.catch(() => {
    cached = cached.filter((entry) => entry.result !== result);
  });
  cached.push({ female, result });
  return result;
}
