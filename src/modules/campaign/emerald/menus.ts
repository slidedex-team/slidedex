import type { World } from "../world.js";

/** Os menus de opções do Emerald (src/data/script_menu.h) e os de rolar (field_specials.c), em português. */

const EXIT = "Sair";
const WIRELESS = ["Trade Center", "Colosseum"];

/** Um rótulo de texto do jogo (gTrickHouse_...) vale o texto dele. */
const MULTI: Record<string, string[]> = {
  MULTI_BRINEY_ON_DEWFORD: ["Petalburg", "Slateport", EXIT],
  MULTI_BRINEY_OFF_DEWFORD: ["Dewford", EXIT],
  MULTI_ENTERINFO: ["Entrar", "Informações", EXIT],
  MULTI_CONTEST_INFO: ["O que é um Concurso?", "Tipos de Concurso", "Ranks", "Cancelar"],
  MULTI_CONTEST_TYPE: ["Concurso de Estilo", "Concurso de Beleza", "Concurso de Fofura", "Concurso de Inteligência", "Concurso de Força", EXIT],
  MULTI_CONTEST_RANK: ["Normal Rank", "Super Rank", "Hyper Rank", "Master Rank", EXIT],
  MULTI_LINK_CONTEST_INFO: ["Concurso em grupo", "Sobre o Modo E", "Sobre o Modo G", "Cancelar"],
  MULTI_LINK_CONTEST_MODE: ["Modo E", "Modo G", EXIT],
  MULTI_BASE_PC_NO_REGISTRY: ["Decoração", "Desmontar a base", EXIT],
  MULTI_BASE_PC_WITH_REGISTRY: ["Decoração", "Desmontar a base", "Registro", EXIT],
  MULTI_REGISTER_MENU: ["Registrar", "Registro", "Informações", "Cancelar"],
  MULTI_FRONTIER_PASS_INFO: ["Símbolos", "Gravação", "Battle Points", EXIT],
  MULTI_BIKE: ["Mach Bike", "Acro Bike"],
  MULTI_MACH_BIKE_INFO: ["Como andar", "Como virar", "Ladeiras de areia", EXIT],
  MULTI_ACRO_BIKE_INFO: ["Empinar", "Pulinhos", "Saltar", EXIT],
  MULTI_STATUS_INFO: ["Veneno", "Paralisia", "Sono", "Queimadura", "Congelado", EXIT],
  MULTI_VIEWED_PAINTINGS: ["Já vi", "Ainda não"],
  MULTI_YESNO: ["Sim", "Não"],
  MULTI_YESNOINFO: ["Sim", "Não", "Informações"],
  MULTI_YESNOINFO_2: ["Sim", "Não", "Informações"],
  MULTI_BATTLE_MODE: ["Batalha individual", "Batalha em dupla", "Multibatalha", "Informações", EXIT],
  MULTI_CHALLENGEINFO: ["Desafiar", "Informações", EXIT],
  MULTI_LEVEL_MODE: ["Nível 50", "Nível Livre", EXIT],
  MULTI_VENDING_MACHINE: ["Fresh Water (₽200)", "Soda Pop (₽300)", "Lemonade (₽350)", EXIT],
  MULTI_SATISFACTION: ["Gostei", "Não gostei"],
  MULTI_STERN_DEEPSEA: ["Deep Sea Tooth", "Deep Sea Scale", EXIT],
  MULTI_GAME_CORNER_DOLLS: ["Treecko Doll (1.000 fichas)", "Torchic Doll (1.000 fichas)", "Mudkip Doll (1.000 fichas)", EXIT],
  MULTI_GAME_CORNER_COINS: ["50 fichas (₽1.000)", "500 fichas (₽10.000)", EXIT],
  MULTI_GAME_CORNER_TMS: ["TM32 (1.500 fichas)", "TM29 (3.500 fichas)", "TM35 (4.000 fichas)", "TM24 (4.000 fichas)", "TM13 (4.000 fichas)", EXIT],
  MULTI_HOWS_FISHING: ["Ótima", "Não muito boa"],
  MULTI_SSTIDAL_SLATEPORT_WITH_BF: ["Lilycove City", "Battle Frontier", EXIT],
  MULTI_SSTIDAL_SLATEPORT_NO_BF: ["Lilycove City", EXIT],
  MULTI_SSTIDAL_BATTLE_FRONTIER: ["Slateport City", "Lilycove City", EXIT],
  MULTI_RIGHTLEFT: ["Direita", "Esquerda"],
  MULTI_FLOORS: ["5º andar", "4º andar", "3º andar", "2º andar", "1º andar", EXIT],
  MULTI_SHARDS_R: ["Red Shard", "Sair"],
  MULTI_SHARDS_Y: ["Yellow Shard", "Sair"],
  MULTI_SHARDS_RY: ["Red Shard", "Yellow Shard", "Sair"],
  MULTI_SHARDS_B: ["Blue Shard", "Sair"],
  MULTI_SHARDS_RB: ["Red Shard", "Blue Shard", "Sair"],
  MULTI_SHARDS_YB: ["Yellow Shard", "Blue Shard", "Sair"],
  MULTI_SHARDS_RYB: ["Red Shard", "Yellow Shard", "Blue Shard", "Sair"],
  MULTI_SHARDS_G: ["Green Shard", "Sair"],
  MULTI_SHARDS_RG: ["Red Shard", "Green Shard", "Sair"],
  MULTI_SHARDS_YG: ["Yellow Shard", "Green Shard", "Sair"],
  MULTI_SHARDS_RYG: ["Red Shard", "Yellow Shard", "Green Shard", "Sair"],
  MULTI_SHARDS_BG: ["Blue Shard", "Green Shard", "Sair"],
  MULTI_SHARDS_RBG: ["Red Shard", "Blue Shard", "Green Shard", "Sair"],
  MULTI_SHARDS_YBG: ["Yellow Shard", "Blue Shard", "Green Shard", "Sair"],
  MULTI_SHARDS_RYBG: ["Red Shard", "Yellow Shard", "Blue Shard", "Green Shard", "Sair"],
  MULTI_MECHADOLL1_Q1: ["gTrickHouse_Mechadoll_Oddish", "gTrickHouse_Mechadoll_Poochyena", "gTrickHouse_Mechadoll_Taillow"],
  MULTI_MECHADOLL1_Q2: ["gTrickHouse_Mechadoll_Azurill", "gTrickHouse_Mechadoll_Lotad", "gTrickHouse_Mechadoll_Wingull"],
  MULTI_MECHADOLL1_Q3: ["gTrickHouse_Mechadoll_Dustox", "gTrickHouse_Mechadoll_Zubat", "gTrickHouse_Mechadoll_Nincada"],
  MULTI_MECHADOLL2_Q1: ["gTrickHouse_Mechadoll_Ralts", "gTrickHouse_Mechadoll_Zigzagoon", "gTrickHouse_Mechadoll_Slakoth"],
  MULTI_MECHADOLL2_Q2: ["gTrickHouse_Mechadoll_Poochyena2", "gTrickHouse_Mechadoll_Shroomish", "gTrickHouse_Mechadoll_Zigzagoon2"],
  MULTI_MECHADOLL2_Q3: ["gTrickHouse_Mechadoll_Poochyena3", "gTrickHouse_Mechadoll_Zubat2", "gTrickHouse_Mechadoll_Carvanha"],
  MULTI_MECHADOLL3_Q1: ["gTrickHouse_Mechadoll_BurnHeal", "gTrickHouse_Mechadoll_HarborMail", "gTrickHouse_Mechadoll_SamePrice"],
  MULTI_MECHADOLL3_Q2: ["gTrickHouse_Mechadoll_60Yen", "gTrickHouse_Mechadoll_55Yen", "gTrickHouse_Mechadoll_Nothing"],
  MULTI_MECHADOLL3_Q3: ["gTrickHouse_Mechadoll_CostMore", "gTrickHouse_Mechadoll_CostLess", "gTrickHouse_Mechadoll_SamePrice2"],
  MULTI_MECHADOLL4_Q1: ["gTrickHouse_Mechadoll_Male", "gTrickHouse_Mechadoll_Female", "gTrickHouse_Mechadoll_Neither"],
  MULTI_MECHADOLL4_Q2: ["gTrickHouse_Mechadoll_ElderlyMen", "gTrickHouse_Mechadoll_ElderlyLadies", "gTrickHouse_Mechadoll_SameNumber"],
  MULTI_MECHADOLL4_Q3: ["gTrickHouse_Mechadoll_None", "gTrickHouse_Mechadoll_One", "gTrickHouse_Mechadoll_Two"],
  MULTI_MECHADOLL5_Q1: ["gTrickHouse_Mechadoll_Two2", "gTrickHouse_Mechadoll_Three", "gTrickHouse_Mechadoll_Four"],
  MULTI_MECHADOLL5_Q2: ["gTrickHouse_Mechadoll_Six", "gTrickHouse_Mechadoll_Seven", "gTrickHouse_Mechadoll_Eight"],
  MULTI_MECHADOLL5_Q3: ["gTrickHouse_Mechadoll_Six2", "gTrickHouse_Mechadoll_Seven2", "gTrickHouse_Mechadoll_Eight2"],
  MULTI_FOSSIL: ["Claw Fossil", "Root Fossil", EXIT],
  MULTI_TENT: ["Tenda vermelha", "Tenda azul"],
  MULTI_TV_LATI: ["Vermelho", "Azul"],
  MULTI_WHERES_RAYQUAZA: ["Cave of Origin", "Mt. Pyre", "Sky Pillar", "Não lembro"],
  MULTI_CABLE_CLUB_NO_RECORD_MIX: [...WIRELESS, EXIT],
  MULTI_CABLE_CLUB_WITH_RECORD_MIX: [...WIRELESS, "Record Corner", EXIT],
  MULTI_WIRELESS_NO_RECORD_BERRY: [...WIRELESS, EXIT],
  MULTI_WIRELESS_NO_BERRY: [...WIRELESS, "Record Corner", EXIT],
  MULTI_WIRELESS_NO_RECORD: [...WIRELESS, "Berry Crush", EXIT],
  MULTI_WIRELESS_ALL_SERVICES: [...WIRELESS, "Record Corner", "Berry Crush", EXIT],
  MULTI_WIRELESS_MINIGAME: ["Pokémon Jump", "Dodrio Berry-Picking", EXIT],
  MULTI_LINK_LEADER: ["Entrar em um grupo", "Ser o líder", EXIT],
  MULTI_FRONTIER_ITEM_CHOOSE: ["Battle Bag", "Item segurado", EXIT],
  MULTI_FRONTIER_GAMBLER_BET: ["5 BP", "10 BP", "15 BP", EXIT],
  MULTI_FRONTIER_RULES: ["Os dois modos", "Nível 50", "Nível Livre", "Tipo e nº de Pokémon", "Itens segurados", EXIT],
  MULTI_BATTLE_TOWER_RULES: ["Sobre a Tower", "Pokémon da batalha", "Battle Salon", "Multibatalha em grupo", EXIT],
  MULTI_BATTLE_TOWER_FEELINGS: ["Vou batalhar agora!", "Ganhei!", "Perdi!", "Não vou contar."],
  MULTI_BATTLE_DOME_RULES: ["Confronto", "Chave do torneio", "Nocaute duplo", EXIT],
  MULTI_BATTLE_ARENA_RULES: ["Regras da batalha", "Juiz: Mente", "Juiz: Técnica", "Juiz: Corpo", EXIT],
  MULTI_BATTLE_FACTORY_RULES: ["Regras básicas", "Troca: com quem", "Troca: quantas", "Troca: observações", "Nível Livre", EXIT],
  MULTI_BATTLE_PALACE_RULES: ["Como é a batalha", "Natureza do Pokémon", "Golpes do Pokémon", "Sem força", "Em perigo", EXIT],
  MULTI_BATTLE_PYRAMID_RULES: ["Pyramid: Pokémon", "Pyramid: Treinadores", "Pyramid: labirinto", "Battle Bag", EXIT],
  MULTI_BATTLE_PIKE_RULES: ["PokéNav e Mochila", "Itens segurados", "Ordem dos Pokémon", EXIT],
  MULTI_SLATEPORT_TENT_RULES: ["Regras básicas", "Troca: com quem", "Troca: quantas", "Troca: observações", "Pokémon da batalha", EXIT],
  MULTI_FALLARBOR_TENT_RULES: ["Treinadores", "Regras da batalha", "Juiz: Mente", "Juiz: Técnica", "Juiz: Corpo", EXIT],
  MULTI_GO_ON_RECORD_REST_RETIRE: ["Continuar", "Gravar", "Descansar", "Desistir"],
  MULTI_GO_ON_REST_RETIRE: ["Continuar", "Descansar", "Desistir"],
  MULTI_GO_ON_RECORD_RETIRE: ["Continuar", "Gravar", "Desistir"],
  MULTI_GO_ON_RETIRE: ["Continuar", "Desistir"],
  MULTI_TOURNEY_WITH_RECORD: ["Adversário", "Chave do torneio", "Começar", "Gravar", "Descansar", "Desistir"],
  MULTI_TOURNEY_NO_RECORD: ["Adversário", "Chave do torneio", "Começar", "Descansar", "Desistir"],
  MULTI_TAG_MATCH_TYPE: ["Dupla normal", "Dupla variada", "Dupla única", "Dupla expert", EXIT],
};

const doll = (name: string, price: number) => name + " Doll (" + price + " BP)";
const bp = (name: string, price: number) => name + " (" + price + " BP)";
const powder = (name: string, price: string) => name + " (" + price + " de pó)";

/** sScrollableMultichoiceOptions, pelo número do SCROLL_MULTI_* (VAR_0x8004). */
const SCROLL: readonly string[][] = [
  [EXIT],
  ["Blue Flute", "Yellow Flute", "Red Flute", "White Flute", "Black Flute", "Pretty Chair", "Pretty Desk", EXIT],
  ["0 pontos", "10 pontos", "20 pontos", "30 pontos", "40 pontos", "50 pontos", "60 pontos", "70 pontos", "80 pontos", "90 pontos", "100 pontos", "?"],
  [bp("Kiss Poster", 16), bp("Kiss Cushion", 32), doll("Smoochum", 32), doll("Togepi", 48), doll("Meowth", 48), doll("Clefairy", 48), doll("Ditto", 48), doll("Cyndaquil", 80), doll("Chikorita", 80), doll("Totodile", 80), EXIT],
  [doll("Lapras", 128), doll("Snorlax", 128), doll("Venusaur", 256), doll("Charizard", 256), doll("Blastoise", 256), EXIT],
  [bp("Protein", 1), bp("Calcium", 1), bp("Iron", 1), bp("Zinc", 1), bp("Carbos", 1), bp("HP Up", 1), EXIT],
  [bp("Leftovers", 48), bp("White Herb", 48), bp("Quick Claw", 48), bp("Mental Herb", 48), bp("BrightPowder", 64), bp("Choice Band", 64), bp("King's Rock", 64), bp("Focus Band", 64), bp("Scope Lens", 64), EXIT],
  [powder("EnergyPowder", "50"), powder("Energy Root", "80"), powder("Heal Powder", "50"), powder("Revival Herb", "300"), powder("Protein", "1.000"), powder("Iron", "1.000"), powder("Carbos", "1.000"), powder("Calcium", "1.000"), powder("Zinc", "1.000"), powder("HP Up", "1.000"), powder("PP Up", "3.000"), EXIT],
  ["Battle Tower", "Battle Dome", "Battle Palace", "Battle Arena", "Battle Factory", "Battle Pike", "Battle Pyramid", "Ranking Hall", "Troca de prêmios", EXIT],
  [bp("Softboiled", 16), bp("Seismic Toss", 24), bp("Dream Eater", 24), bp("Mega Punch", 24), bp("Mega Kick", 48), bp("Body Slam", 48), bp("Rock Slide", 48), bp("Counter", 48), bp("Thunder Wave", 48), bp("Swords Dance", 48), EXIT],
  [bp("Defense Curl", 16), bp("Snore", 24), bp("Mud-Slap", 24), bp("Swift", 24), bp("Icy Wind", 24), bp("Endure", 48), bp("Psych Up", 48), bp("Ice Punch", 48), bp("ThunderPunch", 48), bp("Fire Punch", 48), EXIT],
  ["Slateport City", "Battle Frontier", "Southern Island", "Navel Rock", "Birth Island", "Faraway Island", EXIT],
  ["Treinadores", "Como é a batalha", "Natureza do Pokémon", "Golpes do Pokémon", "Sem força", "Em perigo", EXIT],
];

export const hoennMenu = (world: Pick<World, "texts">, id: string): string[] | undefined => MULTI[id]?.map((option) => world.texts[option] ?? option);

/** ShowScrollableMultichoice: tLeft de cada lista; tTop é sempre 1 e cabem 6 opções por vez (5 na oficina de vidro). */
const SCROLL_LEFT = [1, 1, 1, 14, 14, 14, 14, 15, 17, 15, 15, 19, 17];

export function hoennScrollMenu(id: number): { options: string[]; x: number; y: number; rows: number } {
  const known = SCROLL[id] ? id : 0;
  return { options: SCROLL[known]!, x: SCROLL_LEFT[known]! - 1, y: 0, rows: known === 1 ? 5 : 6 };
}
