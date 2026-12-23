import type { DecompSource } from "../decomp/source.js";

/** Um tileset animado: os `count` tiles a partir de `start` trocam de desenho a cada `period` quadros (veja OverworldTileAnims). */
export interface TilesetAnim {
  dir: string;
  start: number;
  count: number;
  period: number;
  phase: number;
  /** Os arquivos na ordem em que aparecem (sem o .png). */
  sequence: (number | string)[];
}

// include/fieldmap.h
const SECONDARY = 512;
const EIGHT = [0, 1, 2, 3, 4, 5, 6, 7];
const secondary = (name: string) => "data/tilesets/secondary/" + name + "/anim/";
const general = "data/tilesets/primary/general/anim/";

/** QueueAnimTiles_Mauville_Flowers: 12 passos abrindo e fechando a flor, depois 20 balançando, com cada canteiro um passo atrás. */
const FLOWER_OPENS = [0, 0, 1, 2, 3, 3, 3, 3, 3, 3, 2, 1];
const FLOWER_SWAYS = [0, 0, 4, 4];
const mauvilleFlower = (bed: number) =>
  Array.from({ length: 32 }, (_, step) => {
    const at = (step - bed) & 0xffff;
    return at < FLOWER_OPENS.length ? FLOWER_OPENS[at]! : FLOWER_SWAYS[at % FLOWER_SWAYS.length]!;
  });
/** Os desenhos em oito canteiros, cada um um quadro depois do outro e um passo atrás (Rustboro, Ever Grande). */
const staggered = (dir: string, start: number): TilesetAnim[] => EIGHT.map((bed) => ({ dir, start: start + bed * 4, count: 4, period: 8, phase: bed, sequence: EIGHT.map((step) => (step - bed + 8) % 8) }));

/** src/tileset_anims.c do Emerald (o chão do Battle Dome só troca a paleta e fica parado). */
export const EMERALD_TILESET_ANIMS: Record<string, TilesetAnim[]> = {
  InitTilesetAnim_General: [
    { dir: general + "flower", start: 508, count: 4, period: 16, phase: 0, sequence: [0, 1, 0, 2] },
    { dir: general + "water", start: 432, count: 30, period: 16, phase: 1, sequence: EIGHT },
    { dir: general + "sand_water_edge", start: 464, count: 10, period: 16, phase: 2, sequence: [0, 1, 2, 3, 4, 5, 6, 0] },
    { dir: general + "waterfall", start: 496, count: 6, period: 16, phase: 3, sequence: [0, 1, 2, 3] },
    { dir: general + "land_water_edge", start: 480, count: 10, period: 16, phase: 4, sequence: [0, 1, 2, 3] },
  ],
  InitTilesetAnim_Building: [{ dir: "data/tilesets/primary/building/anim/tv_turned_on", start: 496, count: 4, period: 8, phase: 0, sequence: [0, 1] }],
  InitTilesetAnim_Rustboro: [...staggered(secondary("rustboro") + "windy_water", SECONDARY + 128), { dir: secondary("rustboro") + "fountain", start: SECONDARY + 448, count: 4, period: 8, phase: 0, sequence: [0, 1] }],
  InitTilesetAnim_Dewford: [{ dir: secondary("dewford") + "flag", start: SECONDARY + 170, count: 6, period: 8, phase: 0, sequence: [0, 1, 2, 3] }],
  InitTilesetAnim_Slateport: [{ dir: secondary("slateport") + "balloons", start: SECONDARY + 224, count: 4, period: 16, phase: 0, sequence: [0, 1, 2, 3] }],
  InitTilesetAnim_Mauville: EIGHT.flatMap((bed) => [
    { dir: secondary("mauville") + "flower_1", start: SECONDARY + 96 + bed * 4, count: 4, period: 8, phase: bed, sequence: mauvilleFlower(bed) },
    { dir: secondary("mauville") + "flower_2", start: SECONDARY + 128 + bed * 4, count: 4, period: 8, phase: bed, sequence: mauvilleFlower(bed) },
  ]),
  InitTilesetAnim_Lavaridge: [
    { dir: secondary("lavaridge") + "steam", start: SECONDARY + 288, count: 4, period: 16, phase: 0, sequence: [0, 1, 2, 3] },
    { dir: secondary("lavaridge") + "steam", start: SECONDARY + 292, count: 4, period: 16, phase: 0, sequence: [2, 3, 0, 1] },
    { dir: secondary("cave") + "lava", start: SECONDARY + 160, count: 4, period: 16, phase: 1, sequence: [0, 1, 2, 3] },
  ],
  InitTilesetAnim_EverGrande: staggered(secondary("ever_grande") + "flowers", SECONDARY + 224),
  InitTilesetAnim_Pacifidlog: [
    { dir: secondary("pacifidlog") + "log_bridges", start: SECONDARY + 464, count: 30, period: 16, phase: 0, sequence: [0, 1, 2, 1] },
    { dir: secondary("pacifidlog") + "water_currents", start: SECONDARY + 496, count: 8, period: 16, phase: 1, sequence: EIGHT },
  ],
  // o quadro junta a metade do Kyogre e a do Groudon (INCBIN com os dois arquivos), 48 tiles cada
  InitTilesetAnim_Sootopolis: [
    { dir: secondary("sootopolis") + "stormy_water", start: SECONDARY + 240, count: 48, period: 16, phase: 0, sequence: EIGHT.map((frame) => frame + "_kyogre") },
    { dir: secondary("sootopolis") + "stormy_water", start: SECONDARY + 288, count: 48, period: 16, phase: 0, sequence: EIGHT.map((frame) => frame + "_groudon") },
  ],
  InitTilesetAnim_Underwater: [{ dir: secondary("underwater") + "seaweed", start: SECONDARY + 496, count: 4, period: 16, phase: 0, sequence: [0, 1, 2, 3] }],
  InitTilesetAnim_Cave: [{ dir: secondary("cave") + "lava", start: SECONDARY + 416, count: 4, period: 16, phase: 1, sequence: [0, 1, 2, 3] }],
  InitTilesetAnim_BattleFrontierOutsideWest: [{ dir: secondary("battle_frontier_outside_west") + "flag", start: SECONDARY + 218, count: 6, period: 8, phase: 0, sequence: [0, 1, 2, 3] }],
  InitTilesetAnim_BattleFrontierOutsideEast: [{ dir: secondary("battle_frontier_outside_east") + "flag", start: SECONDARY + 218, count: 6, period: 8, phase: 0, sequence: [0, 1, 2, 3] }],
  InitTilesetAnim_MauvilleGym: [{ dir: secondary("mauville_gym") + "electric_gates", start: SECONDARY + 144, count: 16, period: 2, phase: 0, sequence: [0, 1] }],
  InitTilesetAnim_SootopolisGym: [
    { dir: secondary("sootopolis_gym") + "side_waterfall", start: SECONDARY + 496, count: 12, period: 8, phase: 0, sequence: [0, 1, 2] },
    { dir: secondary("sootopolis_gym") + "front_waterfall", start: SECONDARY + 464, count: 20, period: 8, phase: 0, sequence: [0, 1, 2] },
  ],
  InitTilesetAnim_EliteFour: [
    { dir: secondary("elite_four") + "floor_light", start: SECONDARY + 480, count: 4, period: 64, phase: 1, sequence: [0, 1] },
    { dir: secondary("elite_four") + "wall_lights", start: SECONDARY + 504, count: 1, period: 8, phase: 1, sequence: [0, 1, 2, 3] },
  ],
  InitTilesetAnim_BikeShop: [{ dir: secondary("bike_shop") + "blinking_lights", start: SECONDARY + 496, count: 9, period: 4, phase: 0, sequence: [0, 1] }],
  InitTilesetAnim_BattlePyramid: [
    { dir: secondary("battle_pyramid") + "torch", start: SECONDARY + 151, count: 8, period: 8, phase: 0, sequence: [0, 1, 2] },
    { dir: secondary("battle_pyramid") + "statue_shadow", start: SECONDARY + 135, count: 8, period: 8, phase: 0, sequence: [0, 1, 2] },
  ],
};

/** Os valores de um enum do C, na ordem (metatile_behaviors.h e os headers de constantes do Emerald). */
export function enumValues(source: string): Record<string, number> {
  const values: Record<string, number> = {};
  for (const block of source.replace(/\/\/.*|\/\*[\s\S]*?\*\//g, "").matchAll(/\benum\b[^{;]*\{([^}]*)\}/g)) {
    let next = 0;
    for (const entry of block[1]!.split(",")) {
      const match = /^\s*([A-Z]\w*)\s*(?:=\s*([\s\S]+?))?\s*$/.exec(entry);
      if (!match) continue;
      if (match[2] !== undefined) next = /^(0x[0-9a-fA-F]+|\d+)$/.test(match[2]) ? Number(match[2]) : (values[match[2]] ?? NaN);
      if (Number.isFinite(next)) values[match[1]!] = next;
      next++;
    }
  }
  return values;
}

/**
 * sTileBitAttributes (metatile_behavior.c): no Emerald quem diz se o bloco tem Pokémon é o comportamento, e não o
 * atributo do bloco: 1 = mato, caverna e areia (IsLandWildEncounter), 2 = água (IsWaterWildEncounter).
 */
export async function behaviorEncounters(source: DecompSource, behaviors: Record<string, number>): Promise<Map<number, number>> {
  const encounters = new Map<number, number>();
  for (const match of (await source.read("src/metatile_behavior.c")).matchAll(/\[(MB_\w+)\]\s*=\s*([\w |]+),/g)) {
    if (match[2]!.includes("TILE_FLAG_HAS_ENCOUNTERS")) encounters.set(behaviors[match[1]!]!, match[2]!.includes("TILE_FLAG_SURFABLE") ? 2 : 1);
  }
  return encounters;
}

/** Os blocos que o código C troca (field_tasks.c, field_specials.c, field_special_scene.c, braille_puzzles.c), mapa por mapa. */
const SEALED_CHAMBER_DOOR = ["METATILE_Cave_SealedChamberEntrance_TopLeft", "METATILE_Cave_SealedChamberEntrance_TopMid", "METATILE_Cave_SealedChamberEntrance_TopRight", "METATILE_Cave_SealedChamberEntrance_BottomLeft", "METATILE_Cave_SealedChamberEntrance_BottomMid", "METATILE_Cave_SealedChamberEntrance_BottomRight"];
const CRACKED_FLOOR = ["METATILE_Cave_CrackedFloor_Hole"];
const SKY_PILLAR_FLOOR = ["METATILE_Pacifidlog_SkyPillar_CrackedFloor_Hole"];
/** Route110_TrickHousePuzzle_EventScript_Door: a escada atrás da porta trancada, num script chamado pelo bloco e não pelo mapa. */
const TRICK_HOUSE_STAIRS = Object.fromEntries([2, 3, 4, 5, 6, 7, 8].map((puzzle) => ["Route110_TrickHousePuzzle" + puzzle, ["METATILE_TrickHousePuzzle_Stairs_Down"]]));

export const EMERALD_CODE_METATILES: Record<string, string[]> = {
  ...TRICK_HOUSE_STAIRS,
  InsideOfTruck: ["METATILE_InsideOfTruck_ExitLight_Top", "METATILE_InsideOfTruck_ExitLight_Mid", "METATILE_InsideOfTruck_ExitLight_Bottom", "METATILE_InsideOfTruck_DoorClosedFloor_Top", "METATILE_InsideOfTruck_DoorClosedFloor_Mid", "METATILE_InsideOfTruck_DoorClosedFloor_Bottom"],
  GraniteCave_B1F: CRACKED_FLOOR,
  MirageTower_2F: CRACKED_FLOOR,
  MirageTower_3F: CRACKED_FLOOR,
  SkyPillar_2F: SKY_PILLAR_FLOOR,
  SkyPillar_4F: SKY_PILLAR_FLOOR,
  SootopolisCity_Gym_1F: ["METATILE_SootopolisGym_Ice_Cracked", "METATILE_SootopolisGym_Ice_Broken"],
  Route113: ["METATILE_Fallarbor_NormalGrass"],
  JaggedPass: ["METATILE_Lavaridge_NormalGrass"],
  SealedChamber_OuterRoom: SEALED_CHAMBER_DOOR,
  DesertRuins: SEALED_CHAMBER_DOOR,
  AncientTomb: SEALED_CHAMBER_DOOR,
  IslandCave: SEALED_CHAMBER_DOOR,
  PetalburgCity_Gym: ["METATILE_PetalburgGym_SlidingDoor_Frame4", "METATILE_PetalburgGym_SlidingDoor_Frame4+8"],
  MauvilleCity_Gym: ["METATILE_MauvilleGym_FloorTile", "METATILE_MauvilleGym_GreenBeamH1_Off", "METATILE_MauvilleGym_GreenBeamH1_On", "METATILE_MauvilleGym_GreenBeamH2_Off", "METATILE_MauvilleGym_GreenBeamH2_On", "METATILE_MauvilleGym_GreenBeamH3_Off", "METATILE_MauvilleGym_GreenBeamH3_On", "METATILE_MauvilleGym_GreenBeamH4_Off", "METATILE_MauvilleGym_GreenBeamH4_On", "METATILE_MauvilleGym_GreenBeamV1_On", "METATILE_MauvilleGym_GreenBeamV2_On", "METATILE_MauvilleGym_PoleBottom_Off", "METATILE_MauvilleGym_PoleBottom_On", "METATILE_MauvilleGym_PoleTop_Off", "METATILE_MauvilleGym_PoleTop_On", "METATILE_MauvilleGym_PressedSwitch", "METATILE_MauvilleGym_RaisedSwitch", "METATILE_MauvilleGym_RedBeamH1_Off", "METATILE_MauvilleGym_RedBeamH1_On", "METATILE_MauvilleGym_RedBeamH2_Off", "METATILE_MauvilleGym_RedBeamH2_On", "METATILE_MauvilleGym_RedBeamH3_Off", "METATILE_MauvilleGym_RedBeamH3_On", "METATILE_MauvilleGym_RedBeamH4_Off", "METATILE_MauvilleGym_RedBeamH4_On", "METATILE_MauvilleGym_RedBeamV1_On", "METATILE_MauvilleGym_RedBeamV2_On"],
};
