import type { CampaignState } from "../campaign/state.js";
import type { World } from "../campaign/world.js";
import { helpSystem, HELP_TOPICS, type HelpTopic } from "./data.js";

/** Um HELPCONTEXT sem o prefixo (OVERWORLD, WILD_BATTLE, BAG...). */
export type HelpContext = string;

/** O que o jogo confere para mostrar cada item (flags, a Town Map na mochila, quantos de Kanto já capturou). */
export interface HelpProgress {
  flags: ReadonlySet<string>;
  townMap: boolean;
  kantoCaught: number;
}

export function progressOf(state: CampaignState | undefined, bag: Record<string, number> = {}, kantoCaught = 0): HelpProgress {
  return { flags: new Set(state?.flags ?? []), townMap: (bag["town-map"] ?? 0) > 0, kantoCaught };
}

/** IsMapTypeIndoors (overworld.c): MAP_TYPE_INDOOR e MAP_TYPE_SECRET_BASE. */
function indoors(type: string | undefined): boolean {
  return type === "MAP_TYPE_INDOOR" || type === "MAP_TYPE_SECRET_BASE";
}

/** IsInDungeonMap: os mapas de sDungeonMaps; as câmaras de Tanoby só com FLAG_SYS_UNLOCKED_TANOBY_RUINS. */
function inDungeon(map: string, flags: ReadonlySet<string>): boolean {
  if (!helpSystem().data.maps.dungeon.includes(map)) return false;
  return !map.startsWith("MAP_SEVEN_ISLAND_TANOBY_RUINS_") || flags.has("FLAG_SYS_UNLOCKED_TANOBY_RUINS");
}

/** SetHelpContextForMap (help_system.c): surfando, caverna/floresta, dentro (casa, laboratório, Centro, Mart, Ginásio) ou fora. */
export function mapHelpContext(state: CampaignState, world: World): HelpContext {
  const { maps } = helpSystem().data;
  const flags = new Set(state.flags);
  if (state.surfing) return "SURFING";
  if (inDungeon(state.map, flags)) return "DUNGEON";
  if (indoors(world.maps[state.map]?.type)) {
    if (state.map === "MAP_PALLET_TOWN_PLAYERS_HOUSE_1F" || state.map === "MAP_PALLET_TOWN_PLAYERS_HOUSE_2F") return "PLAYERS_HOUSE";
    if (state.map === "MAP_PALLET_TOWN_PROFESSOR_OAKS_LAB") return "OAKS_LAB";
    if (maps.pokeCenter.includes(state.map)) return "POKECENTER";
    if (maps.mart.includes(state.map)) return "MART";
    if (maps.gym.includes(state.map)) return "GYM";
    return "INDOORS";
  }
  return "OVERWORLD";
}

/** A tela do .jogar: o PC (player_pc.c e pokemon_storage_system: HELPCONTEXT_PC, HELPCONTEXT_BEDROOM_PC) ou o mapa. */
export function screenHelpContext(state: CampaignState, world: World): HelpContext {
  const pause = state.script?.pause;
  if (pause?.kind === "pc") return pause.where === "bedroom" ? "BEDROOM_PC" : "PC";
  return mapHelpContext(state, world);
}

const HMS = ["FLAG_GOT_HM01", "FLAG_GOT_HM02", "FLAG_GOT_HM03", "FLAG_GOT_HM04", "FLAG_GOT_HM05", "FLAG_GOT_HM06", "FLAG_HIDE_FOUR_ISLAND_ICEFALL_CAVE_1F_HM07"];

/** HasGottenAtLeastOneHM. */
function hasHm(flags: ReadonlySet<string>): boolean {
  return HMS.some((flag) => flags.has(flag));
}

/** HelpSystem_ShouldShowBasicTerms: depois de vencer o Brock, "Termos" ganha todos os de sTerms_Basic. */
function basicTerms(topic: HelpTopic, flags: ReadonlySet<string>): boolean {
  return topic === "terms" && flags.has("FLAG_DEFEATED_BROCK");
}

/** IsHelpSystemSubmenuEnabled: o item aparece conforme o progresso. */
export function helpItemEnabled(topic: HelpTopic, id: string, progress: HelpProgress): boolean {
  const flag = (name: string) => progress.flags.has(name);
  if (topic === "whatToDo") {
    switch (id) {
      case "HELP_PLAYING_FOR_FIRST_TIME":
      case "HELP_WHAT_SHOULD_I_BE_DOING":
      case "HELP_CANT_GET_OUT_OF_ROOM":
      case "HELP_TALKED_TO_EVERYONE_NOW_WHAT":
      case "HELP_OUT_OF_THINGS_TO_DO":
      case "HELP_NOTHING_I_WANT_TO_KNOW":
      case "HELP_WHATS_A_MON":
      case "HELP_WHAT_DO_I_DO_IN_SAFARI":
      case "HELP_WHAT_ARE_SAFARI_RULES":
      case "HELP_WANT_TO_END_SAFARI":
        return true;
      case "HELP_CANT_FIND_PERSON_I_WANT":
        return flag("FLAG_VISITED_OAKS_LAB");
      case "HELP_SOMEONE_BLOCKING_MY_WAY":
      case "HELP_WHAT_ARE_MY_ADVENTURE_BASICS":
      case "HELP_HOW_DO_I_PREPARE_FOR_BATTLE":
      case "HELP_WHAT_IS_STATUS_PROBLEM":
      case "HELP_RAN_OUT_OF_POTIONS":
      case "HELP_WHATS_POKEMON_CENTER":
      case "HELP_WHATS_POKEMON_MART":
        return flag("FLAG_WORLD_MAP_VIRIDIAN_CITY");
      case "HELP_I_CANT_GO_ON":
        return flag("FLAG_WORLD_MAP_VERMILION_CITY");
      case "HELP_HOW_ARE_ROADS_FORESTS_DIFFERENT":
      case "HELP_WHATS_A_TRAINER":
        return flag("FLAG_WORLD_MAP_VIRIDIAN_FOREST");
      case "HELP_WHAT_HAPPENED_TO_ITEM_I_GOT":
      case "HELP_WHEN_CAN_I_USE_ITEM":
      case "HELP_HOW_DO_I_PROGRESS":
      case "HELP_WHATS_A_BATTLE":
      case "HELP_WHAT_IS_A_MONS_VITALITY":
      case "HELP_MY_MONS_ARE_HURT":
      case "HELP_WHAT_HAPPENS_IF_ALL_MY_MONS_FAINT":
      case "HELP_WHERE_DO_MONS_APPEAR":
      case "HELP_WHAT_MOVES_SHOULD_I_USE":
      case "HELP_WANT_TO_MAKE_MON_STRONGER":
      case "HELP_WANT_TO_END_GAME":
        return flag("FLAG_SYS_POKEMON_GET");
      case "HELP_CANT_CATCH_MONS":
      case "HELP_CAN_I_BUY_POKEBALLS":
        return flag("FLAG_SYS_POKEDEX_GET");
      case "HELP_HOW_ARE_CAVES_DIFFERENT":
      case "HELP_WHAT_DO_I_DO_IN_CAVE":
      case "HELP_HOW_DO_I_WIN_AGAINST_TRAINER":
      case "HELP_FOE_MONS_TOO_STRONG":
      case "HELP_WHAT_ARE_MOVES":
      case "HELP_WANT_TO_ADD_MORE_MOVES":
        return flag("FLAG_BADGE01_GET");
      case "HELP_WHAT_ARE_HIDDEN_MOVES":
      case "HELP_WHAT_DOES_HIDDEN_MOVE_DO":
        return hasHm(progress.flags);
      case "HELP_WHAT_IS_THAT_PERSON_LIKE":
        return flag("FLAG_GOT_FAME_CHECKER");
      case "HELP_WHAT_IS_A_GYM":
        return flag("FLAG_WORLD_MAP_PEWTER_CITY");
    }
    return false;
  }
  if (topic === "howTo") {
    switch (id) {
      case "HELP_USING_POKEDEX":
      case "HELP_USING_PROF_OAKS_PC":
      case "HELP_READING_POKEDEX":
        return flag("FLAG_SYS_POKEDEX_GET");
      case "HELP_USING_TOWN_MAP":
        return progress.townMap;
      case "HELP_USING_POKEMON":
      case "HELP_USING_SUMMARY":
      case "HELP_USING_ITEM":
      case "HELP_USING_AN_ITEM":
      case "HELP_USING_KEYITEM":
      case "HELP_USING_POKEBALL":
      case "HELP_USING_POTION":
      case "HELP_USING_FIGHT":
      case "HELP_USING_POKEMON2":
      case "HELP_USING_SUMMARY2":
      case "HELP_USING_RUN":
      case "HELP_REGISTER_KEY_ITEM":
        return flag("FLAG_SYS_POKEMON_GET");
      case "HELP_USING_SWITCH":
      case "HELP_USING_SHIFT":
        // só depois de capturar um Pokémon além do inicial (GetKantoPokedexCount(FLAG_GET_CAUGHT) > 1)
        return progress.kantoCaught > 1;
      case "HELP_USING_TM":
        return flag("FLAG_BADGE01_GET");
      case "HELP_USING_HM":
      case "HELP_USING_MOVE_OUTSIDE_OF_BATTLE":
        return hasHm(progress.flags);
      case "HELP_RIDING_BICYCLE":
        return flag("FLAG_GOT_BICYCLE");
      case "HELP_USING_HALL_OF_FAME":
        return flag("FLAG_SYS_GAME_CLEAR");
    }
    return true;
  }
  if (topic === "terms") {
    // depois do Brock os termos básicos entram todos no fim: não repete os que já estão na lista
    if (basicTerms(topic, progress.flags) && helpSystem().data.basicTerms.includes(id)) return false;
    switch (id) {
      case "HELP_TERM_HP":
      case "HELP_TERM_EXP":
      case "HELP_TERM_ATTACK":
      case "HELP_TERM_DEFENSE":
      case "HELP_TERM_SPATK":
      case "HELP_TERM_SPDEF":
      case "HELP_TERM_SPEED":
      case "HELP_TERM_LEVEL":
      case "HELP_TERM_TYPE":
      case "HELP_TERM_OT":
      case "HELP_TERM_ITEM":
      case "HELP_TERM_ABILITY":
      case "HELP_TERM_NATURE":
      case "HELP_TERM_POWER":
      case "HELP_TERM_ACCURACY":
      case "HELP_TERM_FNT":
        return flag("FLAG_SYS_POKEMON_GET");
      case "HELP_TERM_HM":
      case "HELP_TERM_HM_MOVE":
        return hasHm(progress.flags);
      case "HELP_TERM_MOVES":
      case "HELP_TERM_MOVE_TYPE":
      case "HELP_TERM_PP":
      case "HELP_TERM_STATUS_PROBLEM":
        return flag("FLAG_WORLD_MAP_VIRIDIAN_FOREST");
    }
    return true;
  }
  if (topic === "about") {
    if (id === "HELP_GAME_FUNDAMENTALS_2") return flag("FLAG_BADGE01_GET");
    if (id === "HELP_GAME_FUNDAMENTALS_3") return flag("FLAG_BADGE02_GET");
    return true;
  }
  return true;
}

const HIDDEN_ITEMS = new Set(["HELP_TERM_CANCEL", "HELP_TERM_BUTTON_MODE"]);

/** SetHelpSystemSubmenuItems: os itens do tópico neste contexto que o progresso libera, mais os termos básicos. */
export function helpItems(context: HelpContext, topic: HelpTopic, progress: HelpProgress): string[] {
  const list = helpSystem().data.contexts["HELPCONTEXT_" + context]?.[topic];
  if (!list) return [];
  // HELP_TERM_CANCEL explica o CANCEL da janela OPTION e HELP_TERM_BUTTON_MODE o modo dos botões L e R: nada disso
  // existe no bot (a saída é o botão Voltar e cada ação é um botão da mensagem)
  const items = list.filter((id) => !HIDDEN_ITEMS.has(id) && helpItemEnabled(topic, id, progress));
  if (basicTerms(topic, progress.flags)) items.push(...helpSystem().data.basicTerms);
  return items;
}

/** sHelpSystemContextTopicOrder: SOBRE O JOGO, O QUE FAZER, COMO FAZER, TERMOS e TIPOS (os que têm algo a mostrar). */
export const HELP_TOPIC_ORDER: HelpTopic[] = ["about", "whatToDo", "howTo", "terms", "types"];

export function helpTopics(context: HelpContext, progress: HelpProgress): HelpTopic[] {
  return HELP_TOPIC_ORDER.filter((topic) => helpItems(context, topic, progress).length > 0);
}

export { HELP_TOPICS };
