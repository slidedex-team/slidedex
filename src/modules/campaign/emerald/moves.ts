import { mapEntry } from "../engine.js";
import { runSilently, setFlag, snapshot, type ScriptHost } from "../script.js";
import type { CampaignState, FieldMove } from "../state.js";

/** Os golpes de campo do Emerald: a insígnia de cada um (party_menu.c) e as tumbas dos Regis (braille_puzzles.c). */
export const HOENN_FIELD_MOVE_BADGES: Record<FieldMove, string | null> = {
  cut: "FLAG_BADGE01_GET",
  flash: "FLAG_BADGE02_GET",
  "rock-smash": "FLAG_BADGE03_GET",
  strength: "FLAG_BADGE04_GET",
  surf: "FLAG_BADGE05_GET",
  fly: "FLAG_BADGE06_GET",
  dive: "FLAG_BADGE07_GET",
  waterfall: "FLAG_BADGE08_GET",
  teleport: null,
  dig: null,
  "secret-power": null,
  "sweet-scent": null,
};

/** Onde o jogador fica de pé, o golpe que abre a passagem, a flag e o canto de cima da porta que aparece. */
interface Tomb {
  move: FieldMove;
  flag: string;
  map: string;
  from: readonly [x: number, y: number][];
  door: readonly [x: number, y: number];
}

const TOMBS: readonly Tomb[] = [
  { move: "dig", flag: "FLAG_SYS_BRAILLE_DIG", map: "MAP_SEALED_CHAMBER_OUTER_ROOM", from: [[9, 3], [10, 3], [11, 3]], door: [9, 1] },
  { move: "rock-smash", flag: "FLAG_SYS_REGIROCK_PUZZLE_COMPLETED", map: "MAP_DESERT_RUINS", from: [[5, 23], [6, 23], [7, 23]], door: [7, 19] },
  { move: "flash", flag: "FLAG_SYS_REGISTEEL_PUZZLE_COMPLETED", map: "MAP_ANCIENT_TOMB", from: [[8, 25]], door: [7, 19] },
];

const DOOR_PARTS = [["TopLeft", "TopMid", "TopRight"], ["BottomLeft", "BottomMid", "BottomRight"]] as const;

/** ShouldDoBrailleDigEffect, ShouldDoBrailleRegirockEffect e ShouldDoBrailleRegisteelEffect */
export function tombHere(state: CampaignState, move: FieldMove): Tomb | undefined {
  return TOMBS.find((tomb) => tomb.move === move && tomb.map === state.map && !state.flags.includes(tomb.flag) && tomb.from.some(([x, y]) => x === state.player.x && y === state.player.y));
}

/** DoBrailleDigEffect e os dos Regis: a porta aparece na parede, e só o meio de baixo dá passagem. */
export function openTomb(host: ScriptHost, tomb: Tomb): void {
  const { state } = host;
  const tiles = (state.session.tiles ??= {});
  DOOR_PARTS.forEach((row, dy) =>
    row.forEach((part, dx) => {
      tiles[tomb.door[0] + dx + "," + (tomb.door[1] + dy)] = { metatile: "METATILE_Cave_SealedChamberEntrance_" + part, collision: part === "BottomMid" ? 0 : 1 };
    }),
  );
  setFlag(state, tomb.flag);
  state.frames.push(snapshot(host, "Uma passagem se abriu na parede!"));
}

/** DoWhiteOut (overworld.c): sem a cena do Centro Pokémon, o jogador aparece no último lugar onde se curou. */
export async function hoennWhiteOut(host: ScriptHost): Promise<void> {
  const { state, world } = host;
  await runSilently(host, "EventScript_WhiteOut", mapEntry);
  // perdeu para o Kyogre ou o Groudon com a conta de passos fechada: o clima fora do normal acaba
  if (Number(state.vars.VAR_SHOULD_END_ABNORMAL_WEATHER) === 1) {
    state.vars.VAR_SHOULD_END_ABNORMAL_WEATHER = 0;
    state.vars.VAR_ABNORMAL_WEATHER_LOCATION = 0;
  }
  const home = world.healLocations.find((entry) => entry.id === state.respawn) ?? world.healLocations[0]!;
  await mapEntry.enterMap(host, home.map, home.x, home.y, "down");
}
