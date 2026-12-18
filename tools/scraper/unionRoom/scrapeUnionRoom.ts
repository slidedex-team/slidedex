import path from "node:path";
import { paths } from "../../../src/shared/paths.js";
import { writeFileAtomic } from "../lib/fs.js";
import { encodePng } from "../battle/assetWriter.js";
import { DECOMP_COMMITS } from "../battle/scrapeBattleAssets.js";
import { crop, decodeIndexedPng, fillBackdrop, parseJascPalette, renderSprite, renderTilemap, sliceTiles, type Palette, type RgbaImage } from "../battle/gba.js";
import { DecompSource } from "../decomp/source.js";

/**
 * Union Room (FRLG): a sala de bate-papo (union_room_chat_display.c) e a tela de comunicação sem fio
 * (wireless_communication_status_screen.c).
 *
 * Bate-papo, LoadLinkMiscMenuGfx e LoadUnionRoomChatPanelGfx: o fundo no BG2 (bg.png + bg.bin, paleta 0 = a do
 * bg.png) e o painel do teclado no BG1 (panel.png + panel.bin, paleta 7 = a do panel.png). Os sprites
 * (union_room_chat_objects.c) usam objects.pal: o cursor do teclado (selector_cursor, 64x32 por quadro), a seta da
 * linha de digitação (character_select_cursor), o cursor do texto (text_entry_cursor), o botão R (r_button) e os ícones
 * (icons, 32x16 por quadro).
 *
 * Tela sem fio, CB2_InitWirelessCommunicationScreen: o BG1 (bg.png + bg.bin comprimido em LZ77) com a paleta
 * default.pal; CyclePalette troca as cores 0 a 7 pelas de anim_00..anim_13 a cada 6 quadros (a onda azul de baixo).
 */
const CHAT = "graphics/union_room_chat/";
const WIRELESS = "graphics/wireless_status_screen/";
const OUT = path.join(paths.assets, "union-room");
export const WIRELESS_FRAMES = 14;

/** LZ77UnCompWram (BIOS 0x11): cabeçalho 0x10 + tamanho de 24 bits, blocos de 8 com 1 bit de cópia cada. */
export function lz77Decompress(data: Uint8Array): Uint8Array {
  if (data[0] !== 0x10) return data;
  const size = data[1]! | (data[2]! << 8) | (data[3]! << 16);
  const out = new Uint8Array(size);
  let src = 4;
  let dst = 0;
  while (dst < size) {
    const flags = data[src++]!;
    for (let bit = 7; bit >= 0 && dst < size; bit--) {
      if (flags & (1 << bit)) {
        const high = data[src++]!;
        const low = data[src++]!;
        const length = (high >> 4) + 3;
        const distance = (((high & 0xf) << 8) | low) + 1;
        for (let i = 0; i < length && dst < size; i++, dst++) out[dst] = out[dst - distance]!;
      } else out[dst++] = data[src++]!;
    }
  }
  return out;
}

export async function scrapeUnionRoomAssets(): Promise<number> {
  const source = await DecompSource.open("pokefirered", path.join(paths.cache, "decomp"), DECOMP_COMMITS.pokefirered);
  let written = 0;
  const write = async (name: string, image: RgbaImage) => {
    await writeFileAtomic(path.join(OUT, name), await encodePng(image));
    written++;
  };
  const png = async (file: string) => decodeIndexedPng(await source.readBinary(file));
  const layer = async (dir: string, name: string, palette: Palette, lz = false) => {
    const tiles = sliceTiles(await png(dir + name + ".png"));
    const raw = new Uint8Array(await source.readBinary(dir + name + ".bin"));
    const tilemap = lz ? lz77Decompress(raw) : raw;
    return crop(renderTilemap({ tiles, tilemap, widthTiles: 32, heightTiles: tilemap.length / 64, palettes: () => palette }), 0, 0, 240, 160);
  };

  const bg = await png(CHAT + "bg.png");
  // transparente onde não pinta: embaixo vem a janela das mensagens (BG3) e a cor 0 da paleta 0 (o fundo do GBA)
  await write("chat-bg.png", await layer(CHAT, "bg", bg.palette.slice(0, 16)));
  const panel = await png(CHAT + "panel.png");
  await write("chat-panel.png", await layer(CHAT, "panel", panel.palette.slice(0, 16)));
  const [objects] = parseJascPalette(await source.read(CHAT + "objects.pal"));
  for (const name of ["selector_cursor", "character_select_cursor", "text_entry_cursor", "r_button", "icons"]) {
    await write("chat-" + name.replace(/_/g, "-") + ".png", renderSprite(await png(CHAT + name + ".png"), objects as Palette));
  }

  const [base] = parseJascPalette(await source.read(WIRELESS + "default.pal"));
  for (let frame = 0; frame < WIRELESS_FRAMES; frame++) {
    const [anim] = parseJascPalette(await source.read(WIRELESS + "anim_" + String(frame).padStart(2, "0") + ".pal"));
    const palette = base!.map((color, index) => (index < 8 ? anim![index]! : color));
    await write("wireless-" + frame + ".png", fillBackdrop(await layer(WIRELESS, "bg", palette, true), palette[0]!));
  }
  console.log("Union Room: " + written + " imagens -> assets/union-room");
  return written;
}
