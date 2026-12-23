/** Personagens do mapa que viram app emoji com o próprio sprite (os Pokémon do mapa usam o emoji do Pokémon). */
export const NPC_EMOJI_GFX = [
  "AGATHA", "BALDING_MAN", "BEAUTY", "BIKER", "BILL", "BLACK_BELT", "BLAINE", "BLUE", "BOY", "BROCK", "BRUNO", "BUG_CATCHER",
  "CABLE_CLUB_RECEPTIONIST", "CAMPER", "CAPTAIN", "CELIO", "CHANNELER", "CHEF", "CLERK", "COOLTRAINER_F", "COOLTRAINER_M", "CRUSH_GIRL",
  "DAISY", "ERIKA", "FAT_MAN", "FISHER", "GBA_KID", "GENTLEMAN", "GIOVANNI", "GREEN_NORMAL", "GYM_GUY", "HIKER", "KOGA", "LANCE", "LASS",
  "LITTLE_BOY", "LITTLE_GIRL", "LORELEI", "LT_SURGE", "MAN", "MG_DELIVERYMAN", "MISTY", "MOM", "MR_FUJI", "NURSE", "OLD_MAN_1", "OLD_MAN_2",
  "OLD_MAN_LYING_DOWN", "OLD_WOMAN", "PICNICKER", "POKE_MANIAC", "POLICEMAN", "PROF_OAK", "RED_NORMAL", "ROCKER", "ROCKET_F", "ROCKET_M",
  "SABRINA", "SAILOR", "SCIENTIST", "SWIMMER_F_LAND", "SWIMMER_F_WATER", "SWIMMER_M_LAND", "SWIMMER_M_WATER", "TEACHY_TV_HOST",
  "TRAINER_TOWER_DUDE", "TUBER_F", "TUBER_M_WATER", "UNION_ROOM_RECEPTIONIST", "WOMAN_1", "WOMAN_2", "WOMAN_3", "WORKER_F", "WORKER_M", "YOUNGSTER",
].map((name) => "OBJ_EVENT_GFX_" + name);

const NPC_SET = new Set(NPC_EMOJI_GFX);

/** "OBJ_EVENT_GFX_PROF_OAK" -> "npc_prof_oak" (nome do app emoji). */
export const npcEmojiName = (gfx: string) => "npc_" + gfx.replace(/^OBJ_EVENT_GFX_/, "").toLowerCase();
export const placeEmojiName = (place: string) => "place_" + place;

/** Emoji de um personagem: o sprite dele como app emoji, ou o emoji comum se o app ainda não tiver. */
export function npcEmoji(gfx: string, fallback: string): string {
  if (!NPC_SET.has(gfx) || fallback.includes(":")) return fallback;
  return "npc:" + gfx.replace(/^OBJ_EVENT_GFX_/, "").toLowerCase() + ":" + fallback;
}

/**
 * Sprite do mapa de cada imagem de treinador (o gráfico que os objetos do pokefirered usam para essa classe), para o emoji
 * do treinador no registro da batalha. As que não estão aqui usam o próprio nome ("leader-brock" -> BROCK).
 */
const TRAINER_PIC_GFX: Record<string, string> = {
  "collector-belial": "TRAINER_TOWER_DUDE", "aroma-lady": "WOMAN_2", "bird-keeper": "ROCKER", burglar: "POKE_MANIAC", "cool-couple": "COOLTRAINER_M", "cool-trainer-f": "COOLTRAINER_F",
  "cool-trainer-m": "COOLTRAINER_M", "crush-kin": "BLACK_BELT", "cue-ball": "BIKER", engineer: "BALDING_MAN", fisherman: "FISHER", gamer: "OLD_MAN_1",
  juggler: "ROCKER", lady: "WOMAN_2", painter: "LASS", "pokemon-breeder": "WOMAN_2", "pokemon-ranger-f": "PICNICKER", "pokemon-ranger-m": "CAMPER",
  "psychic-f": "WOMAN_1", "psychic-m": "BOY", "rocket-grunt-f": "ROCKET_F", "rocket-grunt-m": "ROCKET_M", "ruin-maniac": "HIKER",
  "sis-and-bro": "SWIMMER_F_WATER", "super-nerd": "SCIENTIST", "swimmer-f": "SWIMMER_F_WATER", "swimmer-m": "SWIMMER_M_WATER", tamer: "MAN",
  "tuber-m": "TUBER_M_WATER", twins: "LITTLE_GIRL", "young-couple": "BEAUTY", "rival-early": "BLUE", "rival-late": "BLUE", "champion-rival": "BLUE",
  "professor-oak": "PROF_OAK", pokemaniac: "POKE_MANIAC", red: "RED_NORMAL", leaf: "GREEN_NORMAL",
};

/** Nome do app emoji do treinador pela imagem de batalha ("leader-brock" -> "npc_brock"), se o sprite dele virou emoji. */
export function trainerEmojiName(pic: string | null | undefined): string | undefined {
  if (!pic) return undefined;
  const gfx = "OBJ_EVENT_GFX_" + (TRAINER_PIC_GFX[pic] ?? pic.replace(/^(leader|elite-four)-/, "").toUpperCase().replace(/-/g, "_"));
  return NPC_SET.has(gfx) ? npcEmojiName(gfx) : undefined;
}

/** As 8 insígnias de Kanto viram app emoji ("badge_1" é a Boulder Badge). */
export const BADGE_COUNT = 8;
export const badgeEmojiName = (badge: number) => "badge_" + badge;

/** Prédios recortados do mapa: mapa de exemplo, a porta e a caixa em blocos [esquerda, topo, direita, base] em volta dela. */
export const PLACE_EMOJIS = {
  pokecenter: { fallback: "🏥", sprite: { map: "MAP_VIRIDIAN_CITY", door: "MAP_VIRIDIAN_CITY_POKEMON_CENTER_1F", box: [-3, -4, 3, 1] } },
  mart: { fallback: "🏪", sprite: { map: "MAP_VIRIDIAN_CITY", door: "MAP_VIRIDIAN_CITY_MART", box: [-3, -4, 2, 1] } },
  gym: { fallback: "🏟️", sprite: { map: "MAP_VIRIDIAN_CITY", door: "MAP_VIRIDIAN_CITY_GYM", box: [-5, -5, 3, 1] } },
  house: { fallback: "🏠", sprite: { map: "MAP_PALLET_TOWN", door: "MAP_PALLET_TOWN_PLAYERS_HOUSE_1F", box: [-3, -4, 3, 1] } },
  lab: { fallback: "🔬", sprite: { map: "MAP_PALLET_TOWN", door: "MAP_PALLET_TOWN_PROFESSOR_OAKS_LAB", box: [-4, -5, 4, 1] } },
  deptstore: { fallback: "🏬" },
  museum: { fallback: "🏛️" },
  tower: { fallback: "🗼" },
  gamecorner: { fallback: "🎰" },
  silph: { fallback: "🏢" },
  cave: { fallback: "⛰️" },
} as const satisfies Record<string, { fallback: string; sprite?: { map: string; door: string; box: readonly [number, number, number, number] } }>;

export type Place = keyof typeof PLACE_EMOJIS;

const PLACE_PATTERNS: [RegExp, Place][] = [
  [/POKEMON_CENTER_[12]F$/, "pokecenter"],
  [/DEPARTMENT_STORE_1F$/, "deptstore"],
  [/_MART$/, "mart"],
  [/_GYM$/, "gym"],
  [/GAME_CORNER$/, "gamecorner"],
  [/PROFESSOR_OAKS_LAB$|POKEMON_LAB_ENTRANCE$/, "lab"],
  [/MUSEUM_1F$/, "museum"],
  [/POKEMON_TOWER_1F$/, "tower"],
  [/SILPH_CO_1F$/, "silph"],
  [/_HOUSE(_?\d+)?(_[12]F)?$|_COTTAGE$|_CONDOMINIUMS_1F$/, "house"],
];

/** Que tipo de lugar é um mapa (para o emoji da porta). Cavernas vêm pelo tipo do mapa. */
export function placeOf(mapId: string, mapType?: string): Place | undefined {
  for (const [pattern, place] of PLACE_PATTERNS) if (pattern.test(mapId)) return place;
  if (mapType === "MAP_TYPE_UNDERGROUND") return "cave";
  return undefined;
}

export function placeEmoji(place: Place): string {
  return "place:" + place + ":" + PLACE_EMOJIS[place].fallback;
}
