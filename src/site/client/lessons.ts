/**
 * O curso do Como jogar: os capítulos e as aulas, na ordem. As telas de cada aula são gravadas do bot de verdade por
 * tools/site/tutorial.ts (assets/tutorial/<id>.json); aqui ficam só os textos do site.
 */
export interface Lesson {
  id: string;
  nome: string;
  /** o que fazer em cada passo (com comando, o primeiro é digitar) */
  passos: string[];
  fim: string;
  comando?: string;
  atalhos?: string[];
  /** antes das metas da gravação, um passo para experimentar: sair da primeira tela, com o clique que for */
  solto?: boolean;
  /** um enigma do jogo: nada pisca até a pessoa pedir a dica */
  enigma?: boolean;
  /** a aula do mapa do site */
  cidade?: boolean;
  /** a aula dos comandos: cada passo é digitar um deles */
  pratica?: [string, string[]][];
}
export interface Chapter {
  id: string;
  nome: string;
  icone: string;
  aulas: Lesson[];
}

const JOGAR = { comando: ".jogar", atalhos: ["play", "jogo", "mapa"] };
const MOCHILA = { comando: ".mochila", atalhos: ["bolsa", "bag", "itens", "inventario", "inventário"] };
const EQUIPE = { comando: ".equipe", atalhos: ["pokemon", "party", "time"] };

export const CHAPTERS: Chapter[] = [
  {
    id: "primeiros",
    nome: "Primeiros passos",
    icone: "footprints",
    aulas: [
      { id: "cadastro", nome: "Começar", comando: ".cadastro", atalhos: ["iniciar", "start", "comecar", "começar", "registrar"], passos: ["Digite .cadastro e mande.", "Escolha menino ou menina.", "Aperte Pronto e depois Sim."], fim: "Treinador criado!" },
      { id: "andar", nome: "Andar", ...JOGAR, passos: ["Digite .jogar e mande.", "Ande com uma das setas.", "Abra o menu e desça a escada.", "Agora fale com a Mamãe.", "Saia de casa pelo menu."], solto: true, fim: "Você chegou a Pallet Town!" },
      { id: "batalha", nome: "Batalhar", ...JOGAR, passos: ["Digite .jogar e mande.", "Aperte Procurar no mato.", "Aperte Lutar e use um golpe.", "Abra a Mochila e jogue uma Poké Ball."], fim: "Pokémon capturado!" },
      { id: "curar", nome: "Curar", ...JOGAR, passos: ["Digite .jogar e mande.", "Abra o menu e fale com a Enfermeira.", "Aperte Sim e depois Continuar."], fim: "Todo mundo curado!" },
      { id: "viajar", nome: "Viajar", cidade: true, passos: ["Escolha um lugar no mapa do site.", "Escolha Viajar até aqui.", "Veja o caminho e aperte Partir.", "Andando…"], fim: "Chegou!" },
      {
        id: "comandos",
        nome: "Comandos",
        pratica: [
          [".equipe", ["pokemon", "party", "time"]],
          [".mochila", ["bolsa", "bag", "itens", "inventario", "inventário"]],
          [".perfil", ["treinador", "trainer", "card"]],
          [".pokedex", ["dex"]],
          [".agora", ["guia", "dicas", "oquefazer", "proximo", "próximo"]],
        ],
        passos: ["Veja a sua equipe: .equipe", "Abra a mochila: .mochila", "Veja o seu cartão: .perfil", "Abra a Pokédex: .pokedex", "Ficou perdido? Mande .agora"],
        fim: "Você já sabe jogar!",
      },
    ],
  },
  {
    id: "cidade",
    nome: "Loja, PC e mochila",
    icone: "store",
    aulas: [
      { id: "loja", nome: "Poké Mart", passos: ["Fale com o Atendente.", "Compre 5 Poké Balls.", "Aperte Vender e venda a Nugget.", "Saia da loja."], fim: "Compras feitas!" },
      { id: "pc", nome: "PC", passos: ["Use o PC do Centro Pokémon.", "Guarde o Pidgey no PC.", "Agora leve ele de volta."], fim: "Pidgey voltou para a equipe!" },
      { id: "usar", nome: "Usar um item", ...MOCHILA, passos: ["Digite .mochila e mande.", "Use a Potion.", "Escolha quem vai receber."], fim: "Charmander recuperou o HP!" },
      {
        id: "atalhos",
        nome: "Atalhos",
        pratica: [[".mochila bolas", []], [".mochila usar potion 2", []], [".equipe lider 2", []], [".equipe info 1", []], [".pokedex pikachu", []]],
        passos: ["Vá direto às bolas: .mochila bolas", "Cure o 2º: .mochila usar potion 2", "Ponha ele na frente: .equipe lider 2", "Veja o resumo dele: .equipe info 1", "Busque na Pokédex: .pokedex pikachu"],
        fim: "Bem mais rápido!",
      },
      { id: "segurar", nome: "Dar para segurar", ...MOCHILA, passos: ["Digite .mochila e mande.", "Troque de bolso: Berry Pouch.", "Dê a Oran Berry ao Charmander."], fim: "Ele come sozinho na batalha!" },
    ],
  },
  {
    id: "pokemon",
    nome: "Os seus Pokémon",
    icone: "sparkles",
    aulas: [
      { id: "resumo", nome: "Resumo", ...EQUIPE, passos: ["Digite .equipe e mande.", "Abra o Resumo.", "Veja os Atributos.", "Agora veja os Golpes."], fim: "Agora você conhece o seu Pokémon!" },
      { id: "ordem", nome: "Ordem da equipe", ...EQUIPE, passos: ["Digite .equipe e mande.", "Aperte Trocar.", "Troque com o Pikachu."], fim: "O primeiro é quem entra na batalha!" },
      { id: "golpe", nome: "Golpe novo", ...MOCHILA, passos: ["Digite .mochila e mande.", "Use a Rare Candy no Squirtle.", "São 4 golpes. Esqueça o Tail Whip."], fim: "Water Gun aprendido!" },
      { id: "evoluir", nome: "Evoluir", ...MOCHILA, passos: ["Digite .mochila e mande.", "Suba o Charmander para o nível 16.", "Aperte Evoluir."], fim: "Charmeleon!" },
      { id: "pedra", nome: "Pedra de evolução", ...MOCHILA, passos: ["Digite .mochila e mande.", "Use a Thunder Stone.", "Escolha o Pikachu e use nele."], fim: "Raichu!" },
      { id: "mt", nome: "Ensinar um TM", ...MOCHILA, passos: ["Digite .mochila e mande.", "Troque de bolso: TM Case.", "Use o TM28.", "Escolha o Charmander e ensine."], fim: "Dig aprendido!" },
      { id: "ovo", nome: "Chocar um ovo", passos: ["Ande com o ovo na equipe.", "Está chocando! Continue."], fim: "Nasceu um Togepi!" },
    ],
  },
  {
    id: "batalhas",
    nome: "Batalhas",
    icone: "swords",
    aulas: [
      { id: "treinador", nome: "Treinador", passos: ["Fale com o Campista.", "Aperte Lutar.", "Água é forte contra Pedra: Water Gun.", "Vença a batalha."], fim: "Você ganhou o dinheiro dele!" },
      { id: "trocar", nome: "Trocar no meio", passos: ["Fale com o Campista.", "Fogo é fraco contra Pedra. Aperte Pokémon.", "Mande o Squirtle."], fim: "Trocar gasta o turno!" },
      { id: "dormir", nome: "Capturar melhor", passos: ["Aperte Procurar.", "Faça ele dormir: Sleep Powder.", "Jogue a Great Ball."], fim: "Dormindo é mais fácil!" },
      { id: "ginasio", nome: "Líder de Ginásio", passos: ["Desafie o Brock.", "Vença com o Water Gun.", "Receba a insígnia."], fim: "Boulder Badge!" },
      { id: "snorlax", nome: "Snorlax", passos: ["O Snorlax fecha a rota. Fale com ele.", "Toque a Poké Flute.", "Capture ele."], fim: "Caminho aberto!" },
      { id: "revanche", nome: "Vs. Seeker", passos: ["Use o VS Seeker no menu.", "Fale com quem levantou a mão."], fim: "Dá para batalhar de novo!" },
    ],
  },
  {
    id: "campo",
    nome: "Explorar Kanto",
    icone: "compass",
    aulas: [
      { id: "cortar", nome: "Cut", passos: ["Vá até a arvorezinha.", "Use o Cut nela.", "Passe por onde ela estava."], fim: "Precisa da Cascade Badge!" },
      { id: "escuro", nome: "Flash", passos: ["Está escuro! Use o Flash no menu.", "Aperte Continuar."], fim: "Agora dá para ver tudo!" },
      { id: "quebrar", nome: "Rock Smash", passos: ["Uma pedra rachada! Vá até ela.", "Use o Rock Smash.", "Passe por onde ela estava."], fim: "Caminho livre!" },
      { id: "surfar", nome: "Surf", passos: ["Vá para o sul, até a água.", "Continue para o sul."], fim: "Com o Surf, a água é caminho!" },
      { id: "voar", nome: "Fly", passos: ["Use o Fly no menu.", "Escolha Celadon City no mapa e aperte Voar."], fim: "Chegou voando!" },
      { id: "ciclovia", nome: "Cycling Road", passos: ["Aqui se anda de bicicleta. Desça.", "Agora vá para o leste."], fim: "Peça a sua na Bike Shop de Cerulean!" },
      { id: "pescar", nome: "Pescar", passos: ["Pesque com a Old Rod.", "Jogue uma Poké Ball."], fim: "Magikarp na equipe!" },
      { id: "escondido", nome: "Item escondido", passos: ["Use o Itemfinder no menu.", "Tem algo aqui! Continue.", "Pegue o item."], fim: "Muitos itens ficam escondidos!" },
      { id: "corda", nome: "Escape Rope", passos: ["Use a Escape Rope no menu.", "Aperte Continuar."], fim: "De volta à entrada da caverna!" },
    ],
  },
  {
    id: "enigmas",
    nome: "Enigmas",
    icone: "puzzle",
    aulas: [
      { id: "lixeiras", nome: "Lixeiras", enigma: true, passos: ["Ache o interruptor numa das lixeiras.", "O outro está numa lixeira vizinha."], fim: "As travas abriram!" },
      { id: "gelo", nome: "Gelo", enigma: true, passos: ["O gelo escorrega. Vá para o norte.", "Ache o caminho até a escada."], fim: "Você passou pelo gelo!" },
      { id: "setas", nome: "Setas do chão", enigma: true, passos: ["Siga as setas do chão até uma escada."], fim: "Você passou pelas setas!" },
      { id: "teleporte", nome: "Teleportes", enigma: true, passos: ["Pise num teleporte.", "Chegue à sala da Sabrina."], fim: "Você achou a Sabrina!" },
      { id: "paredes", nome: "Paredes de vidro", enigma: true, passos: ["Tem paredes que mal dá para ver. Suba.", "Chegue até o Koga."], fim: "Você achou o Koga!" },
      { id: "quiz", nome: "Quiz", enigma: true, passos: ["Responda à máquina e passe pela porta.", "Passe pela próxima porta."], fim: "Você sabe tudo!" },
      { id: "portas", nome: "Card Key", enigma: true, passos: ["Abra uma porta com a Card Key.", "Chegue ao item do outro lado."], fim: "Portas abertas!" },
      { id: "mansao", nome: "Mansão", enigma: true, passos: ["Ache a estátua e aperte o interruptor.", "As portas trocaram. Entre na sala do meio."], fim: "Passagem aberta!" },
      { id: "pedras", nome: "Strength", enigma: true, passos: ["Use o Strength na pedra.", "Empurre a pedra até o botão do chão."], fim: "A barreira abriu!" },
    ],
  },
  {
    id: "diversao",
    nome: "Diversão",
    icone: "gamepad-2",
    aulas: [
      { id: "safari", nome: "Safari Zone", passos: ["Entre na Safari Zone.", "Pague e receba 30 Safari Balls.", "Ache um Pokémon no mato.", "Jogue a Safari Ball."], fim: "Aqui não tem luta, só captura!" },
      { id: "fichas", nome: "Game Corner", passos: ["Sente num caça-níquel.", "Aposte 3 fichas.", "Pare os três rolos."], fim: "Troque as fichas por prêmios!" },
      { id: "premio", nome: "Prêmios", passos: ["Fale com o Funcionário 2.", "Escolha o Dratini.", "Confirme. O apelido é opcional."], fim: "Dratini na equipe!" },
      { id: "minijogo", nome: "Minijogos", passos: ["Escolha o Pokémon Jump.", "Seja o líder e chame a Bia.", "Entre com o Pikachu."], fim: "PULE AGORA! Aí é só apertar Pular!" },
    ],
  },
  {
    id: "raridades",
    nome: "Mais para a frente",
    icone: "star",
    aulas: [
      { id: "fossil", nome: "Fóssil", passos: ["Dê o Helix Fossil ao Cientista.", "Saia um pouco da sala.", "Volte e fale com ele."], fim: "Omanyte voltou à vida!" },
      { id: "creche", nome: "Day-Care", passos: ["Fale com a Senhora.", "Deixe o Pikachu com ela.", "Deixe também o Ditto."], fim: "Ande bastante e busque o ovo!" },
      { id: "lembrar", nome: "Lembrar um golpe", passos: ["Fale com o Homem dos cogumelos.", "Aceite e escolha o Charizard.", "Ensine o Heat Wave."], fim: "Custa um Big Mushroom!" },
      { id: "lendario", nome: "Lendário", passos: ["Fale com o Zapdos.", "Jogue a Master Ball."], fim: "Só existe um. Capriche!" },
      { id: "liga", nome: "Elite dos Quatro", passos: ["Desafie a Lorelei.", "Gelo e água? Use o Thunderbolt."], fim: "Faltam mais três e o Campeão!" },
    ],
  },
  {
    id: "amigos",
    nome: "Com os amigos",
    icone: "users",
    aulas: [
      { id: "troca", nome: "Trocar Pokémon", passos: ["Fale com a Bia no mapa.", "Aperte Trocar.", "A Bia aceitou! Ofereça o Pidgey.", "Ela ofereceu o Squirtle. Confirme."], fim: "Troca feita!" },
      { id: "desafio", nome: "Desafiar", passos: ["Fale com a Bia no mapa.", "Aperte Batalha Simples.", "Aperte Estou pronto."], fim: "Ninguém perde nada nessa batalha!" },
      { id: "aparicao", nome: "Aparição", passos: ["Um Pokémon forte apareceu. Enfrente!", "Use um golpe."], fim: "O HP que você tirou continua tirado!" },
      { id: "raid", nome: "Raid", passos: ["Entre na raid.", "Ajude a tirar o HP do chefe."], fim: "Todo dia às 13h e às 20h!" },
      {
        id: "servidor",
        nome: "No servidor",
        pratica: [
          [".missoes", ["missões", "missao", "missão", "tarefas", "quests"]],
          [".eventos", ["agenda", "surto"]],
          [".conquistas", ["conquista", "titulo", "título", "titulos", "títulos", "achievements"]],
          [".conversa", ["chat", "papo", "sequencia", "sequência"]],
        ],
        passos: ["Veja as missões do dia: .missoes", "Veja o evento de hoje: .eventos", "Ganhe títulos: .conquistas", "Conversar também conta: .conversa"],
        fim: "Tem coisa nova todo dia!",
      },
      {
        id: "competir",
        nome: "Competir",
        pratica: [[".temporada", ["season", "temporadas", "mes", "mês"]], [".ranking", ["rank", "top"]], [".torneio", ["torneios", "campeonato", "copa"]]],
        passos: ["Veja os pontos do mês: .temporada", "Veja quem está na frente: .ranking", "Entre no torneio: .torneio"],
        fim: "Boa sorte, treinador!",
      },
    ],
  },
];
export const LESSONS: Lesson[] = CHAPTERS.flatMap((chapter) => chapter.aulas);
export const chapterOf = (id: string): Chapter => CHAPTERS.find((chapter) => chapter.aulas.some((lesson) => lesson.id === id)) ?? CHAPTERS[0]!;
