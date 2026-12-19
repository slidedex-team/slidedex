/**
 * "Como o bot funciona": o que o SlideDex faz diferente do Game Boy (as setas, os menus e os comandos do Discord).
 * Não é texto do jogo: entra só como um tópico a mais da AJUDA, escrito para o Discord. {P} é o prefixo dos comandos.
 */
export type BotHelpGroup = "field" | "battle" | "menu";

export interface BotHelpItem {
  id: string;
  title: string;
  body: string;
  groups: BotHelpGroup[];
}

export const BOT_HELP_TOPIC = { title: "Como o bot funciona", description: "Os botões, os menus e os comandos do\njogo no Discord." };

export const BOT_HELP: BotHelpItem[] = [
  {
    id: "arrows",
    title: "As setas e o Procurar",
    body: "As setas andam meia tela para o lado escolhido.\nProcurar anda pelo mato (ou pela água, surfando) por até 30 segundos atrás de Pokémon selvagens.",
    groups: ["field"],
  },
  {
    id: "go",
    title: "Para onde ir? O que fazer?",
    body: "O menu embaixo do mapa lista o que dá para alcançar: portas, saídas, pessoas, placas e itens. Escolha um e você vai a pé até lá e conversa, examina ou entra.",
    groups: ["field"],
  },
  {
    id: "menu",
    title: "O Menu do mapa",
    body: "O Menu embaixo do mapa traz os golpes de campo da equipe (Cut, Surf, Fly…), os itens registrados, as Opções e esta Ajuda.",
    groups: ["field"],
  },
  {
    id: "thread",
    title: "O seu tópico de jogo",
    body: "/jogar abre o tópico Jogo de <nome>, só para o seu jogo: a tela, as batalhas e os avisos ficam lá, e o canal fica para a conversa. Abrir de novo apaga a tela anterior.",
    groups: ["field", "menu"],
  },
  {
    id: "journey",
    title: "Viajar pelo site",
    body: "As viagens começam no mapa do site: clique num lugar e escolha Viajar até aqui (o botão Viajar pelo site abre o mapa). A viagem para nos Treinadores e Pokémon do caminho e avisa no seu tópico.",
    groups: ["field"],
  },
  {
    id: "notify",
    title: "Avisos do jogo",
    body: "Nas Opções do /jogar, escolha onde chegam os avisos (paradas da viagem, lembretes, o cabo ligado): no seu tópico, por mensagem direta ou desligados.",
    groups: ["menu"],
  },
  {
    id: "commands",
    title: "Equipe, Mochila e Pokédex",
    body: "Ficam em comandos de barra, numa mensagem só sua: /equipe, /mochila, /pokedex e /perfil (o cartão de Treinador). Os com ponto, como {P}equipe, também valem.",
    groups: ["field", "menu"],
  },
  {
    id: "party",
    title: "A equipe pela posição",
    body: "Os comandos usam a posição na equipe (1 a 6), e o Discord mostra a sua equipe para escolher: /equipe info abre o resumo, /equipe lider põe em primeiro, /equipe posicao troca dois de lugar e /mochila usar usa um item.",
    groups: ["field", "menu"],
  },
  {
    id: "save",
    title: "Salvar o jogo",
    body: "Não precisa salvar: o bot guarda o seu progresso sozinho a cada passo. É só usar /jogar para continuar de onde parou.",
    groups: ["field", "menu"],
  },
  {
    id: "pc",
    title: "O PC",
    body: "Para guardar ou retirar Pokémon e itens, vá até o PC de um Centro Pokémon (ou o do seu quarto) pelo {P}jogar.",
    groups: ["menu"],
  },
  {
    id: "buttons",
    title: "Os botões da batalha",
    body: "Lutar, Mochila, Pokémon e Fugir são o menu da batalha. A animação mostra o turno e depois vira a imagem parada, com o botão Rever o turno.",
    groups: ["battle"],
  },
  {
    id: "scene",
    title: "Cena de batalha",
    body: "Nas Opções do {P}jogar, desligue a Cena de batalha: os turnos vêm só na imagem parada, sem as animações dos golpes, e o jogo fica mais rápido.",
    groups: ["battle", "menu"],
  },
  {
    id: "lost",
    title: "A batalha sumiu?",
    body: "/batalha, usado no seu tópico de jogo, manda a sua batalha de novo lá, do jeito que ela estava.",
    groups: ["battle"],
  },
  {
    id: "friends",
    title: "Batalhar e trocar com amigos",
    body: "No {P}jogar, quem está perto no mapa aparece como Falar com <nome>: dá para batalhar (simples ou dupla, sem perder nada) ou trocar Pokémon. A sala abre no seu tópico e o outro jogador entra nele. O Cable Club e a Union Room ficam no 2º andar dos Centros.",
    groups: ["field", "battle"],
  },
];
