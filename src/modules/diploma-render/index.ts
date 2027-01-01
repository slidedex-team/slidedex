import { drawText, encodeText, measureText } from "../battle-render/font.js";
import { blit, createImage, encodePng, type Rgb, type RgbaImage } from "../battle-render/image.js";
import { fitName, loadDefaultBattleAssets } from "../battle-render/scene.js";
import { image } from "../campaign/render.js";
import { composeEmeraldDiploma } from "../hoenn-render/diploma.js";
import type { GameArt } from "../hoenn-render/kit.js";

/**
 * O diploma (diploma.c): o fundo de graphics/diploma (a metade de Kanto, ou a da Nacional com HasAllMons), o nome do
 * jogador centrado em 120 na linha 4 da janela (tilemapTop 2), o texto do documento centrado na linha 30 e
 * "GAME FREAK" em 120,105. A janela usa a paleta 15, que fica zerada (DiplomaInitScreen limpa a PLTT e só carrega a
 * paleta 0), então as letras saem pretas.
 */
const WINDOW = { x: 0, y: 16, width: 232, height: 128 };
const INK: Rgb = [0, 0, 0];

export interface DiplomaScreen extends GameArt {
  playerName: string;
  national?: boolean;
}

export async function composeDiplomaScreen(screen: DiplomaScreen): Promise<RgbaImage> {
  if (screen.versionGroup === "emerald") return composeEmeraldDiploma(screen);
  const target = createImage(240, 160);
  blit(target, await image("assets/diploma/" + (screen.national ? "national" : "kanto") + ".png"), 0, 0);
  const fonts = await (await loadDefaultBattleAssets()).fontSet("firered-leafgreen");
  const colors = { fg: INK, shadow: INK, bg: null };
  const lineSpacing = 16 - fonts.faces.normal!.maxLetterHeight;
  const centered = (value: string, y: number) => {
    const tokens = encodeText(value, fonts.charmap);
    const width = measureText(tokens, fonts.faces, "normal");
    drawText(target, tokens, { fonts: fonts.faces, font: "normal", x: WINDOW.x + 120 - Math.floor(width / 2), y: WINDOW.y + y, colors, clip: WINDOW, lineSpacing });
  };
  centered(fitName("JOGADOR: " + screen.playerName, WINDOW.width - 16, (text) => measureText(encodeText(text, fonts.charmap), fonts.faces, "normal")), 4);
  centered("Este documento é emitido em\nreconhecimento à sua magnífica\nconquista: completar a\nPokédex " + (screen.national ? "NACIONAL" : "de KANTO") + ".", 30);
  drawText(target, encodeText("GAME FREAK", fonts.charmap), { fonts: fonts.faces, font: "normal", x: WINDOW.x + 120, y: WINDOW.y + 105, colors, clip: WINDOW });
  return target;
}

export async function renderDiplomaScreen(screen: DiplomaScreen, scale = 3): Promise<Buffer> {
  return encodePng(await composeDiplomaScreen(screen), scale);
}
