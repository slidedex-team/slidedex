import { blit, type RgbaImage } from "../battle-render/image.js";
import { drawDialogue, drawWindow, emeraldKit, fitFont, frameOf, hoennImage, ink, print, textWidth, type EmeraldKit, type Ink, type TileWindow } from "./kit.js";

/** O quadro do julgamento da Battle Arena (BattleArena_ShowJudgmentWindow). */
export interface JudgmentPanel {
  /** O Pokémon do jogador e o do oponente. */
  names: [string, string];
  /** Os pontos do jogador em cada categoria já julgada (Mente, Técnica e Corpo): 2 ganhou, 1 empatou, 0 perdeu. */
  marks: number[];
  score: [number, number];
}

const FRAME: TileWindow = { left: 6, top: 1, width: 18, height: 12 };
// sBattleArenaWindowTemplates
const NAMES: [TileWindow, TileWindow] = [
  { left: 6, top: 1, width: 8, height: 2 },
  { left: 16, top: 1, width: 8, height: 2 },
];
const VS: TileWindow = { left: 14, top: 1, width: 2, height: 2 };
const TITLE: TileWindow = { left: 8, top: 11, width: 14, height: 2 };
const CATEGORIES = ["Mente", "Técnica", "Corpo"].map((label, index) => ({ label, window: { left: 12, top: 4 + index * 2, width: 6, height: 2 }, y: 40 + index * 16 }));
const ICON = 16;
/** ANIM_ICON_X, _TRIANGLE, _CIRCLE e _LINE */
const LINE = 3;

function center(target: RgbaImage, kit: EmeraldKit, text: string, window: TileWindow, colors: Ink): void {
  const width = window.width * 8;
  const font = fitFont(kit, text, width);
  print(target, kit, font, text, window.left * 8 + Math.floor((width - textWidth(kit, font, text)) / 2), window.top * 8 + 1, colors);
}

export async function drawJudgment(target: RgbaImage, panel: JudgmentPanel): Promise<void> {
  const kit = await emeraldKit();
  const { menu } = kit.battle.set("emerald").palettes;
  const colors = ink(menu, 13, 15);
  await drawWindow(target, kit, FRAME, undefined, menu[14]!);
  center(target, kit, panel.names[0], NAMES[0], ink(menu, 1, 15));
  center(target, kit, "VS", VS, colors);
  center(target, kit, panel.names[1], NAMES[1], colors);
  for (const { label, window } of CATEGORIES) center(target, kit, label, window, colors);
  center(target, kit, panel.score[0] + "{CLEAR 13}Julgamento{CLEAR 13}" + panel.score[1], TITLE, colors);
  const symbols = await hoennImage("frontier/judgment.png");
  const icon = (frame: number, x: number, y: number) => blit(target, frameOf(symbols, frame, ICON), x - ICON / 2, y - ICON / 2);
  for (let i = 0; i < 8; i++) icon(LINE, 64 + i * ICON, 84);
  for (const [index, mark] of panel.marks.entries()) {
    icon(mark, 80, CATEGORIES[index]!.y);
    icon(2 - mark, 160, CATEGORIES[index]!.y);
  }
}

/** DrawArenaRefereeTextBox: a fala do árbitro sai na caixa de fala do campo. */
export async function drawReferee(target: RgbaImage, text: string): Promise<void> {
  await drawDialogue(target, await emeraldKit(), text, { left: 2, top: 15, width: 27, height: 4 });
}
