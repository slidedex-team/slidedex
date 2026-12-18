import path from "node:path";
import { paths } from "../../../src/shared/paths.js";
import { writeFileAtomic } from "../lib/fs.js";
import { encodePng } from "../battle/assetWriter.js";
import { DECOMP_COMMITS, rgb5 } from "../battle/scrapeBattleAssets.js";
import { composite, crop, decodeIndexedPng, parseJascPalette, renderTilemap, sliceTiles, type Palette } from "../battle/gba.js";
import { DecompSource } from "../decomp/source.js";

/** Os 12 papéis de carta na ordem de sGfxHeaders (mail.c), de ITEM_ORANGE_MAIL a ITEM_RETRO_MAIL. */
export const MAIL_DESIGNS = ["orange", "harbor", "glitter", "mech", "wood", "wave", "bead", "shadow", "tropic", "dream", "fab", "retro"] as const;

/** sGenderPals (mail.c): as cores 10 e 11 da paleta 0 seguem o sexo de quem lê (gSaveBlock2Ptr->playerGender). */
const GENDER_PALS = {
  male: [rgb5([13, 22, 26]), rgb5([5, 13, 20])],
  female: [rgb5([28, 15, 17]), rgb5([20, 6, 14])],
} as const;

/**
 * Tela da carta (CB2_InitMailView em mail.c): o BG2 inteiro com o tile 1 (FillBgTilemapBufferRect_Palette0) e, por cima,
 * o BG1 com o map.bin (32x20) usando os tiles e a paleta de graphics/mail/<tipo>. Sai um PNG 240x160 por tipo e sexo
 * em assets/mail/<tipo>-<sexo>.png; o texto e o ícone do Pokémon são desenhados no bot.
 */
export async function scrapeMailAssets(): Promise<number> {
  const source = await DecompSource.open("pokefirered", path.join(paths.cache, "decomp"), DECOMP_COMMITS.pokefirered);
  let total = 0;
  for (const design of MAIL_DESIGNS) {
    const dir = `graphics/mail/${design}`;
    const tiles = sliceTiles(decodeIndexedPng(await source.readBinary(`${dir}/tiles.png`)));
    const base = parseJascPalette(await source.read(`${dir}/palette.pal`))[0]!;
    const map = await source.readBinary(`${dir}/map.bin`);
    const fill = new Uint8Array(32 * 20 * 2);
    for (let i = 0; i < 32 * 20; i++) fill[i * 2] = 1;
    for (const [gender, [light, dark]] of Object.entries(GENDER_PALS)) {
      const palette: Palette = base.map((color, index) => (index === 10 ? [...light] : index === 11 ? [...dark] : color)) as Palette;
      const options = { tiles, widthTiles: 32, heightTiles: 20, palettes: (slot: number) => (slot === 0 ? palette : undefined) };
      const bg2 = renderTilemap({ ...options, tilemap: fill });
      // a cor 0 da paleta 0 é o fundo (backdrop) onde nenhum BG desenha
      for (let i = 0; i < bg2.data.length; i += 4) if (bg2.data[i + 3] === 0) bg2.data.set([...palette[0]!, 255], i);
      const screen = composite(bg2, renderTilemap({ ...options, tilemap: map }));
      await writeFileAtomic(path.join(paths.assets, "mail", `${design}-${gender}.png`), await encodePng(crop(screen, 0, 0, 240, 160)));
      total++;
    }
  }
  console.log(`Cartas: ${total} telas -> assets/mail`);
  return total;
}
