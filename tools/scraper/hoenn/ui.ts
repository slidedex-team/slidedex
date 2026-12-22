import { parseGlyphWidths } from "../battle/fonts.js";
import { HoennArea, rgb, sprite } from "./kit.js";

/**
 * Janelas do Emerald: as 20 molduras do usuário (text_window.c sWindowFrames) em 3x3 tiles, os 14 tiles da caixa de
 * fala (gMessageBox_Gfx), as paletas de texto (gMessageBox_Pal, gStandardMenuPalette, sTextWindowPalettes) e a do menu
 * OPTION (option_menu.c), e a FONT_SHORT (as outras fontes já estão em assets/battle/emerald/fonts).
 */
export async function scrapeHoennUi(): Promise<void> {
  const area = await HoennArea.open("ui");
  for (let type = 1; type <= 20; type++) {
    const file = "graphics/text_window/" + type + ".png";
    await area.write("frame-" + type + ".png", sprite(await area.tiles(file), (await area.pal(file))[0]!, 0, 9, 3));
  }
  const messageBox = "graphics/text_window/message_box.png";
  const messagePalette = (await area.pal(messageBox))[0]!;
  await area.write("message.png", sprite(await area.tiles(messageBox), messagePalette, 0, 14, 14));
  const first = async (file: string) => (await area.pal(file))[0]!;
  await area.writer.writeRaw("short.png", await area.bin("graphics/fonts/latin_short.png"));
  await area.manifest({
    message: messagePalette,
    menu: await first("graphics/interface/std_menu.pal"),
    text: [messagePalette, ...(await Promise.all([1, 2, 3, 4].map((n) => first("graphics/text_window/text_pal" + n + ".pal"))))],
    option: { background: rgb(17, 18, 31), text: await first("graphics/interface/option_menu_text.pal") },
    short: { widths: parseGlyphWidths(await area.text("src/fonts.c"), "gFontShortLatinGlyphWidths"), cellWidth: 16, cellHeight: 16, columns: 16, glyphHeight: 14, maxLetterHeight: 14 },
  });
}
