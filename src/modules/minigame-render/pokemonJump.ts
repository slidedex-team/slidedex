import { drawText, encodeText, measureText } from "../battle-render/font.js";
import { blit, createImage, cropImage, encodePng, flipHorizontal, type Rgb, type RgbaImage } from "../battle-render/image.js";
import { coord, createRenderContext, loadDefaultBattleAssets, loadDefaultSprites } from "../battle-render/scene.js";
import { image } from "../campaign/render.js";

/**
 * A tela do Pokémon Jump (pokemon_jump.c): a paisagem (BG_SCENERY), o cipó em 8 sprites (UpdateVineAnim: sVineXCoords e
 * sVineYCoords, atrás dos Pokémon na subida e na frente na descida, com a paleta de cada lado), o par de Venusaur na pose
 * do cipó (sVenusaurStates), os Pokémon pela foto de frente em sMonXCoords (y = 112 + y_offset; no pulo, JUMP_PEAK), as
 * estrelas de quem pulou junto (subindo até y 72), a faixa do bônus (ShowBonus, 40 linhas abaixo do topo), os nomes
 * (sPlayerNameWindowCoords, janelas 8x2) e os contadores do alto (InitDigitPrinters: pulos em 30,6 e pontos em 108,6).
 */

const DIR = "assets/pokemon-jump/";
/** VINE_HIGHEST .. VINE_UPSWING_HIGHER. */
export const VINE_HIGHEST = 0;
export const VINE_LOWEST = 5;
const VINE_X = [16, 40, 72, 104, 136, 168, 200, 224];
const VINE_Y = [
  [96, 96, 96, 114, 120, 120, 120, 114, 96, 96],
  [70, 80, 96, 114, 120, 128, 120, 114, 96, 80],
  [50, 72, 96, 114, 128, 136, 128, 114, 96, 72],
  [42, 72, 96, 114, 128, 136, 128, 114, 96, 72],
];
/** O tamanho de cada parte do cipó (vine1 16x32, vine2 32x32, vine3 e vine4 32x16). */
const VINE_SIZE = [
  [16, 32],
  [32, 32],
  [32, 16],
  [32, 16],
];
/** sVenusaurStates: UP nos dois mais altos da descida, NEUTRAL no meio, DOWN embaixo (a subida repete ao contrário). */
const VENUSAUR = ["up", "up", "neutral", "neutral", "down", "down", "down", "neutral", "neutral", "up"];
const MON_X: Record<number, number[]> = { 2: [88, 152], 3: [88, 120, 152], 4: [56, 88, 152, 184], 5: [56, 88, 120, 152, 184] };
const NAME_TILES: Record<number, [number, number][]> = {
  2: [[6, 8], [16, 8]],
  3: [[6, 8], [11, 6], [16, 8]],
  4: [[2, 6], [6, 8], [16, 8], [20, 6]],
  5: [[2, 6], [6, 8], [11, 6], [16, 8], [20, 6]],
};
const JUMP_PEAK = -30;
const DARK_GRAY: Rgb = [98, 98, 98];
const LIGHT_GRAY: Rgb = [213, 213, 205];

export interface JumpScreenPlayer {
  name: string;
  species: number;
  jumping?: boolean;
  /** Tropeçou no cipó (SpriteCB_MonHitFlash: o Pokémon pisca em branco). */
  hit?: boolean;
  /** Pulou junto com os outros: a estrela sobe em cima dele. */
  star?: boolean;
}

export interface JumpScreen {
  /** Estado do cipó (0 a 9). */
  vine: number;
  players: JumpScreenPlayer[];
  score: number;
  jumpsInRow: number;
  /** Quantos pularam juntos na última volta (2 a 5 mostram a faixa de +50, +100, +200 e +500). */
  bonus?: number;
  /** PrintPokeJumpPlayerNames: os nomes só aparecem antes e depois do jogo (no meio eles somem). */
  names?: boolean;
}

function whiten(source: RgbaImage): RgbaImage {
  const out = createImage(source.width, source.height);
  out.data.set(source.data);
  for (let i = 0; i < out.data.length; i += 4) if (out.data[i + 3]) out.data.set([255, 255, 255], i);
  return out;
}

async function vinePart(part: number, frame: number, side: "down" | "up"): Promise<RgbaImage> {
  const [width, height] = VINE_SIZE[part]!;
  return cropImage(await image(DIR + "vine" + (part + 1) + "-" + side + ".png"), 0, frame * height!, width!, height!);
}

async function drawVine(target: RgbaImage, state: number): Promise<void> {
  const upswing = state > VINE_LOWEST;
  const frame = upswing ? 10 - state : state;
  for (let part = 0; part < 4; part++) {
    const piece = await vinePart(part, frame, upswing ? "up" : "down");
    const y = VINE_Y[part]![frame]!;
    const [width, height] = VINE_SIZE[part]!;
    blit(target, piece, VINE_X[part]! - width! / 2, y - height! / 2);
    blit(target, flipHorizontal(piece), VINE_X[7 - part]! - width! / 2, y - height! / 2);
  }
}

/** DigitObjUtil com zeros à esquerda: um dígito de 8x8 a cada 8 pixels, centrados em (x, y). */
async function drawDigits(target: RgbaImage, value: number, count: number, x: number, y: number): Promise<void> {
  const digits = await image(DIR + "digits.png");
  const text = String(Math.max(0, Math.min(10 ** count - 1, Math.trunc(value)))).padStart(count, "0");
  for (let i = 0; i < count; i++) blit(target, cropImage(digits, 0, Number(text[i]) * 8, 8, 8), x + i * 8 - 4, y - 4);
}

export async function composePokemonJump(screen: JumpScreen): Promise<RgbaImage> {
  const assets = await loadDefaultBattleAssets();
  const sprites = await loadDefaultSprites();
  const ctx = await createRenderContext(assets, "firered-leafgreen");
  const fonts = ctx.fonts;
  const target = createImage(240, 160);
  const state = Math.max(0, Math.min(9, Math.trunc(screen.vine)));
  blit(target, await image(DIR + "scenery.png"), 0, 0);
  if (state > VINE_LOWEST) await drawVine(target, state);
  blit(target, await image(DIR + "venusaur-" + VENUSAUR[state] + ".png"), 0, 0);

  const count = Math.max(2, Math.min(5, screen.players.length));
  const xs = MON_X[count]!;
  for (const [index, player] of screen.players.slice(0, 5).entries()) {
    const pokemon = sprites.getPokemon(player.species);
    const form = pokemon ? sprites.findForm(pokemon) : undefined;
    const resolved = pokemon && form ? sprites.resolve({ pokemon, form }, { facing: "front", shiny: false, gender: "male", animated: false, versionGroup: "firered-leafgreen" }) : undefined;
    if (!resolved) continue;
    const pic = await assets.image(resolved.path);
    const y = 112 + coord(ctx.set.picCoords.front, player.species, form?.name) + (player.jumping ? JUMP_PEAK : 0);
    blit(target, player.hit ? whiten(pic) : pic, xs[index]! - 32, y - 32);
  }
  if (state <= VINE_LOWEST) await drawVine(target, state);

  const star = await image(DIR + "star.png");
  for (const [index, player] of screen.players.slice(0, 5).entries()) if (player.star) blit(target, cropImage(star, 0, 0, 16, 16), xs[index]! - 8, 72 - 8);
  if (screen.bonus && screen.bonus >= 2) blit(target, await image(DIR + "bonus-" + (Math.min(5, screen.bonus) - 2) + ".png"), 0, 40);

  // os nomes (FONT_SMALL centrado em 64 pixels, cinza-escuro)
  const tiles = NAME_TILES[count]!;
  for (const [index, player] of screen.names ? screen.players.slice(0, 5).entries() : []) {
    const [tx, ty] = tiles[index]!;
    let name = player.name;
    while (name.length > 1 && measureText(encodeText(name, fonts.charmap), fonts.faces, "small") > 64) name = name.slice(0, -1);
    const width = measureText(encodeText(name, fonts.charmap), fonts.faces, "small");
    drawText(target, encodeText(name, fonts.charmap), { fonts: fonts.faces, font: "small", x: tx * 8 + Math.floor((64 - width) / 2), y: ty * 8 + 2, colors: { fg: DARK_GRAY, shadow: LIGHT_GRAY, bg: null } });
  }
  // PrintScoreSuffixes: " points" em 19,0 e " time(s)" em 8,0, com os dígitos antes
  await drawDigits(target, screen.jumpsInRow, 4, 30, 6);
  await drawDigits(target, screen.score, 5, 108, 6);
  const suffix = (text: string, x: number) => drawText(target, encodeText(text, fonts.charmap), { fonts: fonts.faces, font: "small", x, y: 2, colors: { fg: DARK_GRAY, shadow: LIGHT_GRAY, bg: null } });
  suffix(" pulos", 64);
  suffix(" pontos", 152);
  return target;
}

export async function renderPokemonJump(screen: JumpScreen, scale = 2): Promise<Buffer> {
  return encodePng(await composePokemonJump(screen), scale);
}
