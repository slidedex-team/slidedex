import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { paths } from "../../src/shared/paths.js";
import { SpriteRepository } from "../../src/modules/sprites/SpriteRepository.js";
import { renderTrainerCard, trainerCardStars, trainerCardStickerLevel, type TrainerCardInput } from "../../src/modules/trainer-card-render/index.js";

// Gera Cartões de Treinador em .cache/trainer-card-samples para conferência visual.
const OUT = path.join(paths.cache, "trainer-card-samples");
const sprites = await SpriteRepository.load();

function icon(species: number): string | null {
  const ref = sprites.find(String(species));
  return (ref && sprites.iconPath(ref)) ?? null;
}

const ALL_BADGES = Array<boolean>(8).fill(true);

const frlgFull: TrainerCardInput = {
  versionGroup: "firered-leafgreen",
  side: "front",
  gender: "female",
  name: "LEAF",
  trainerId: 44113,
  money: 945550,
  pokedex: 386,
  playTime: { hours: 386, minutes: 0 },
  stars: trainerCardStars({ versionGroup: "firered-leafgreen", hallOfFame: true, pokedexComplete: true, nationalDexComplete: true, berriesPicked: 250, jumpsInRow: 210 }),
  badges: ALL_BADGES,
  back: {
    hallOfFameDebut: { hours: 45, minutes: 0, seconds: 0 },
    linkBattles: { wins: 100, losses: 0 },
    trades: 55,
    unionRoom: 55,
    berryCrush: 55,
    icons: [6, 3, 26, 22, 136, 197].map(icon),
    stickers: [trainerCardStickerLevel("hall-of-fame", 210), trainerCardStickerLevel("eggs", 120), trainerCardStickerLevel("link-wins", 100)],
  },
};

const emeraldFull: TrainerCardInput = {
  versionGroup: "emerald",
  side: "front",
  gender: "male",
  name: "BRENDAN",
  trainerId: 12345,
  money: 123456,
  pokedex: 202,
  playTime: { hours: 104, minutes: 7 },
  stars: trainerCardStars({ versionGroup: "emerald", hallOfFame: true, pokedexComplete: true, museumPaintings: 5, frontierGoldSymbols: false }),
  badges: [true, true, true, true, true, false, true, false],
  back: {
    hallOfFameDebut: { hours: 32, minutes: 5, seconds: 9 },
    linkBattles: { wins: 12, losses: 3 },
    trades: 8,
    pokeblocks: 42,
    contests: 7,
    battlePoints: 1520,
  },
};

export const SAMPLES: Record<string, TrainerCardInput> = {
  "frlg-boy-0-stars-no-pokedex": {
    versionGroup: "firered-leafgreen",
    side: "front",
    gender: "male",
    name: "RED",
    trainerId: 45550,
    money: 3000,
    pokedex: null,
    playTime: { hours: 0, minutes: 0 },
    stars: 0,
    badges: Array<boolean>(8).fill(false),
  },
  "frlg-boy-0-stars-back": { versionGroup: "firered-leafgreen", side: "back", gender: "male", name: "RED", trainerId: 45550, money: 3000, pokedex: null, playTime: { hours: 0, minutes: 0 }, stars: 0, badges: [] },
  "frlg-girl-4-stars-front": frlgFull,
  "frlg-girl-4-stars-back": { ...frlgFull, side: "back" },
  "frlg-boy-2-stars-back-pink": {
    ...frlgFull,
    side: "back",
    gender: "male",
    name: "RED",
    stars: 2,
    back: { hallOfFameDebut: { hours: 45, minutes: 0, seconds: 0 }, linkBattles: { wins: 3, losses: 0 }, trades: 45, unionRoom: 10, icons: [6, 3, 26].map(icon), iconTint: "pink" },
  },
  "frlg-girl-3-stars-link": { ...frlgFull, stars: 3, link: { profile: ["I AM A", "", "POKéMON", "FRIEND"] } },
  "emerald-boy-front": emeraldFull,
  "emerald-boy-back": { ...emeraldFull, side: "back" },
  "emerald-girl-0-stars-front": { ...emeraldFull, gender: "female", name: "MAY", stars: 0, pokedex: null, money: 3000, playTime: { hours: 0, minutes: 12 }, badges: [] },
  "emerald-girl-4-stars-back": { ...emeraldFull, gender: "female", name: "MAY", side: "back", stars: 4 },
};

await mkdir(OUT, { recursive: true });
for (const [name, sample] of Object.entries(SAMPLES)) {
  const started = performance.now();
  const png = await renderTrainerCard(sample, { scale: 2 });
  await writeFile(path.join(OUT, `${name}.png`), png);
  console.log(`${name}: ${png.length} bytes em ${(performance.now() - started).toFixed(1)} ms`);
}
