import { cloneImage, type RgbaImage } from "../battle-render/image.js";
import type { DiplomaScreen } from "../diploma-render/index.js";
import { emeraldKit, hoennImage, ink, print, textWidth } from "./kit.js";

/** sDiplomaWinTemplates: 20x16 tiles em 5,2; o texto começa em y 1, com 16 pixels por linha. */
const WINDOW = { x: 40, y: 16, width: 160, height: 128 };

/** O diploma do Emerald (diploma.c, gText_PokedexDiploma): o nome e a GAME FREAK em vermelho, o resto em cinza. */
export async function composeEmeraldDiploma(screen: DiplomaScreen): Promise<RgbaImage> {
  const kit = await emeraldKit();
  const target = cloneImage(await hoennImage("ending/diploma-" + (screen.national ? "national" : "hoenn") + ".png"));
  const gray = ink(kit.ui.menu, 2, 3);
  const red = ink(kit.ui.menu, 4, 5);
  const line = (row: number, text: string, x = 0, colors = gray) => print(target, kit, "normal", text, WINDOW.x + x, WINDOW.y + 1 + row * 16, colors, { clip: WINDOW });
  const label = "JOGADOR: ";
  line(0, label);
  line(0, screen.playerName, textWidth(kit, "normal", label) + 16, red);
  ["Este documento certifica", "que você completou", "com sucesso a sua", "POKéDEX " + (screen.national ? "NACIONAL" : "de HOENN") + "."].forEach((text, i) => line(2 + i, text));
  line(7, "GAME FREAK", 66, red);
  return target;
}
