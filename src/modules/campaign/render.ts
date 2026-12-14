import { readFile } from "node:fs/promises";
import { paths } from "../../shared/paths.js";
import { blit, createImage, decodeRgba, encodePng, flipHorizontal, type RgbaImage } from "../battle-render/image.js";
import type { Facing, SceneFrame } from "./state.js";
import type { World, WorldMap } from "./world.js";

/** Tela do GBA: 15 × 10 blocos de 16 px, com o jogador na coluna 7, linha 4. */
const SCREEN_W = 240;
const SCREEN_H = 160;
const PLAYER_COL = 7;
const PLAYER_ROW = 4;

const images = new Map<string, Promise<RgbaImage>>();

function image(file: string): Promise<RgbaImage> {
  let cached = images.get(file);
  if (!cached) {
    cached = readFile(paths.resolve(file)).then((buffer) => decodeRgba(buffer));
    cached.catch(() => images.delete(file));
    images.set(file, cached);
  }
  return cached;
}

/** Quadro do sprite: 0 = de frente, 1 = de costas, 2 = de lado (a direita é o lado espelhado). */
function frameFor(facing: Facing, frames: number): { index: number; flip: boolean } {
  if (frames < 3) return { index: 0, flip: false };
  if (facing === "up") return { index: 1, flip: false };
  if (facing === "left") return { index: 2, flip: false };
  if (facing === "right") return { index: 2, flip: true };
  return { index: 0, flip: false };
}

async function sprite(world: World, gfx: string, facing: Facing): Promise<RgbaImage | undefined> {
  const info = world.graphics[gfx];
  if (!info) return undefined;
  const sheet = await image(info.file);
  const { index, flip } = frameFor(facing, info.frames);
  const frame = createImage(info.width, info.height);
  blit(frame, sheet, 0, 0, { sx: index * info.width, sy: 0, width: info.width, height: info.height });
  return flip ? flipHorizontal(frame) : frame;
}

/** Mapas vizinhos (conexões) desenhados em volta, deslocados em blocos. */
function neighbors(world: World, map: WorldMap): { map: WorldMap; dx: number; dy: number }[] {
  const result = [{ map, dx: 0, dy: 0 }];
  for (const connection of map.connections) {
    const other = world.maps[connection.map];
    if (!other) continue;
    if (connection.direction === "up") result.push({ map: other, dx: connection.offset, dy: -other.height });
    if (connection.direction === "down") result.push({ map: other, dx: connection.offset, dy: map.height });
    if (connection.direction === "left") result.push({ map: other, dx: -other.width, dy: connection.offset });
    if (connection.direction === "right") result.push({ map: other, dx: map.width, dy: connection.offset });
  }
  return result;
}

export async function renderOverworld(world: World, scene: Omit<SceneFrame, "text">, options: { female: boolean; scale?: number }): Promise<Buffer> {
  const map = world.maps[scene.map];
  if (!map) throw new Error("Mapa desconhecido: " + scene.map);
  const canvas = createImage(SCREEN_W, SCREEN_H);
  for (let i = 3; i < canvas.data.length; i += 4) canvas.data[i] = 255;
  const originX = (scene.player.x - PLAYER_COL) * 16;
  const originY = (scene.player.y - PLAYER_ROW) * 16;
  const layers = neighbors(world, map);
  for (const layer of layers) blit(canvas, await image(layer.map.below), layer.dx * 16 - originX, layer.dy * 16 - originY);
  const actors = [
    ...scene.objects.map((object) => ({ gfx: object.gfx, x: object.x, y: object.y, facing: object.facing })),
    { gfx: options.female ? "OBJ_EVENT_GFX_GREEN_NORMAL" : "OBJ_EVENT_GFX_RED_NORMAL", x: scene.player.x, y: scene.player.y, facing: scene.player.facing },
  ].sort((a, b) => a.y - b.y);
  for (const actor of actors) {
    const picture = await sprite(world, actor.gfx, actor.facing);
    if (!picture) continue;
    const x = actor.x * 16 + (picture.width > 16 ? 0 : 8 - picture.width / 2) - originX;
    const y = actor.y * 16 + 16 - picture.height - originY;
    blit(canvas, picture, x, y);
  }
  for (const layer of layers) blit(canvas, await image(layer.map.above), layer.dx * 16 - originX, layer.dy * 16 - originY);
  return encodePng(canvas, options.scale ?? 3);
}
