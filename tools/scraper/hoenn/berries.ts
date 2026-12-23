import path from "node:path";
import { paths } from "../../../src/shared/paths.js";
import { writeFileAtomic } from "../lib/fs.js";
import { composite, HoennArea, renderSprite, type RgbaImage } from "./kit.js";

/** As 9 figuras de cada pé (monte de terra, 2 do broto, 6 da planta), cada uma com a paleta de NPC da fase (gBerryTreePaletteSlotTable_*). */
async function scrapeTrees(area: HoennArea, items: string[]): Promise<void> {
  const tables = await area.text("src/data/object_events/berry_tree_graphics_tables.h");
  const pics = Object.fromEntries([...(await area.text("src/data/object_events/object_event_graphics.h")).matchAll(/(gObjectEventPic_\w*BerryTree\w*)\[\] = INCGFX_U32\("([^"]+)"/g)].map(([, name, file]) => [name!, file!]));
  const palettes = await Promise.all([1, 2, 3, 4].map(async (slot) => (await area.pal("graphics/object_events/palettes/npc_" + slot + ".pal"))[0]!));
  // sAnim_BerryTreeStage0 a 4: a fase de cada figura
  const stageOf = [0, 1, 1, 2, 2, 3, 3, 4, 4];
  for (const item of items) {
    const key = "\\[ITEM_" + item.toUpperCase() + "_BERRY - FIRST_BERRY_INDEX\\]\\s*= ";
    const pic = new RegExp(key + "(sPicTable_\\w+)").exec(tables)![1]!;
    const slots = new RegExp(key + "(gBerryTreePaletteSlotTable_\\w+)").exec(tables)![1]!;
    const slotOf = new RegExp(slots + "\\[\\] = \\{([^}]+)\\}").exec(tables)![1]!.split(",").map(Number);
    const frames = [...new RegExp(pic + "\\[\\] = \\{([\\s\\S]*?)\\};").exec(tables)![1]!.matchAll(/overworld_frame\((\w+), 2, (\d), (\d)\)/g)];
    let sheet: RgbaImage = { width: 16 * frames.length, height: 32, data: new Uint8Array(16 * frames.length * 32 * 4) };
    for (const [index, [, name, tall, frame]] of frames.entries()) {
      const height = Number(tall) * 8;
      // PALSLOT_NPC_1 é 2
      const image = renderSprite(await area.png(pics[name!]!), palettes[slotOf[stageOf[index]!]! - 2]!, { x: Number(frame) * 16, y: 0, width: 16, height });
      sheet = composite(sheet, image, index * 16, 32 - height);
    }
    await area.write(item + ".png", sheet);
  }
}

/** gBerries (src/berry.c): o que cada Berry rende, quanto demora, os sabores e a textura, na ordem do jogo. */
export async function scrapeHoennBerries(): Promise<void> {
  const area = await HoennArea.open("berries");
  const source = await area.text("src/berry.c");
  const table = source.slice(source.indexOf("const struct Berry gBerries[]"), source.indexOf("const struct BerryTree gBlankBerryTree"));
  const berries = [...table.matchAll(/\[ITEM_(\w+)_BERRY - FIRST_BERRY_INDEX\]\s*=\s*\{([\s\S]*?)\n {4}\}/g)].map(([, name, body]) => {
    const number = (field: string) => Number(new RegExp("\\." + field + " = (\\d+)").exec(body!)![1]);
    return {
      item: name!.toLowerCase() + "-berry",
      firmness: /\.firmness = BERRY_FIRMNESS_(\w+)/.exec(body!)![1]!.toLowerCase().replace(/_/g, "-"),
      size: number("size"),
      min: number("minYield"),
      max: number("maxYield"),
      hours: number("stageDuration"),
      flavors: ["spicy", "dry", "sweet", "bitter", "sour"].map(number),
      smoothness: number("smoothness"),
    };
  });
  if (berries.length !== 43) throw new Error("gBerries: achei " + berries.length + " de 43");
  await scrapeTrees(area, berries.map(({ item }) => item.replace("-berry", "")));
  await writeFileAtomic(path.join(paths.generatedData, "hoenn", "berries.json"), "[\n" + berries.map((berry) => JSON.stringify(berry)).join(",\n") + "\n]\n");
  console.log("Hoenn/berries: " + berries.length + " Berries");
}
