import path from "node:path";
import { paths } from "../../../src/shared/paths.js";
import { encodePng } from "../battle/assetWriter.js";
import { composite, crop, decodeIndexedPng, fillBackdrop, parseJascPalette, renderTilemap, sliceTiles, type IndexedImage, type Palette, type RgbaImage } from "../battle/gba.js";
import { DecompSource, type SourceRepo } from "../decomp/source.js";
import { writeFileAtomic } from "../lib/fs.js";

/**
 * A tela de título de cada versão (src/title_screen.c), para o menu de escolha: a tela inteira (240x160) sem o PRESS START
 * e as partes dela, o Pokémon da capa, o logo da marca e o nome da versão. Em Kanto o Pokémon vem recortado; em Hoenn ele
 * é o fundo inteiro. Sai em assets/editions/<versão>/.
 */
const OUT = path.join(paths.assets, "editions");

/** As camadas de 256 cores (o logo): o índice da cor é o do PNG inteiro, sem banco de paleta. */
function wideTilemap(image: IndexedImage, tilemap: Uint8Array, palette: Palette, columns = 32, rows = 20): RgbaImage {
  const data = new Uint8Array(columns * 8 * rows * 8 * 4);
  const perRow = image.width / 8;
  for (let ty = 0; ty < rows; ty++) {
    for (let tx = 0; tx < columns; tx++) {
      const at = (ty * columns + tx) * 2;
      const entry = tilemap[at]! | (tilemap[at + 1]! << 8);
      const tile = entry & 0x3ff;
      for (let y = 0; y < 8; y++) {
        for (let x = 0; x < 8; x++) {
          const sx = (tile % perRow) * 8 + (entry & 0x400 ? 7 - x : x);
          const sy = Math.floor(tile / perRow) * 8 + (entry & 0x800 ? 7 - y : y);
          const index = image.indices[sy * image.width + sx];
          if (!index) continue;
          const color = palette[index]!;
          data.set([color[0], color[1], color[2], 255], ((ty * 8 + y) * columns * 8 + tx * 8 + x) * 4);
        }
      }
    }
  }
  return { width: columns * 8, height: rows * 8, data };
}

async function save(edition: string, layers: { screen: RgbaImage; mon: RgbaImage; brand: RgbaImage; name: RgbaImage }): Promise<void> {
  for (const [name, image] of Object.entries(layers)) await writeFileAtomic(path.join(OUT, edition, name + ".png"), await encodePng(image));
}

async function kantoTitle(source: DecompSource, edition: "firered" | "leafgreen"): Promise<void> {
  const dir = "graphics/title_screen/" + edition + "/";
  const pal = async (name: string) => parseJascPalette(await source.read(dir + name + ".pal"));
  const png = async (name: string) => decodeIndexedPng(await source.readBinary(name));
  const [logoPal, monPal, backPal] = [(await pal("game_title_logo")).flat(), (await pal("box_art_mon"))[0]!, (await pal("background"))[0]!];
  const logo = wideTilemap(await png(dir + "game_title_logo.png"), await source.readBinary(dir + "game_title_logo.bin"), logoPal);
  const layer = async (tiles: string, map: string, palette: Palette) => renderTilemap({ tiles: sliceTiles(await png(tiles)), tilemap: await source.readBinary(map), widthTiles: 32, heightTiles: 20, palettes: () => palette });
  const mon = await layer(dir + "box_art_mon.png", dir + "box_art_mon.bin", monPal);
  const border = await layer("graphics/title_screen/border_bg.png", dir + "border_bg.bin", backPal);
  const screen = composite(composite(fillBackdrop(border, logoPal[0]!), mon), logo);
  // o nome da versão começa na linha 57, entre a ponta do P e o TM do logo da marca
  const isName = (x: number, y: number) => y >= 57 && x >= 36 && x < 150;
  await save(edition, { screen: crop(screen, 0, 0, 240, 160), mon: crop(mon, 0, 0, 240, 160), brand: crop(only(logo, (x, y) => !isName(x, y)), 0, 0, 240, 160), name: crop(only(logo, isName), 0, 0, 240, 160) });
}

function only(image: RgbaImage, keep: (x: number, y: number) => boolean): RgbaImage {
  const data = new Uint8Array(image.data);
  for (let i = 0; i < data.length; i += 4) if (!keep((i / 4) % image.width, Math.floor(i / 4 / image.width))) data[i + 3] = 0;
  return { ...image, data };
}

/** Um PNG de 256 cores como está (o índice 0 é transparente). */
function wideImage(image: IndexedImage): RgbaImage {
  const data = new Uint8Array(image.width * image.height * 4);
  image.indices.forEach((index, at) => {
    if (index) data.set([...image.palette[index]!, 255], at * 4);
  });
  return { width: image.width, height: image.height, data };
}

/** O nome da versão são dois sprites de 64x32, um embaixo do outro no PNG: a metade esquerda e a direita. */
function banner(image: RgbaImage): RgbaImage {
  if (image.width === 128) return image;
  const wide: RgbaImage = { width: 128, height: 32, data: new Uint8Array(128 * 32 * 4) };
  return composite(composite(wide, crop(image, 0, 0, 64, 32)), crop(image, 0, 32, 64, 32), 64, 0);
}

const blank = (): RgbaImage => ({ width: 240, height: 160, data: new Uint8Array(240 * 160 * 4) });

/** Ruby e Sapphire: o lendário em silhueta por cima da lava ou da água. */
async function rubyTitle(source: DecompSource<SourceRepo>, edition: "ruby" | "sapphire"): Promise<void> {
  const dir = "graphics/title_screen/";
  const [mon, back] = edition === "ruby" ? ["groudon", "lava"] : ["kyogre", "water"];
  const png = async (name: string) => decodeIndexedPng(await source.readBinary(dir + name + ".png"));
  const pal = async (name: string) => parseJascPalette(await source.read(dir + name + ".pal"))[0]!;
  const [dark, glow] = [await pal(mon + "_dark"), await pal(mon + "_glow")];
  const tiles = sliceTiles(await png(mon!));
  const layer = async (map: string, heightTiles: number) => renderTilemap({ tiles, tilemap: await source.readBinary(dir + map + ".bin"), widthTiles: 32, heightTiles, palettes: (slot) => (slot === 15 ? glow : dark) });
  const field = crop(composite(fillBackdrop(await layer(back + "_map", 20), [0, 0, 0]), await layer(mon + "_map", 20)), 0, 0, 240, 160);
  await hoennParts(edition, field, wideImage(await png("pokemon_" + edition)), banner(wideImage(await png(edition + "version"))));
}

async function emeraldTitle(source: DecompSource): Promise<void> {
  const dir = "graphics/title_screen/";
  const png = async (name: string) => decodeIndexedPng(await source.readBinary(dir + name + ".png"));
  const bank = parseJascPalette(await source.read(dir + "rayquaza_and_clouds.pal"))[0]!;
  const layer = async (name: string) => renderTilemap({ tiles: sliceTiles(await png(name)), tilemap: await source.readBinary(dir + name + ".bin"), widthTiles: 32, heightTiles: 32, palettes: () => bank });
  const field = crop(composite(fillBackdrop(await layer("clouds"), bank[0]!), await layer("rayquaza")), 0, 0, 240, 160);
  await hoennParts("emerald", field, wideImage(await png("pokemon_logo")), banner(wideImage(await png("emerald_version"))));
}

/** O logo da marca e o nome da versão ficam no meio, como na tela pronta (VERSION_BANNER_LEFT_X e VERSION_BANNER_Y_GOAL). */
async function hoennParts(edition: string, field: RgbaImage, logo: RgbaImage, title: RgbaImage): Promise<void> {
  const brand = composite(blank(), crop(logo, 0, 0, Math.min(200, logo.width), logo.height), 34, 0);
  const name = composite(blank(), title, 66, 50);
  await save(edition, { screen: composite(composite(field, brand), name), mon: field, brand, name });
}

export async function scrapeEditionArt(): Promise<void> {
  const firered = await DecompSource.open("pokefirered", path.join(paths.cache, "decomp"));
  await kantoTitle(firered, "firered");
  await kantoTitle(firered, "leafgreen");
  const ruby = await DecompSource.open("pokeruby", path.join(paths.cache, "decomp"));
  await rubyTitle(ruby, "ruby");
  await rubyTitle(ruby, "sapphire");
  await emeraldTitle(await DecompSource.open("pokeemerald", path.join(paths.cache, "decomp")));
  console.log("Telas de título: firered, leafgreen, ruby, sapphire, emerald -> assets/editions");
}
