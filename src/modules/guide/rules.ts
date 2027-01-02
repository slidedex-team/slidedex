/**
 * O guia do ".agora": o próximo passo da história pelo save (as flags do jogo) e as dicas do que o jogador ainda não
 * usou. Regras puras.
 */

const has = (flags: ReadonlySet<string>, flag: string) => flags.has(flag);

/** Os oito ginásios: a flag da insígnia, o líder, a cidade e o tipo (na ordem do jogo). */
export const GYMS = [
  { flag: "FLAG_BADGE01_GET", leader: "Brock", city: "Pewter City", type: "Pedra" },
  { flag: "FLAG_BADGE02_GET", leader: "Misty", city: "Cerulean City", type: "Água" },
  { flag: "FLAG_BADGE03_GET", leader: "Lt. Surge", city: "Vermilion City", type: "Elétrico" },
  { flag: "FLAG_BADGE04_GET", leader: "Erika", city: "Celadon City", type: "Planta" },
  { flag: "FLAG_BADGE05_GET", leader: "Koga", city: "Fuchsia City", type: "Veneno" },
  { flag: "FLAG_BADGE06_GET", leader: "Sabrina", city: "Saffron City", type: "Psíquico" },
  { flag: "FLAG_BADGE07_GET", leader: "Blaine", city: "Cinnabar Island", type: "Fogo" },
  { flag: "FLAG_BADGE08_GET", leader: "o último líder", city: "Viridian City", type: "Terra" },
] as const;

/** Os oito ginásios de Hoenn (as flags das insígnias têm o mesmo nome). */
export const HOENN_GYMS = [
  { leader: "Roxanne", city: "Rustboro City", type: "Pedra" },
  { leader: "Brawly", city: "Dewford Town", type: "Lutador" },
  { leader: "Wattson", city: "Mauville City", type: "Elétrico" },
  { leader: "Flannery", city: "Lavaridge Town", type: "Fogo" },
  { leader: "Norman", city: "Petalburg City", type: "Normal" },
  { leader: "Winona", city: "Fortree City", type: "Voador" },
  { leader: "Tate e Liza", city: "Mossdeep City", type: "Psíquico" },
  { leader: "Juan", city: "Sootopolis City", type: "Água" },
] as const;

export interface StoryStep {
  /** Uma linha curta ("Escolha o seu primeiro Pokémon"). */
  title: string;
  /** Como chegar lá. */
  text: string;
}

/** O próximo passo da história pelas flags do save. */
export function storyStep(flags: ReadonlySet<string>): StoryStep {
  const badge = (index: number) => has(flags, GYMS[index]!.flag);
  if (!has(flags, "FLAG_SYS_POKEMON_GET"))
    return { title: "Escolha o seu primeiro Pokémon", text: "Tente sair de Pallet Town pelo norte, na Route 1: o Prof. Oak te leva ao laboratório para escolher entre Bulbasaur, Charmander e Squirtle." };
  if (!has(flags, "FLAG_SYS_POKEDEX_GET"))
    return { title: "Leve a encomenda do Prof. Oak", text: "Vá até o Poké Mart de Viridian City, pegue a encomenda do Prof. Oak e leve de volta para ele em Pallet Town: ele te dá a Pokédex." };
  if (!badge(0)) return { title: "Vença o Brock", text: "Atravesse a Viridian Forest até Pewter City e vença o Brock, o líder de tipo Pedra. Pokémon de Água e de Planta levam vantagem." };
  if (!badge(1)) return { title: "Vença a Misty", text: "Pela Route 3 e o Mt. Moon, chegue a Cerulean City e vença a Misty, a líder de tipo Água. Pokémon Elétricos e de Planta levam vantagem." };
  if (!badge(2)) {
    if (!has(flags, "FLAG_GOT_SS_TICKET")) return { title: "Ajude o Bill", text: "Ao norte de Cerulean City, pela Nugget Bridge e a Route 25, ache a casa do Bill e ajude ele: ele te dá o S.S. Ticket." };
    if (!has(flags, "FLAG_GOT_HM01")) return { title: "Embarque no S.S. Anne", text: "Em Vermilion City, embarque no S.S. Anne com o S.S. Ticket e fale com o capitão: ele te dá o HM01, o Cut." };
    return { title: "Vença o Lt. Surge", text: "Use o Cut na árvore da entrada do Ginásio de Vermilion City e vença o Lt. Surge, o líder de tipo Elétrico. Pokémon de Terra levam vantagem." };
  }
  if (!badge(3)) return { title: "Vença a Erika", text: "Siga até Celadon City (o caminho passa pelo Rock Tunnel e por Lavender Town) e vença a Erika, a líder de tipo Planta. Pokémon de Fogo, Voadores e de Gelo levam vantagem." };
  if (!has(flags, "FLAG_RESCUED_MR_FUJI"))
    return { title: "Resgate o Mr. Fuji", text: "Ache o esconderijo da Equipe Rocket na Game Corner de Celadon City e pegue o Silph Scope. Com ele, suba a Pokémon Tower de Lavender Town e resgate o Mr. Fuji: ele te dá a Poké Flute, que acorda o Snorlax do caminho." };
  const missing = [4, 5, 6].filter((index) => !badge(index)).map((index) => GYMS[index]!);
  if (missing.length) {
    const notes: string[] = [];
    if (missing.some((gym) => gym.leader === "Sabrina") && !has(flags, "FLAG_GOT_TEA")) notes.push("Para entrar em Saffron City, pegue o chá com a senhora da Celadon Mansion e ofereça aos guardas dos portões.");
    if (missing.some((gym) => gym.leader === "Blaine")) notes.push("Cinnabar Island fica do outro lado do mar: o Surf está na Safari Zone de Fuchsia City, e o Ginásio do Blaine abre com a Secret Key da Pokémon Mansion.");
    return {
      title: missing.length === 1 ? "Vença " + (missing[0]!.leader === "Sabrina" ? "a " : "o ") + missing[0]!.leader : "Faltam " + missing.length + " insígnias",
      text: "Falta" + (missing.length === 1 ? "" : "m") + ": " + missing.map((gym) => gym.leader + " em " + gym.city + " (" + gym.type + ")").join(", ").replace(/, ([^,]*)$/, " e $1") + ". " + notes.join(" "),
    };
  }
  if (!badge(7)) return { title: "Volte a Viridian City", text: "Com 7 insígnias, o Ginásio de Viridian City abriu. Vença o último líder, de tipo Terra: Pokémon de Água, de Planta e de Gelo levam vantagem." };
  if (!has(flags, "FLAG_SYS_GAME_CLEAR"))
    return { title: "Desafie a Elite dos Quatro", text: "Com as 8 insígnias, siga pela Route 22 e a Route 23 até a Victory Road e, depois dela, desafie a Elite dos Quatro no Indigo Plateau. Leve muitas Potions." };
  return { title: "Você é Campeão!", text: "Depois da Liga ainda tem muito: o Bill te leva às Sevii Islands a partir de Cinnabar Island, a Pokédex para completar, a Trainer Tower e a Cerulean Cave." };
}

/** Hoenn: o que falta fazer, na ordem do Emerald; o primeiro passo sem a flag é o próximo. */
const HOENN_STEPS: readonly (readonly [flag: string, title: string, text: string])[] = [
  ["FLAG_SET_WALL_CLOCK", "Conheça a casa nova", "Saia do caminhão, suba até o seu quarto em Littleroot Town e acerte o relógio da parede."],
  ["FLAG_RESCUED_BIRCH", "Ajude o Prof. Birch", "Visite a casa ao lado e siga para o norte: na Route 101, o Prof. Birch está em apuros. Escolha um Pokémon da mala dele: Treecko, Torchic ou Mudkip."],
  ["FLAG_DEFEATED_RIVAL_ROUTE103", "Encontre o seu rival", "Passe por Oldale Town e vá até a Route 103, ao norte: o seu rival quer batalhar."],
  ["FLAG_SYS_POKEDEX_GET", "Pegue a Pokédex", "Volte ao laboratório do Prof. Birch, em Littleroot Town: ele te dá a Pokédex."],
  ["FLAG_BADGE01_GET", "Vença a Roxanne", "Visite o seu pai no Ginásio de Petalburg City, atravesse a Petalburg Woods até Rustboro City e vença a Roxanne, a líder de tipo Pedra. Pokémon de Água e de Planta levam vantagem."],
  ["FLAG_RETURNED_DEVON_GOODS", "Recupere a carga da Devon", "Em Rustboro City, um membro da equipe inimiga roubou a carga da Devon e fugiu para o Rusturf Tunnel, pela Route 116. Pegue de volta e devolva em Rustboro."],
  ["FLAG_BADGE02_GET", "Vença o Brawly", "Na Route 104, peça ao Sr. Briney para te levar de barco a Dewford Town e vença o Brawly, o líder de tipo Lutador. Pokémon Voadores e Psíquicos levam vantagem."],
  ["FLAG_DELIVERED_STEVEN_LETTER", "Entregue a carta ao Steven", "O Steven está no fundo da Granite Cave, na Route 106, ao lado de Dewford Town. O Flash ajuda a enxergar."],
  ["FLAG_DELIVERED_DEVON_GOODS", "Leve a carga a Slateport City", "De barco com o Sr. Briney, chegue a Slateport City. Procure o Cap. Stern no estaleiro e depois no museu: a Team Aqua também quer a carga."],
  ["FLAG_BADGE03_GET", "Vença o Wattson", "Suba a Route 110 até Mauville City, vença o Wally na porta do Ginásio e depois o Wattson, o líder de tipo Elétrico. Pokémon de Terra levam vantagem."],
  ["FLAG_DEFEATED_EVIL_TEAM_MT_CHIMNEY", "Pare a Team Magma no Mt. Chimney", "Siga pela Route 111 e pela Fiery Path até Fallarbor Town e Meteor Falls. Depois suba o Mt. Chimney de teleférico, pela Route 112, e vença o Maxie."],
  ["FLAG_BADGE04_GET", "Vença a Flannery", "Desça a Jagged Pass até Lavaridge Town e vença a Flannery, a líder de tipo Fogo. Pokémon de Água, de Terra e de Pedra levam vantagem."],
  ["FLAG_BADGE05_GET", "Vença o seu pai", "Com 4 insígnias, o Norman aceita o desafio no Ginásio de Petalburg City. Pokémon Lutadores levam vantagem. Depois da vitória, o pai do Wally te dá o Surf."],
  ["FLAG_RECEIVED_CASTFORM", "Salve o Weather Institute", "Use o Surf a leste de Mauville City, na Route 118, e suba a Route 119: a Team Aqua tomou o Weather Institute."],
  ["FLAG_RECEIVED_DEVON_SCOPE", "Ache o Steven na Route 120", "Algo invisível fecha a porta do Ginásio de Fortree City. O Steven, na ponte da Route 120, te dá o Devon Scope."],
  ["FLAG_BADGE06_GET", "Vença a Winona", "Com o Devon Scope, entre no Ginásio de Fortree City e vença a Winona, a líder de tipo Voador. Pokémon Elétricos, de Gelo e de Pedra levam vantagem."],
  ["FLAG_RECEIVED_RED_OR_BLUE_ORB", "Suba o Mt. Pyre", "Pela Route 121 e pela Route 122, de Surf, chegue ao Mt. Pyre e suba até o topo: a Team Aqua quer os orbes."],
  ["FLAG_GROUDON_AWAKENED_MAGMA_HIDEOUT", "Invada o esconderijo da Team Magma", "Leve o Magma Emblem até a Jagged Pass, no Mt. Chimney: ele abre o esconderijo da Team Magma. O Maxie está no fundo."],
  ["FLAG_TEAM_AQUA_ESCAPED_IN_SUBMARINE", "Invada o esconderijo da Team Aqua", "Vá ao porto de Slateport City e depois a Lilycove City: o esconderijo da Team Aqua fica na enseada, de Surf. Pegue a Master Ball e ache o Matt."],
  ["FLAG_BADGE07_GET", "Vença a Tate e o Liza", "De Surf pela Route 124, chegue a Mossdeep City e vença os gêmeos Tate e Liza, líderes de tipo Psíquico, numa batalha em dupla. Pokémon de Água e Sombrios levam vantagem."],
  ["FLAG_RECEIVED_HM_DIVE", "Defenda o Space Center", "A Team Magma atacou o Space Center de Mossdeep City. Lute ao lado do Steven e depois passe na casa dele: ele te dá o Dive."],
  ["FLAG_KYOGRE_ESCAPED_SEAFLOOR_CAVERN", "Mergulhe até a Seafloor Cavern", "Na Route 128, use o Dive na água escura e entre na Seafloor Cavern: o Archie está no fundo com o Kyogre."],
  ["FLAG_WALLACE_GOES_TO_SKY_PILLAR", "Vá a Sootopolis City", "Mergulhe na Route 126 e saia dentro de Sootopolis City. O Steven te leva até a Cave of Origin, onde o Wallace espera."],
  ["FLAG_RECEIVED_HM_WATERFALL", "Acorde o Rayquaza", "Encontre o Wallace na Sky Pillar, na Route 131, e suba até o topo. Depois volte a Sootopolis City: ele te dá o Waterfall."],
  ["FLAG_BADGE08_GET", "Vença o Juan", "No Ginásio de Sootopolis City, pise em cada bloco de gelo uma vez só e vença o Juan, o líder de tipo Água. Pokémon Elétricos e de Planta levam vantagem."],
  ["FLAG_SYS_GAME_CLEAR", "Desafie a Elite dos Quatro", "Com as 8 insígnias, suba a cachoeira de Ever Grande City, atravesse a Victory Road e desafie a Elite dos Quatro. Leve muitas Potions."],
];

/** A flag que falta para o próximo passo de Hoenn. */
export const nextHoennFlag = (flags: ReadonlySet<string>): string | undefined => HOENN_STEPS.find(([flag]) => !has(flags, flag))?.[0];

export function hoennStep(flags: ReadonlySet<string>): StoryStep {
  const next = HOENN_STEPS.find(([flag]) => !has(flags, flag));
  if (next) return { title: next[1], text: next[2] };
  return { title: "Você é Campeão!", text: "Depois da Liga ainda tem muito: o S.S. Tidal te leva ao Battle Frontier, o Steven espera em Meteor Falls, e a Pokédex está aí para completar." };
}

/** O que o jogador já fez (para as dicas). */
export interface GuideFacts {
  hasPokemon: boolean;
  badges: number;
  linkBattles: number;
  achievements: number;
  hasTitle: boolean;
  chatStreak: number;
  chatMessages: number;
  seasonPoints: number;
}

export interface GuideTip {
  id: string;
  emoji: string;
  text: string;
}

/** As dicas do que o jogador ainda não usou, na ordem de importância (o card mostra as 3 primeiras). */
export function guideTips(facts: GuideFacts, prefix: string, place = "no chat"): GuideTip[] {
  const tips: GuideTip[] = [];
  const command = (name: string) => "`" + prefix + name + "`";
  if (facts.chatMessages === 0) tips.push({ id: "chat", emoji: "💬", text: "Converse " + place + ": cada mensagem adianta a viagem, choca ovos e dá amizade ao seu Pokémon. Veja em " + command("conversa") + "." });
  else if (facts.chatStreak === 0) tips.push({ id: "streak", emoji: "🔥", text: "Mande 5 mensagens " + place + " hoje para começar uma sequência de dias, que dá prêmios. Veja em " + command("conversa") + "." });
  if (facts.hasPokemon && facts.badges >= 1 && facts.linkBattles === 0) tips.push({ id: "link", emoji: "⚔️", text: "Desafie outro jogador: no " + command("perfil @pessoa") + " tem o botão **Desafiar**, e a vitória vale 5 pontos na temporada." });
  if (facts.achievements > 0 && !facts.hasTitle) tips.push({ id: "title", emoji: "🏅", text: "Você já tem conquista: escolha uma como título do seu Cartão de Treinador no " + command("conquistas") + "." });
  if (facts.hasPokemon && facts.seasonPoints === 0) tips.push({ id: "season", emoji: "🏆", text: "Todo mês tem temporada: capturar, vencer treinadores e cumprir missões dão pontos, e o pódio ganha prêmio. Veja em " + command("temporada") + "." });
  tips.push({ id: "site", emoji: "🗺️", text: "No site você vê o mapa de Kanto ao vivo, viaja até um lugar e monta o visual do seu personagem. O link está no " + command("site") + "." });
  return tips;
}
