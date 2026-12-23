import path from "node:path";
import { paths } from "../../../src/shared/paths.js";
import { writeFileAtomic } from "../lib/fs.js";
import { parseScriptFile, type CampaignScripts } from "../overworld/scripts.js";
import { HoennArea } from "./kit.js";
import { drawMetatile, loadTileset, metatileLabels } from "./metatiles.js";

/** As palavras que os programas encaixam nas falas (src/strings.c), fora as que o tv.c chama pelo nome. */
const WORDS = ["CoolnessContest", "BeautyContest", "CutenessContest", "SmartnessContest", "ToughnessContest", "Normal", "Super", "Hyper", "Master"].map((name) => "gText_" + name);

/** A televisão ligada e desligada e os textos dos programas (src/tv.c, data/text/tv.inc e pokemon_news.inc). */
export async function scrapeHoennTv(): Promise<void> {
  const area = await HoennArea.open("tv");
  const building = await loadTileset(area, "primary/building");
  const labels = await metatileLabels(area);
  const tiles: Record<string, { below: string; above: string; cell: number }> = {};
  for (const state of ["On", "Off"]) {
    const drawn = drawMetatile(building, building, labels["Building_TV_" + state]!);
    tiles["METATILE_Building_TV_" + state] = { below: await area.write(state.toLowerCase() + "-below.png", drawn.below), above: await area.write(state.toLowerCase() + "-above.png", drawn.above), cell: drawn.behavior };
  }

  const parsed: CampaignScripts = { scripts: {}, texts: {}, next: {} };
  for (const file of ["tv", "pokemon_news"]) parseScriptFile(await area.text("data/text/" + file + ".inc"), parsed);
  const strings = await area.text("src/strings.c");
  const source = await area.text("src/tv.c");
  const texts: Record<string, string> = {};
  for (const name of new Set([...[...source.matchAll(/\b(g\w*Text\w*|\w+_Text_\w+)\b/g)].map((match) => match[1]!), ...WORDS])) {
    const text = parsed.texts[name] ?? new RegExp("const u8 " + name + "\\[\\] = _\\(\"([^\"]*)\"\\)").exec(strings)?.[1];
    if (text === undefined) throw new Error("Texto da TV sem definição: " + name);
    texts[name] = text;
  }
  await writeFileAtomic(path.join(paths.generatedData, "hoenn", "tv.json"), JSON.stringify({ tiles, texts }) + "\n");
  console.log("Hoenn/tv: " + Object.keys(texts).length + " textos, " + area.writer.files.length + " imagens");
}
