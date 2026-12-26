import path from "node:path";
import { parseArgs } from "node:util";
import { paths } from "../../src/shared/paths.js";
import { PokeApiClient } from "./pokeapi/client.js";
import { scrapeAllBagAssets, scrapeAllPartyAssets, scrapeBattleAssets, scrapeBattleSceneAssets } from "./battle/scrapeBattleAssets.js";
import { scrapeBattleAnims } from "./battle-anim/scrapeBattleAnims.js";
import { scrapeClockAssets } from "./clock/scrapeClock.js";
import { scrapeGameData } from "./gamedata/scrapeGameData.js";
import { scrapeSprites } from "./sprites/scrapeSprites.js";
import { scrapeSummaryAssets } from "./summary/scrapeSummary.js";
import { scrapeTrainerCardAssets } from "./trainer-card/scrapeTrainerCard.js";
import { scrapeTrainers } from "./trainers/scrapeTrainers.js";
import { scrapeFameChecker } from "./fameChecker/scrapeFameChecker.js";
import { scrapeHelpSystem } from "./help/scrapeHelpSystem.js";
import { scrapePokemonJumpAssets } from "./minigames/scrapePokemonJump.js";
import { scrapeBerryCrushAssets } from "./minigames/scrapeBerryCrush.js";
import { scrapeDodrioAssets } from "./minigames/scrapeDodrio.js";
import { scrapeUnionRoomAssets } from "./unionRoom/scrapeUnionRoom.js";
import { scrapeOverworld } from "./overworld/scrapeOverworld.js";
import { scrapeEditions } from "./overworld/editions.js";
import { scrapeRubySapphire } from "./overworld/rubySapphire.js";
import { scrapeRubySapphireDetails } from "./overworld/rubySapphireDetails.js";
import { scrapeEditionArt } from "./overworld/editionArt.js";
import { scrapeEvolutionAssets } from "./evolution/scrapeEvolution.js";
import { scrapeTradeAssets } from "./trade/scrapeTrade.js";
import { scrapeShopAssets } from "./shop/scrapeShop.js";
import { scrapePcAssets } from "./pc/scrapePc.js";
import { scrapeSlotMachineAssets } from "./slots/scrapeSlots.js";
import { scrapeTeachyTvAssets } from "./teachy/scrapeTeachyTv.js";
import { scrapeDiplomaAssets } from "./diploma/scrapeDiploma.js";
import { scrapeMysteryGiftAssets } from "./mysteryGift/scrapeMysteryGift.js";
import { scrapeMailAssets } from "./mail/scrapeMail.js";
import { scrapeEggAssets } from "./egg/scrapeEgg.js";
import { scrapeHallOfFameAssets } from "./hall-of-fame/scrapeHallOfFame.js";
import { scrapePokedexAssets } from "./pokedex/scrapePokedex.js";
import { scrapeRegionMapAssets } from "./regionMap/scrapeRegionMap.js";
import { scrapeTrainerTower } from "./trainerTower/scrapeTrainerTower.js";
import { scrapeHoennFrontier } from "./hoenn/frontier.js";
import { scrapeHoennScreens } from "./hoenn/screens.js";
import { scrapeBelial } from "./belial/scrapeBelial.js";
import { syncTrainerTranslations } from "./trainers/translations.js";

const GEN3_NATIONAL_DEX: [number, number] = [1, 386];

function parseRange(value: string | undefined): [number, number] {
  if (!value) return GEN3_NATIONAL_DEX;
  const [start, end = start] = value.split("-").map(Number);
  if (!start || !end || start < 1 || end > 386 || start > end) {
    throw new Error(`--range inválido: ${value} (use algo como 1-151)`);
  }
  return [start, end];
}

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      range: { type: "string" },
      concurrency: { type: "string", default: "16" },
      force: { type: "boolean", default: false },
      "decomp-ref": { type: "string", default: "master" },
      "no-animated": { type: "boolean", default: false },
      merge: { type: "string" },
    },
  });

  const [task, area] = positionals;
  const api = new PokeApiClient({ cacheDir: path.join(paths.cache, "pokeapi"), concurrency: 8 });

  const runSprites = async () => {
    const started = Date.now();
    const manifest = await scrapeSprites(api, {
      dexRange: parseRange(values.range),
      concurrency: Number(values.concurrency),
      force: values.force,
      animated: !values["no-animated"],
    });
    const forms = manifest.pokemon.reduce((sum, p) => sum + p.forms.length, 0);
    console.log(
      `Manifesto: ${manifest.pokemon.length} espécies, ${forms} formas -> ${path.relative(paths.root, paths.spriteManifest)} (${((Date.now() - started) / 1000).toFixed(1)}s)`,
    );
  };
  const runData = async () => {
    await scrapeGameData(api, { decompRef: values["decomp-ref"] });
  };

  switch (task) {
    case "sprites":
      await runSprites();
      break;
    case "data":
      await runData();
      break;
    case "battle":
      await scrapeBattleAssets();
      break;
    case "battle-anim":
      await scrapeBattleAnims();
      break;
    case "battle-scene":
      console.log(`Total: ${(await scrapeBattleSceneAssets()).total} imagens -> assets/battle, manifesto data/generated/battle-assets.json`);
      break;
    case "bag":
      console.log(`Total: ${await scrapeAllBagAssets()} imagens -> assets/bag, manifesto data/generated/bag-assets.json`);
      break;
    case "party":
      console.log(`Total: ${await scrapeAllPartyAssets()} imagens -> assets/party, manifesto data/generated/party-assets.json`);
      break;
    case "clock":
      await scrapeClockAssets();
      break;
    case "trainer-card":
      await scrapeTrainerCardAssets();
      break;
    case "summary":
      await scrapeSummaryAssets();
      await scrapeEvolutionAssets();
      break;
    case "evolution":
      await scrapeEvolutionAssets();
      break;
    case "trade":
      await scrapeTradeAssets();
      break;
    case "shop":
      await scrapeShopAssets();
      await scrapePcAssets();
      break;
    case "pc":
      await scrapePcAssets();
      break;
    case "slots":
      await scrapeSlotMachineAssets();
      break;
    case "teachy-tv":
      await scrapeTeachyTvAssets();
      break;
    case "egg":
      await scrapeEggAssets();
      break;
    case "diploma":
      await scrapeDiplomaAssets();
      break;
    case "mystery-gift":
      await scrapeMysteryGiftAssets();
      break;
    case "mail":
      await scrapeMailAssets();
      break;
    case "hall-of-fame":
      await scrapeHallOfFameAssets();
      break;
    case "pokedex":
      await scrapePokedexAssets();
      break;
    case "region-map":
      await scrapeRegionMapAssets();
      break;
    case "belial":
      await scrapeBelial();
      break;
    case "trainer-tower":
      await scrapeTrainerTower();
      break;
    case "overworld":
      await scrapeOverworld();
      break;
    case "editions":
      await scrapeEditions();
      break;
    case "edition-art":
      await scrapeEditionArt();
      break;
    case "ruby-sapphire":
      await scrapeRubySapphire();
      break;
    case "ruby-sapphire-details":
      await scrapeRubySapphireDetails();
      break;
    case "overworld-hoenn":
      await scrapeOverworld("hoenn");
      break;
    case "fame-checker":
      await scrapeFameChecker();
      break;
    case "help":
      await scrapeHelpSystem();
      break;
    case "pokemon-jump":
      await scrapePokemonJumpAssets();
      break;
    case "berry-crush":
      await scrapeBerryCrushAssets();
      break;
    case "dodrio":
      await scrapeDodrioAssets();
      break;
    case "union-room":
      await scrapeUnionRoomAssets();
      break;
    case "hoenn-frontier":
      await scrapeHoennFrontier();
      break;
    case "hoenn-screens":
      await scrapeHoennScreens(area);
      break;
    case "trainers":
      await syncTrainerTranslations(await scrapeTrainers(), values.merge ? { merge: values.merge } : {});
      break;
    case "assets":
      await runSprites();
      await scrapeBattleAssets();
      await scrapeBattleAnims();
      await scrapeClockAssets();
      await scrapeTrainerCardAssets();
      await scrapeSummaryAssets();
      await scrapeEvolutionAssets();
      break;
    case "all":
      await runData();
      await runSprites();
      await scrapeBattleAssets();
      await scrapeBattleAnims();
      await scrapeClockAssets();
      await scrapeTrainerCardAssets();
      await scrapeSummaryAssets();
      await scrapeEvolutionAssets();
      await scrapeTradeAssets();
      await scrapeShopAssets();
      await scrapeSlotMachineAssets();
      await scrapeTeachyTvAssets();
      await scrapeDiplomaAssets();
      await scrapeMysteryGiftAssets();
      await scrapeMailAssets();
      await scrapeHallOfFameAssets();
      await scrapePokedexAssets();
      await scrapeRegionMapAssets();
      await scrapeFameChecker();
      await scrapeHelpSystem();
      await scrapePokemonJumpAssets();
      await scrapeBerryCrushAssets();
      await scrapeDodrioAssets();
      await scrapeUnionRoomAssets();
      await syncTrainerTranslations(await scrapeTrainers());
      break;
    default:
      console.error(
        "Uso: tsx tools/scraper/cli.ts <assets|sprites|data|battle|battle-anim|battle-scene|bag|party|clock|trainer-card|summary|evolution|trade|shop|pc|slots|teachy-tv|diploma|mystery-gift|mail|egg|hall-of-fame|pokedex|region-map|trainer-tower|belial|trainers|fame-checker|help|pokemon-jump|berry-crush|dodrio|union-room|hoenn-frontier|hoenn-screens [área]|all> [--range 1-151] [--force] [--concurrency 16] [--no-animated] [--decomp-ref master] [--merge traducoes.json]",
      );
      process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
