import { createImage, setPixel, type Rgb, type RgbaImage } from "../battle-render/image.js";
import { loadDefaultBattleAssets } from "../battle-render/scene.js";
import { HOENN, hoennManifest } from "./kit.js";

/** WALLPAPER_FRIENDS: o 17º papel de parede, o que a família da Walda deixa montar. */
export const FRIENDS_WALLPAPER = 16;
/** sWaldaWallpapers e sWaldaWallpaperIcons. */
export const FRIENDS_PATTERNS = 16;
export const FRIENDS_ICONS = 30;

/** walda_phrase.c: o desenho (0 a 15), o ícone (0 a 29) e as duas cores que a frase dá. */
export interface FriendsWallpaper {
  pattern: number;
  icon: number;
  colors: [Rgb, Rgb];
}

interface PcManifest {
  window: Rgb[];
  friends: { palettes: Rgb[][] }[];
  friendIcons: string[];
}

/** LoadWallpaperGfx com WALLPAPER_FRIENDS: as cores 1 e 2 das duas paletas são as da frase e o ícone fica nos tiles 64 em diante. */
export async function friendsWallpaper({ pattern, icon, colors }: FriendsWallpaper): Promise<RgbaImage> {
  const manifest = hoennManifest<PcManifest>("pc");
  const design = manifest.friends[pattern];
  const pixels = manifest.friendIcons[icon];
  if (!design || pixels === undefined) throw new Error("Papel de parede da Walda desconhecido: " + pattern + "/" + icon);
  const map = await (await loadDefaultBattleAssets()).image(HOENN + "pc/friends/" + pattern + ".png");
  const palettes = [manifest.window, ...design.palettes.map((palette) => palette.map((color, index) => (index === 1 ? colors[0] : index === 2 ? colors[1] : color)))];
  const out = createImage(map.width, map.height);
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      const at = (y * map.width + x) * 4;
      const [value, tile, local] = [map.data[at]!, map.data[at + 1]!, map.data[at + 2]!];
      const iconPixel = tile >= 64 ? pixels[(tile - 64) * 64 + local] : undefined;
      const index = iconPixel === undefined ? value & 15 : parseInt(iconPixel, 16);
      const color = index ? palettes[value >> 4]?.[index] : undefined;
      if (color) setPixel(out, x, y, color);
    }
  }
  return out;
}
