/**
 * Teachy TV (teachy_tv.c, data/text/teachy_tv.h e data/text/pokedude.inc): o Poké Dude apresenta um programa de
 * dicas. Cada fala aparece na janela da TV em caixas de 2 linhas; nos 4 primeiros programas ele entra na grama da
 * Route 1 e mostra uma batalha de exemplo (battle_controller_pokedude.c), narrando por cima da tela escurecida.
 */
export interface TeachyTvProgram {
  id: string;
  /** Opção da lista do jogo (sListMenuItems). */
  label: string;
  /** Depois do "OLÁ, TREINADORES!": a explicação antes da batalha (sPokedudeTextScripts: 1ª fala do programa). */
  intro: string[];
  /** A batalha de exemplo: quem luta e a voz do Poké Dude em cada ponto do roteiro (cada parágrafo numa caixa nova). */
  demo?: { title: string; narration: string[][] };
  /** Programas sem batalha (TMs e registrar item): o que ele mostra no lugar dela. */
  middle?: string[];
  /** Depois da batalha, até o "THE END". */
  outro: string[];
  /** Tudo em páginas de texto (abertura, explicação, batalha e encerramento). */
  pages: string[][];
}

const HELLO = [
  "Ei, todos os Treinadores aí fora!\nOLÁ, TREINADORES!",
  "……… ……… ………",
  "Vamos lá, quero ouvir vocês!\nOLÁ, TREINADORES!\nSou eu, o Poké Dude!",
];

const GOODBYE = "Lembrem, Treinadores: uma boa ação por dia traz alegria que não acaba!";

type ProgramParts = Omit<TeachyTvProgram, "pages">;

function program(parts: ProgramParts): TeachyTvProgram {
  const middle = parts.demo ? ["🎬 " + parts.demo.title, ...parts.demo.narration.map((paragraphs) => paragraphs.join(" "))] : (parts.middle ?? []);
  return { ...parts, pages: [HELLO, parts.intro, middle, parts.outro] };
}

export const TEACHY_TV_PROGRAMS: readonly TeachyTvProgram[] = [
  program({
    id: "battle",
    label: "Me ensine a batalhar.",
    intro: [
      "Hoje o Poké Dude veio contar como batalhar com Pokémon!",
      "Imagine que você está passeando e, de repente, aparece um Pokémon selvagem!",
      "Cabe a você usar bem os seus Pokémon e os golpes deles para zerar o HP do adversário e conquistar a vitória!",
      "Vou mostrar ao vivo como se faz!",
      "Muito bem, lá vamos nós! Fiquem de olho no super Poké Dude Show!",
    ],
    demo: {
      title: "Rattata do Poké Dude contra um Pidgey selvagem",
      narration: [
        ["Poké Dude: Quem for mais rápido ataca primeiro."],
        ["Parece que o meu Rattata foi mais rápido que o Pidgey."],
        ["Os dois se revezam atacando e diminuindo o HP um do outro."],
        [
          "O meu Rattata zerou o HP do adversário, então ele venceu!",
          "Os Pokémon que participaram da batalha ganham pontos de experiência.",
          "Quando juntam pontos suficientes, sobem de nível.",
          "Subir de nível deixa os seus Pokémon mais fortes do que antes.",
        ],
      ],
    },
    outro: [
      "E aí, entenderam?",
      "Mesmo que o HP do seu Pokémon chegue a zero e ele não consiga mais batalhar, não se preocupe!",
      "É só levá-lo a qualquer Centro Pokémon para curar!",
      "Muito bem, até a próxima!",
      GOODBYE,
    ],
  }),
  program({
    id: "status",
    label: "O que é problema de status?",
    intro: [
      "Hoje o Poké Dude veio falar sobre problemas de status!",
      "Entre os problemas de status estão envenenamento, paralisia, sono e queimadura…",
      "Tem mais uns outros, mas todos dão muito trabalho.",
      "Com qualquer um deles, o seu Pokémon pode ficar inútil na batalha.",
      "Sabe, dói no Poké Dude ver um Pokémon sofrendo…",
      "Então, o que fazer se o seu Pokémon pegar um problema de status? Bom, eu vou mostrar!",
      "Muito bem, lá vamos nós! Fiquem de olho no super Poké Dude Show!",
    ],
    demo: {
      title: "Rattata do Poké Dude contra um Oddish selvagem",
      narration: [
        ["Poké Dude: Ih… O meu Rattata foi envenenado…", "Um Pokémon envenenado perde HP sem parar."],
        ["Se um Pokémon pegar um problema de status, cure na hora."],
        ["Mas usar um item num Pokémon gasta um turno.", "Agora é a vez do adversário!"],
        ["Eba! Conseguimos vencer!"],
      ],
    },
    outro: [
      "Envenenamento e paralisia não passam depois da batalha.",
      "Um Pokémon envenenado perde HP até enquanto você anda.",
      "Cure esses problemas logo. Use um item ou vá a um Centro Pokémon.",
      "Não foi difícil, né? Muito bem, até a próxima!",
      GOODBYE,
    ],
  }),
  program({
    id: "matchups",
    label: "O que é vantagem de tipo?",
    intro: [
      "Todo mundo sabe o que são vantagens de tipo?",
      "Os Pokémon e os golpes deles são de certos tipos. Por exemplo, existem os tipos Planta e Água.",
      "Você precisa pensar no tipo do golpe usado para atacar… e no tipo do Pokémon atingido.",
      "Dependendo de como esses dois tipos se combinam, o dano muda. Tudo depende de a combinação ser boa ou ruim.",
      "Se você não entender como as vantagens funcionam, as batalhas vão ser difíceis.",
      "Então vou mostrar exatamente o que eu quero dizer. Muito bem, lá vamos nós! Fiquem de olho no super Poké Dude Show!",
    ],
    demo: {
      title: "Poliwag e Butterfree do Poké Dude contra um Oddish selvagem",
      narration: [
        [
          "Poké Dude: O golpe Bubble é do tipo Água.",
          "O Oddish atingido é um Pokémon do tipo Planta/Veneno.",
          "O ataque de Água é absorvido pelo Pokémon de Planta…",
          "Por isso o golpe não é muito eficaz e causa só metade do dano normal.",
        ],
        ["Ih, isso não é bom!", "O Absorb que você acabou de ver é um golpe de Planta.", "O Poliwag é do tipo Água.", "Então o Absorb fica super eficaz e causa o dobro do dano."],
        ["Com essa combinação vai ser difícil vencer…", "Vamos trocar de Pokémon!"],
        ["Trocar de Pokémon gasta um turno.", "Agora é a vez do adversário."],
        [
          "O Butterfree é do tipo Inseto/Voador.",
          "Contra esse Pokémon, um ataque de Planta…",
          "…causa só metade do dano normal num Pokémon de Inseto…",
          "…e também só metade num Pokémon Voador.",
          "Então o Butterfree, por ser Inseto/Voador, recebe só um quarto do dano normal.",
        ],
        ["O Oddish é do tipo Planta/Veneno.", "Um ataque Voador ou Psíquico é super eficaz contra ele.", "Esse tipo de ataque causa o dobro do dano normal.", "Muito bem, lá vamos nós!"],
        ["É! Vencemos!"],
      ],
    },
    outro: [
      "Dá para lançar um ataque que cause muito dano?",
      "O Pokémon adversário é uma ameaça para o seu?",
      "Existe alguma chance de ele ter golpes terrivelmente fortes?",
      "Preste atenção às vantagens de tipo para levar a melhor!",
      "Muito bem, até a próxima!",
      "Ah, e com o Poké Dude, que é do tipo Legal, crianças do tipo Incrível como você combinam perfeitamente!",
      "Lembrem: uma boa ação por dia traz alegria que não acaba!",
    ],
  }),
  program({
    id: "catching",
    label: "Quero capturar Pokémon.",
    intro: [
      "Hoje o Poké Dude vai mostrar como capturar Pokémon!",
      "Imagine só… Um Pokémon maneiríssimo aparecendo de repente na natureza!",
      "Ah, você quer! Não consegue evitar! Você precisa capturar! Precisa ter ele!",
      "Vou mostrar como fazer isso acontecer!",
      "Muito bem, lá vamos nós! Fiquem de olho no super Poké Dude Show!",
    ],
    demo: {
      title: "Butterfree do Poké Dude contra um Jigglypuff selvagem",
      narration: [
        ["Poké Dude: Quando for capturar um Pokémon, não jogue Poké Balls logo de cara.", "Primeiro enfraqueça ele, diminuindo o HP."],
        ["Pronto, isso já deve bastar.", "Mas, se der, o melhor é o alvo estar com um problema de status.", "Por exemplo, ele fica mais fácil de capturar dormindo ou paralisado."],
        [
          "Assim o Pokémon fica bem mais fácil de capturar!",
          "Ah, sim: se você paralisar um Pokémon, não dá para fazer ele dormir por cima da paralisia.",
          "Ou seja, problemas de status não se acumulam, tá?",
        ],
        ["Certo! Deixa eu jogar a minha Poké Ball!"],
        ["Antes de jogar uma Poké Ball, pense na condição e no tipo do Pokémon e escolha a Ball que funcionaria melhor."],
      ],
    },
    outro: ["Se a primeira Poké Ball não capturar o Pokémon, não desista!", "Continue jogando Poké Balls… Uma hora vai dar certo!", "Muito bem, até a próxima!", GOODBYE],
  }),
  program({
    id: "tms",
    label: "Me ensine sobre TMs.",
    intro: [
      "Ei, pessoal! Todo mundo tem TMs?",
      "Uma TM, Máquina Técnica, é um item incrível!",
      "Ela ensina a um Pokémon um golpe que ele talvez não aprenda subindo de nível!",
      "Não é ótimo? Que mundo prático o nosso!",
      "Abra o TM Case e veja as TMs que você tem. Dá para ver cada uma em detalhe, também.",
    ],
    middle: [
      "Normal, Água, Planta… As TMs também têm tipos.",
      "Veja o tipo e ensine a um Pokémon que combine bem. Por exemplo, Water Pulse é bom para Pokémon do tipo Água. Bullet Seed é um golpe que a maioria dos Pokémon de Planta aprende.",
      "Tem mais uma coisa! Não olhe só o tipo, leia a descrição também. Ela dá dicas de quais Pokémon podem aprender o golpe.",
      "Por exemplo, um golpe como Focus Punch. Não parece algo que um pássaro ou um peixe aprenda. Então tente usar em Pokémon com braços que saibam dar socos!",
    ],
    outro: ["Nossa, falei muito hoje!", "Muito bem, até a próxima!", GOODBYE],
  }),
  program({
    id: "register",
    label: "Como registro um item?",
    intro: [
      "A mochila de um Treinador tem um monte de funções práticas e espertas!",
      "Veja os itens do bolso de Itens-chave, por exemplo. Dá para usar um item-chave sem abrir a mochila toda vez.",
      "Por exemplo, vamos fingir que eu tenho uma Teachy TV na mochila.",
      "Posso registrar ela para usar na hora, e vou mostrar como!",
      "Muito bem, lá vamos nós! Fiquem de olho no meio-super Poké Dude Show!",
    ],
    middle: ["E agora a sua Teachy TV está registrada."],
    outro: [
      "Como usar? Bom, funciona assim: o item registrado do bolso de Itens-chave aparece direto nas opções do mapa, como a Bicycle e as varas de pescar, sem abrir a mochila.",
      "Assim você tem a Teachy TV a um clique de distância. Basta apertar um botão para me ver!",
      "Tanta atenção assim me deixa até meio sem graça!",
      "Muito bem, até a próxima!",
      GOODBYE,
    ],
  }),
];

/** O "OLÁ, TREINADORES!" do começo de todo programa. */
export const TEACHY_TV_HELLO: readonly string[] = HELLO;

/** gTeachyTvString_Cancel: a última opção da lista desliga a TV. */
export const TEACHY_TV_CANCEL = "CANCELAR";

/** Sem o TM Case, a lista do jogo não tem os programas de TMs e de registrar itens. */
export function teachyTvPrograms(hasTmCase: boolean): TeachyTvProgram[] {
  return TEACHY_TV_PROGRAMS.filter((entry) => hasTmCase || (entry.id !== "tms" && entry.id !== "register"));
}
