import { composite, HoennArea, layer, rgb, type Palette } from "./kit.js";

/** sMailGraphics (mail.c), de ITEM_ORANGE_MAIL a ITEM_RETRO_MAIL. */
const DESIGNS = ["orange", "harbor", "glitter", "mech", "wood", "wave", "bead", "shadow", "tropic", "dream", "fab", "retro"] as const;
/** sBgColors: as cores 10 e 11 da paleta 0 seguem o sexo de quem lê. */
const BG_COLORS = { male: [rgb(13, 22, 26), rgb(5, 13, 20)], female: [rgb(28, 15, 17), rgb(20, 6, 14)] } as const;

/** Os 12 papéis de carta: o BG2 todo com o tile 1 e o tilemap do papel no BG1. */
export async function scrapeHoennMail(): Promise<void> {
  const area = await HoennArea.open("mail");
  const colors: Record<string, unknown> = {};
  const source = await area.text("src/mail.c");
  for (const design of DESIGNS) {
    const dir = "graphics/mail/" + design + "/";
    const tiles = await area.tiles(dir + "tiles.png");
    const base = (await area.pal(dir + "palette.pal"))[0]!;
    const map = await area.bin(dir + "map.bin");
    const fill = new Uint8Array(32 * 20 * 2).map((_, index) => (index % 2 ? 0 : 1));
    for (const [gender, [light, dark]] of Object.entries(BG_COLORS)) {
      const palette: Palette = base.map((color, index) => (index === 10 ? light : index === 11 ? dark : color)) as Palette;
      await area.write(design + "-" + gender + ".png", composite(layer(tiles, fill, () => palette), layer(tiles, map, () => palette)));
    }
    const block = source.slice(source.indexOf("ITEM_" + design.toUpperCase() + "_MAIL)] = {"));
    const color = (field: string) => {
      const value = new RegExp("\\." + field + " = (RGB_WHITE|RGB\\((\\d+), (\\d+), (\\d+)\\))").exec(block)!;
      return value[2] === undefined ? rgb(31, 31, 31) : rgb(Number(value[2]), Number(value[3]), Number(value[4]));
    };
    const tall = source.slice(source.indexOf("sMailLayouts_Tall[] = {"));
    const layout = tall.slice(tall.indexOf("ITEM_" + design.toUpperCase() + "_MAIL)] = {"));
    const number = (field: string) => Number(new RegExp("\\." + field + " = (\\d+)").exec(layout)![1]);
    colors[design] = { text: color("textColor"), shadow: color("textShadow"), signatureY: number("signatureYPos"), signatureWidth: number("signatureWidth"), wordsY: number("wordsYPos"), wordsX: number("wordsXPos") };
  }
  await area.manifest(colors);
}
