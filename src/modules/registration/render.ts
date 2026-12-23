import { encodeText, drawText, encodePng, type BattleRenderVersionGroup } from "../battle-render/index.js";
import { blit, createImage, fillRect, type Rgb } from "../battle-render/image.js";
import { SCREEN, TEXT_WINDOWS } from "../battle-render/layout.js";
import { loadDefaultBattleAssets } from "../battle-render/scene.js";
import { composeEmeraldBirchScreen } from "../hoenn-render/birch.js";

export type TrainerGender = "male" | "female";

const PLAYER_PICS: Record<BattleRenderVersionGroup, Record<TrainerGender, string>> = {
  "firered-leafgreen": { male: "red", female: "leaf" },
  emerald: { male: "brendan", female: "may" },
};
const BACKDROP: Rgb = [248, 248, 248];
const PIC_Y = 28;
const PIC_X: Record<TrainerGender, number> = { male: 40, female: 136 };
const CENTER_X = 88;

/**
 * Tela do "você é menino ou menina?": os dois treinadores do jogo, ou só o escolhido, e a caixa de mensagem da batalha.
 * No Emerald é a do Prof. Birch, com a pergunta e o menu do jogo.
 */
export async function renderGenderChoice(versionGroup: BattleRenderVersionGroup, message: string, selected?: TrainerGender): Promise<Buffer> {
  if (versionGroup === "emerald") return encodePng(await composeEmeraldBirchScreen({ step: "gender", gender: selected ?? "male" }), 3);
  const assets = await loadDefaultBattleAssets();
  const set = assets.set(versionGroup);
  const fonts = await assets.fontSet(versionGroup);
  const image = createImage(SCREEN.width, SCREEN.height);
  fillRect(image, 0, 0, SCREEN.width, SCREEN.height, BACKDROP);
  for (const gender of selected ? [selected] : (["male", "female"] as const)) {
    const file = set.trainerFronts[PLAYER_PICS[versionGroup][gender]];
    if (file) blit(image, await assets.image(file), selected ? CENTER_X : PIC_X[gender], PIC_Y);
  }
  blit(image, await assets.image(set.textbox.message), 0, set.textbox.y);
  const window = TEXT_WINDOWS[versionGroup].message;
  const palette = set.palettes.textbox[0]!;
  drawText(image, encodeText(message, fonts.charmap), {
    fonts: fonts.faces,
    font: window.font,
    x: window.x + window.textX,
    y: window.y + window.textY,
    lineSpacing: window.lineSpacing,
    colors: { fg: palette[window.fg]!, bg: null, shadow: palette[window.shadow]! },
  });
  return encodePng(image, 3);
}
