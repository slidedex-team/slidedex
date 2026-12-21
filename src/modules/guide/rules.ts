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
export function guideTips(facts: GuideFacts, prefix: string): GuideTip[] {
  const tips: GuideTip[] = [];
  const command = (name: string) => "`" + prefix + name + "`";
  if (facts.chatMessages === 0) tips.push({ id: "chat", emoji: "💬", text: "Converse no chat do servidor: cada mensagem adianta a viagem, choca ovos e dá amizade ao seu Pokémon. Veja em " + command("conversa") + "." });
  else if (facts.chatStreak === 0) tips.push({ id: "streak", emoji: "🔥", text: "Mande 5 mensagens no chat hoje para começar uma sequência de dias, que dá prêmios. Veja em " + command("conversa") + "." });
  if (facts.hasPokemon && facts.badges >= 1 && facts.linkBattles === 0) tips.push({ id: "link", emoji: "⚔️", text: "Desafie outro jogador: no " + command("perfil @pessoa") + " tem o botão **Desafiar**, e a vitória vale 5 pontos na temporada." });
  if (facts.achievements > 0 && !facts.hasTitle) tips.push({ id: "title", emoji: "🏅", text: "Você já tem conquista: escolha uma como título do seu Cartão de Treinador no " + command("conquistas") + "." });
  if (facts.hasPokemon && facts.seasonPoints === 0) tips.push({ id: "season", emoji: "🏆", text: "Todo mês tem temporada: capturar, vencer treinadores e cumprir missões dão pontos, e o pódio ganha prêmio. Veja em " + command("temporada") + "." });
  tips.push({ id: "site", emoji: "🗺️", text: "No site você vê o mapa de Kanto ao vivo, viaja até um lugar e monta o visual do seu personagem. O link está no " + command("site") + "." });
  return tips;
}
