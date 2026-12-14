import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { paths } from "../../src/shared/paths.js";
import { SpriteRepository } from "../../src/modules/sprites/SpriteRepository.js";
import { renderPartyScreen, type PartyScreen, type PartyScreenMon } from "../../src/modules/party-render/index.js";

// Gera telas de Pokémon (equipe) em .cache/party-render-samples para conferência visual.
const OUT = path.join(paths.cache, "party-render-samples");
const sprites = await SpriteRepository.load();

function mon(species: number, name: string, level: number, gender: PartyScreenMon["gender"], hp: number, maxHp: number, extra: Partial<PartyScreenMon> = {}): PartyScreenMon {
  const ref = sprites.find(String(species));
  const icon = ref ? sprites.iconPath(ref) : undefined;
  return { species, name, level, gender, hp, maxHp, status: null, ...(icon ? { icon } : {}), ...extra };
}

const fullTeam: PartyScreenMon[] = [
  mon(6, "Charizard", 36, "male", 112, 118),
  mon(25, "Sparky", 22, "female", 40, 51, { heldItem: "light-ball" }),
  mon(131, "Lapras", 30, "female", 30, 120, { status: "paralysis" }),
  mon(143, "Snorlax", 33, "male", 8, 180, { status: "sleep", heldItem: "leftovers" }),
  mon(29, "Nidoran♀", 12, "female", 0, 37),
  mon(81, "Magnemite", 18, "genderless", 44, 44, { status: "poison", heldItem: "orange-mail" }),
];

const hoennTeam: PartyScreenMon[] = [
  mon(254, "Sceptile", 40, "male", 120, 120, { heldItem: "miracle-seed" }),
  mon(282, "Gardevoir", 38, "female", 61, 109, { status: "burn" }),
  mon(350, "Milotic", 41, "female", 20, 138, { status: "freeze" }),
  mon(330, "Flygon", 39, "male", 0, 125),
];

export const SAMPLES: Record<string, PartyScreen> = {
  "frlg-full": { versionGroup: "firered-leafgreen", party: fullTeam, cursor: 0 },
  "frlg-full-cursor-3": { versionGroup: "firered-leafgreen", party: fullTeam, cursor: 3 },
  "frlg-full-cursor-fainted": { versionGroup: "firered-leafgreen", party: fullTeam, cursor: 4 },
  "frlg-full-cancel": { versionGroup: "firered-leafgreen", party: fullTeam, cursor: "cancel" },
  "frlg-single": { versionGroup: "firered-leafgreen", party: [mon(4, "Charmander", 5, "male", 20, 20)], cursor: 0 },
  "frlg-single-fainted-lead": { versionGroup: "firered-leafgreen", party: [mon(1, "Bulbasaur", 7, "female", 0, 24), mon(16, "Pidgey", 4, "male", 15, 17, { status: "toxic" })], cursor: 1 },
  "emerald-full": { versionGroup: "emerald", party: [...hoennTeam, mon(306, "Aggron", 42, "male", 130, 131), mon(373, "Salamence", 45, "female", 50, 160, { heldItem: "dragon-fang" })], cursor: 0 },
  "emerald-partial-cursor-2": { versionGroup: "emerald", party: hoennTeam, cursor: 2 },
  "emerald-fainted-selected": { versionGroup: "emerald", party: hoennTeam, cursor: 3 },
  "emerald-single": { versionGroup: "emerald", party: [mon(258, "Mudkip", 5, "male", 21, 21)], cursor: 0 },
  "emerald-cancel": { versionGroup: "emerald", party: hoennTeam, cursor: "cancel" },
};

await mkdir(OUT, { recursive: true });
for (const [name, sample] of Object.entries(SAMPLES)) {
  const started = performance.now();
  const png = await renderPartyScreen(sample);
  await writeFile(path.join(OUT, `${name}.png`), png);
  console.log(`${name}: ${png.length} bytes em ${(performance.now() - started).toFixed(1)} ms`);
}
