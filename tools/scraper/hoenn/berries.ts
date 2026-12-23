import path from "node:path";
import { paths } from "../../../src/shared/paths.js";
import { writeFileAtomic } from "../lib/fs.js";
import { HoennArea } from "./kit.js";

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
  await writeFileAtomic(path.join(paths.generatedData, "hoenn", "berries.json"), "[\n" + berries.map((berry) => JSON.stringify(berry)).join(",\n") + "\n]\n");
  console.log("Hoenn/berries: " + berries.length + " Berries");
}
