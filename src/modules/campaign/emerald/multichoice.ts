/** script_menu.c sMultichoiceLists: as opções de cada MULTI_* dos scripts do Emerald. */

const TOWER_SERVICES = ["Trade Center", "Colosseum"];
const JUDGES = ["Juiz: Mente", "Juiz: Habilidade", "Juiz: Corpo"];
const SWAPS = ["Regras básicas", "Troca: parceiro", "Troca: número", "Troca: observações"];

const MENUS: Record<string, string[]> = {
  MULTI_BATTLE_ARENA_RULES: ["Regras da batalha", ...JUDGES, "Sair"],
  MULTI_BATTLE_DOME_RULES: ["Confrontos", "Chave do torneio", "Nocaute duplo", "Sair"],
  MULTI_BATTLE_FACTORY_RULES: [...SWAPS, "Nível Livre", "Sair"],
  MULTI_BATTLE_MODE: ["Batalha Simples", "Batalha Dupla", "Batalha Multi", "Informações", "Sair"],
  MULTI_BATTLE_PALACE_RULES: ["Básico da batalha", "Natureza do Pokémon", "Golpes do Pokémon", "Sem forças", "Em perigo", "Sair"],
  MULTI_BATTLE_PIKE_RULES: ["PokéNav e mochila", "Itens segurados", "Ordem dos Pokémon", "Sair"],
  MULTI_BATTLE_PYRAMID_RULES: ["Pyramid: Pokémon", "Pyramid: Treinadores", "Pyramid: labirinto", "Battle Bag", "Sair"],
  MULTI_BATTLE_TOWER_FEELINGS: ["Vou batalhar agora!", "Venci!", "Perdi!", "Não vou contar."],
  MULTI_BATTLE_TOWER_RULES: ["Sobre a Tower", "Pokémon de batalha", "Salão de batalha", "Multi por link", "Sair"],
  MULTI_CHALLENGEINFO: ["Desafiar", "Informações", "Sair"],
  MULTI_ENTERINFO: ["Entrar", "Informações", "Sair"],
  MULTI_FALLARBOR_TENT_RULES: ["Treinadores", "Regras da batalha", ...JUDGES, "Sair"],
  MULTI_FRONTIER_GAMBLER_BET: ["5 BP", "10 BP", "15 BP", "Sair"],
  MULTI_FRONTIER_ITEM_CHOOSE: ["Battle Bag", "Item segurado", "Sair"],
  MULTI_FRONTIER_PASS_INFO: ["Símbolos", "Gravação", "Battle Points", "Sair"],
  MULTI_FRONTIER_RULES: ["Dois percursos", "Nível 50", "Nível Livre", "Tipos e número de Pokémon", "Itens segurados", "Sair"],
  MULTI_GO_ON_RECORD_REST_RETIRE: ["Continuar", "Gravar", "Descansar", "Desistir"],
  MULTI_GO_ON_RECORD_RETIRE: ["Continuar", "Gravar", "Desistir"],
  MULTI_GO_ON_REST_RETIRE: ["Continuar", "Descansar", "Desistir"],
  MULTI_GO_ON_RETIRE: ["Continuar", "Desistir"],
  MULTI_LEVEL_MODE: ["Nível 50", "Nível Livre", "Sair"],
  MULTI_LINK_LEADER: ["Entrar no grupo", "Ser o líder", "Sair"],
  MULTI_SATISFACTION: ["Satisfeito", "Insatisfeito"],
  MULTI_SLATEPORT_TENT_RULES: [...SWAPS, "Pokémon de batalha", "Sair"],
  MULTI_TAG_MATCH_TYPE: ["Tag Match Normal", "Tag Match Variada", "Tag Match Única", "Tag Match Expert", "Sair"],
  MULTI_TENT: ["Tenda vermelha", "Tenda azul"],
  MULTI_TOURNEY_NO_RECORD: ["Adversário", "Chave do torneio", "Tudo pronto", "Descansar", "Desistir"],
  MULTI_TOURNEY_WITH_RECORD: ["Adversário", "Chave do torneio", "Tudo pronto", "Gravar", "Descansar", "Desistir"],
  MULTI_WIRELESS_NO_RECORD_BERRY: [...TOWER_SERVICES, "Sair"],
  MULTI_YESNOINFO: ["Sim", "Não", "Informações"],
  MULTI_YESNOINFO_2: ["Sim", "Não", "Informações"],
};

export const emeraldMenu = (id: string): string[] | undefined => MENUS[id];
