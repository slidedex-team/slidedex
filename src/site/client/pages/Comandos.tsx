import type { ReactNode } from "react";
import { Icon } from "../components/Icon.js";
import { toast } from "../components/Toasts.js";
import { Heading, Page, PageHeader, Window } from "../components/Window.js";
import { useTitle } from "../hooks/usePage.js";
import { Link } from "../router.js";

/** [título, ícone, [comando, como usar, exemplo com ponto, apelidos, o que faz]] */
const COMMAND_GROUPS: [string, string, [string, string, string, string, string][]][] = [
  [
    "Começar",
    "sparkles",
    [
      ["cadastro", "", ".cadastro", "iniciar, start, registrar", "Cria o seu treinador: menino ou menina e o relógio do jogo."],
      ["jogar", "", ".jogar", "jogo, mapa, play", "Abre o jogo no seu tópico de jogo, no ponto onde você parou: o mapa, as setas para andar e o menu com o que está na tela. Abrir de novo apaga a tela anterior."],
    ],
  ],
  [
    "Seus Pokémon",
    "heart-pulse",
    [
      ["equipe ver", "", ".equipe", "pokemon, party, time", "Mostra a sua equipe (até 6), como o POKéMON do menu do jogo: escolha o Pokémon no menu e veja o resumo ou o item dele. Para guardar ou tirar Pokémon, use o PC do Centro Pokémon, onde também dá para dar nome e papel de parede a cada caixa, como no jogo."],
      ["equipe info", "[posicao:]", ".equipe info 2", "equipe resumo", "Mostra o resumo do Pokémon nessa posição da equipe (1 a 6). Sem a posição, um menu pergunta qual."],
      ["equipe lider", "posicao:", ".equipe lider 3", "equipe primeiro", "Põe esse Pokémon em primeiro na equipe."],
      ["equipe posicao", "de: para:", ".equipe posicao 1 2", "equipe posição, equipe pos", "Troca dois Pokémon da equipe de lugar. Não vale no meio de uma batalha, troca, conversa ou viagem andando."],
      ["equipe item", "posicao:", ".equipe item 1", "pokemon item", "Dá um item da mochila para esse Pokémon segurar ou tira o que ele segura."],
      ["estado", "", ".estado", "status, condição, efeitos", "Mostra só os efeitos valendo agora: quantos passos faltam no Repel (e se outro entra quando acabar), quem está envenenado (e quando perde o próximo HP), paralisado, dormindo, queimado, congelado ou desmaiado, a Safari Zone e os ovos. No mapa do site, o botão do coração mostra o mesmo, sem cobrir o mapa."],
      ["pokedex", "[especie:]", ".pokedex pikachu", "dex", "Abre a sua Pokédex: vistos, capturados, listas, habitats e a página de cada Pokémon. Funciona depois que o Prof. Oak te entrega a Pokédex."],
    ],
  ],
  [
    "Itens e batalha",
    "backpack",
    [
      ["mochila ver", "[bolso:]", ".mochila", "bolsa, bag, itens, inventario", "Abre a mochila: escolha o bolso e o item nos menus, leia a descrição e só então use ou dê a um Pokémon."],
      ["mochila usar", "item: [posicao:]", ".mochila usar potion 1", "bolsa usar, bag use", "Usa um item direto num Pokémon da equipe (fora de batalha): com a posição (1 a 6), já usa nesse Pokémon. Sem a posição, a equipe pergunta em qual. Nas TMs e HMs ensina o golpe: a equipe mostra quem é APTO! e o botão é Ensinar (a HM não se gasta)."],
      ["batalha", "", ".batalha", "b, battle", "Mostra de novo a sua batalha em andamento."],
    ],
  ],
  [
    "Treinador e outros",
    "user-round",
    [
      ["agora", "", ".agora", "guia, dicas, proximo", "Mostra o que fazer agora: o próximo passo da história, o que vale hoje (evento, missões e temporada) e dicas do que você ainda não experimentou."],
      ["perfil", "[jogador:]", ".perfil @usuário", "treinador, card", "Mostra o seu Cartão de Treinador ou o de outra pessoa."],
      ["relogio", "", ".relogio", "hora, clock", "Mostra o relógio do jogo."],
      ["missoes", "", ".missoes", "missões, tarefas, quests", "Mostra as suas 3 missões do dia e as 3 da semana, com o progresso, os prêmios e o Pokémon da semana."],
      ["conquistas", "", ".conquistas", "titulo, títulos", "Mostra as suas conquistas e deixa escolher uma como título no Cartão de Treinador."],
      ["eventos", "", ".eventos", "agenda, surto", "Mostra o evento de agora (Surto, Chuva de Brilho ou EXP em Dobro) e a agenda dos próximos."],
      ["conversa", "", ".conversa", "chat, papo, sequencia", "Mostra o que a conversa no chat já fez pelo seu jogo: a sequência de dias, a amizade de hoje, o placar da semana e a Hora do Rush."],
      ["torneio", "[ação:]", ".torneio", "campeonato, copa", "Mostra o torneio do servidor: as inscrições, a chave da rodada com a sua partida ou o último campeão. Use .torneio entrar para se inscrever e .torneio jogar para abrir a sala com o adversário (1 contra 1, nível 50). Quem gerencia o servidor abre com .torneio abrir."],
      ["temporada", "", ".temporada", "season, mes", "Mostra a temporada do mês: os seus pontos e a sua posição no servidor, o pódio de agora, quanto cada coisa vale e os prêmios."],
      ["ranking", "[categoria:]", ".ranking", "rank, top", "Mostra o ranking dos treinadores do servidor, com a categoria no menu."],
      ["site", "", ".site", "website, link", "Manda o link deste site."],
      ["oak", "pergunta:", ".oak como pego a bicicleta?", "professor, perguntar", "Pergunte ao Prof. Oak como jogar o SlideDex. Ele só responde sobre o jogo, com os comandos e o guia daqui."],
      ["ajuda", "[comando:]", ".ajuda", "help, comandos", "Lista os comandos ou explica um deles."],
    ],
  ],
];

const C = ({ children }: { children: ReactNode }) => <code className="rounded bg-bg-2 px-1.5 py-0.5 font-semibold text-red-ink">{children}</code>;

const STEPS: [string, ReactNode][] = [
  ["Crie o seu treinador", <>Use <C>.cadastro</C> num canal onde o SlideDex está, escolha menino ou menina e acerte o relógio do jogo. Perdeu o rumo? <C>.agora</C> mostra o próximo passo da história e o que vale a pena experimentar.</>],
  ["Abra o jogo", <>Use <C>.jogar</C>. O bot abre o seu tópico <b>Jogo de &lt;seu nome&gt;</b> no canal de jogo do servidor (ou reaproveita o que já existe) e a tela do jogo aparece lá, com a imagem do mapa, as setas e um menu com o que está na tela: pessoas para conversar, placas, portas e saídas. A tela, as batalhas, a loja, o PC e os avisos ficam no tópico, e o canal fica para a conversa. Abrir de novo apaga a tela anterior.</>],
  ["Ande pelo mapa", <>As setas andam meia tela para cada lado; seguindo em frente até uma porta, escada ou saída da cidade, você passa direto por ela. No menu, escolha um destino e o personagem vai andando até lá. No mato, a caminhada pode ser interrompida por um Pokémon selvagem, e o botão <b>Procurar</b> faz a rodada no mato (vai e volta até aparecer um Pokémon, por até 30 segundos).</>],
  ["Escolha nos menus, aja nos botões", <>Mochila, equipe, loja, PC, Pokédex, Fame Checker, Teachy TV, ranking e as perguntas dos NPCs usam menus de seleção: escolher só mostra o item ou o Pokémon com a descrição, e o botão embaixo faz a ação (<b>Usar</b>, <b>Comprar</b>, <b>Levar para a equipe</b>, <b>Assistir</b>…). Listas grandes têm os botões de página anterior e próxima, e para sair de uma tela há um botão com o destino (Mochila, Menu do PC, Voltar).</>],
  ["Viaje a pé pelo site", <>As viagens começam só pelo site (o botão <b>Viajar pelo site</b> embaixo do mapa do <C>.jogar</C> abre ele). Entre com o Discord, abra o <Link className="link" to="/mapa?eu=1">mapa</Link> e clique em qualquer ponto (ou use o botão direito): o menu do ponto tem <b>Viajar até aqui</b>, que vale até para lugares que você ainda não visitou, se o caminho já estiver aberto no seu jogo. Antes de partir aparecem o traçado, o tempo, os passos e o que tem no caminho (treinadores que veem a rota, cenas da história, passos no mato, cavernas e Centros Pokémon); se não der para chegar, o site diz o que falta (um golpe como Cut ou Surf, ou um caminho ainda fechado pela história). No Discord, <C>.viagem</C> mostra a viagem em andamento. A viagem anda sozinha, na mesma velocidade de andar pelos botões (correndo, surfando ou de Bicycle quando dá), e, quando aparece um Pokémon selvagem, um treinador ou uma cena da história, o aviso chega no seu tópico de jogo (ou na DM, como você escolheu). Dá para usar Repel no caminho, continuar depois da parada ou cancelar. <b>Conversar adianta:</b> cada mensagem sua no chat encurta a viagem em 15 segundos, e responder ou mencionar alguém vale 30 (no máximo uma a cada 30 segundos). Na parada do Pokémon selvagem dá para <b>Fugir</b> direto (com a chance do jogo) e, depois da batalha, a viagem continua sozinha; a chegada mostra o diário da viagem. Com a equipe fraca (alguém desmaiado ou menos de 35% do HP), a viagem passa antes no <b>Centro Pokémon do caminho</b> e cura todo mundo. Dá para montar uma <b>fila de destinos</b> (até 3): ao chegar, a viagem segue sozinha para o próximo. Viajando, um ponto clicado no mapa entra na fila. O caminho aparece desenhado e o seu personagem anda nele até a chegada. Cada passo conta no ranking de <b>Passos andados</b>.</>],
  ["Escolha o estilo de batalha", <>Em <b>Opções</b> (no menu "Para onde ir? O que fazer?" do <C>.jogar</C>), como no OPTION do jogo: <b>TROCAR (Shift)</b> pergunta se você quer trocar de Pokémon quando o treinador vai mandar o próximo, e <b>FIXO (Set)</b> não pergunta.</>],
  ["Personagem", <>Quem joga com a Leaf monta a própria foto de treinadora em <Link className="link" to="/personagem">Personagem</Link> (no menu da sua conta ou no seu perfil): roupa, cabelo, chapéu e sapatos, cada um com as cores que quiser (pele, olhos, cabelo, a parte de cima e a de baixo da roupa e o sapato). Ao salvar, a foto nova aparece no Cartão de Treinador, nas batalhas entre jogadores, no Hall da Fama e no site, e o boneco do mapa veste o mesmo visual em todas as direções, andando, correndo, de Bicycle e surfando (no <C>.jogar</C>, no mapa do site e nas listas). As costas na batalha continuam com o desenho do jogo. Quem joga com o Red monta o visual dele na mesma tela (roupa, cabelo, chapéu, sapato e cores), na foto e no boneco do mapa.</>],
  ["Escolha onde chegam os avisos", <>Em <b>Opções</b>, <b>Avisos do jogo</b> decide onde chegam as paradas e a chegada da viagem e os lembretes: no seu tópico (marcando você), por mensagem direta ou desligados. Enquanto você joga, a tela só se atualiza, sem marcar.</>],
  ["Deixe o Repel e os treinadores no automático", <>Também em <b>Opções</b>: o <b>Repel automático</b> usa outro Repel igual ao último quando o efeito acaba, e o <b>Evitar treinadores</b> faz a viagem desviar da visão de quem você ainda não enfrentou, batalhando só com os treinadores que fecham o caminho.</>],
  ["Converse no chat", <>Conversar move o jogo: cada mensagem sua num servidor com o bot conta (uma a cada 30 segundos, com pelo menos 8 letras, sem repetir), e responder ou mencionar alguém vale o dobro. Ela adianta a viagem, conta 64 passos para os ovos, dá amizade ao primeiro da equipe (até 30 por dia), cumpre a meta do dia (5 mensagens fazem a sequência andar, com dinheiro todo dia, Rare Candy a cada 7 dias e Master Ball a cada 30) e soma pontos na semana do servidor (o pódio ganha prêmio na segunda). Com 40 mensagens de 3 pessoas em meia hora começa a <b>Hora do Rush</b>: 20 minutos valendo o dobro. E quando o papo de um canal anima, aparece um <b>Pokémon selvagem</b> no chat: quem clicar primeiro em Batalhar enfrenta ele no próprio jogo, com o nível acompanhando a equipe. O <C>.conversa</C> mostra tudo.</>],
  ["Cumpra missões", <>Todo dia você tem 3 missões e toda semana mais 3 (capturar, derrotar selvagens, vencer treinadores, viajar, conversar…), com prêmio na hora e bônus por fechar todas. Uma delas é sempre o <b>Pokémon da semana</b>, que aparece mais nos selvagens do chat. As conquistas viram títulos no seu Cartão de Treinador. Veja em <C>.missoes</C> e <C>.conquistas</C>.</>],
  ["Enfrente as aparições", <>De 2 a 3 vezes por dia, um Pokémon forte (Snorlax, Lapras, Dragonite…) aparece num lugar de Kanto para todo mundo do servidor. O aviso chega no canal de avisos, aqui no site e no <Link className="link" to="/mapa">mapa</Link>, que mostra o HP dele ao vivo. Vá até lá no <C>.jogar</C> e use o botão <b>Enfrentar</b>: uma batalha por vez, e quem foge ou perde deixa ele com o HP que sobrou para o próximo. Quem captura ou derrota ganha pontos na temporada, e quem ajudou a tirar o HP ganha a parte dele.</>],
  ["Entre nas raids", <>Todo dia às 13h e às 20h, um chefe com várias barras de HP aparece num lugar de Kanto para o servidor. O aviso sai 15 minutos antes no canal, aqui no site e no <Link className="link" to="/mapa">mapa</Link>. Vá até lá no <C>.jogar</C> e use <b>Entrar na raid</b>: até 8 treinadores batalham ao mesmo tempo, cada um na sua batalha, tirando o HP do mesmo chefe. Não dá para capturar, e o prêmio é só EXP: de 1 a 3 vezes a de derrotar ele, conforme o HP que você tirou.</>],
  ["Dispute a temporada", <>Todo mês tem uma temporada: capturar, vencer treinadores, cumprir missões, desbloquear conquistas, ganhar insígnias e vencer outros jogadores dão pontos (shiny vale mais 10). No dia 1º o pódio de cada servidor ganha dinheiro e Rare Candy, e todo mundo volta ao zero. Veja em <C>.temporada</C> e na aba Temporada do <Link className="link" to="/ranking">Ranking</Link>.</>],
  ["Aproveite os eventos", <>Todo dia tem evento no jogo de todo mundo: das 19h às 23h nos dias de semana e do meio-dia às 23h no fim de semana. No <b>Surto</b>, metade dos Pokémon do mato de um lugar são de uma espécie que o FireRed não tem por lá; na <b>Chuva de Brilho</b>, shiny fica 8 vezes mais comum; na <b>EXP em Dobro</b>, as batalhas dão o dobro de EXP. O aviso sai no canal de avisos do servidor, e o <C>.eventos</C> mostra a agenda.</>],
  ["Siga a história", <>Tente sair de Pallet Town pela Route 1 e o Prof. Oak te leva ao laboratório para escolher o seu primeiro Pokémon. Leve a encomenda do Poké Mart de Viridian City para ele e ganhe a Pokédex. Depois vêm os 8 ginásios, a Liga Pokémon e as Sevii Islands.</>],
];

/** Clicar num comando copia o comando para colar no Discord. */
async function copy(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    toast("Copiado: " + text + ". Cole no Discord.", { icon: "copy" });
  } catch {
    toast("Não deu para copiar. Digite " + text + " no Discord.", { icon: "copy" });
  }
}

/** Como jogar: os passos do cadastro ao primeiro Pokémon e, do lado, os comandos (clique copia). */
export default function Comandos() {
  useTitle("Como jogar");
  return (
    <Page>
      <PageHeader title="Como jogar">
        Do cadastro ao primeiro Pokémon em poucos minutos. O prefixo dos comandos é o ponto: <C>.jogar</C>.
      </PageHeader>
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-8">
        <ol className="grid gap-3">
          {STEPS.map(([title, text], index) => (
            <li key={title} className="win grid grid-cols-[auto_minmax(0,1fr)] gap-3.5 p-4 md:gap-4 md:px-5">
              <span className="grid size-10 place-items-center rounded-md border-2 border-frame bg-red pixel-2 text-white shade-top">{index + 1}</span>
              <div className="min-w-0">
                <h3 className="mb-1.5 pt-2 text-read md:pt-0.5 md:pixel-2">{title}</h3>
                <p className="text-read leading-relaxed text-ink-2 [&_b]:font-semibold [&_b]:text-ink">{text}</p>
              </div>
            </li>
          ))}
        </ol>
        <Window as="aside" aria-label="Comandos" className="lg:sticky lg:top-[calc(var(--head)+16px)] lg:max-h-[calc(100dvh-var(--head)-32px)] lg:overflow-y-auto">
          {COMMAND_GROUPS.map(([title, icon, rows]) => (
            <section key={title} className="mb-4 last:mb-0">
              <Heading level={3} className="gap-2 [&_.i]:size-4 [&_.i]:text-red">
                <Icon name={icon} />
                {title}
              </Heading>
              <div className="grid gap-1">
                {rows.map(([command, , dotted, aliases, description]) => (
                  <button
                    key={command}
                    type="button"
                    onClick={() => void copy(dotted)}
                    data-tip={"Também: " + aliases.split(", ").map((alias) => "." + alias).join(", ")}
                    className="group grid grid-cols-[minmax(0,1fr)_auto] gap-x-2 rounded-md px-2.5 py-2 text-left hover:bg-bg-2"
                  >
                    <code className="text-read font-bold text-red-ink">{dotted}</code>
                    <Icon name="copy" className="size-4! text-ink-3 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100" />
                    <span className="col-span-2 text-read leading-snug text-ink-2">{description}</span>
                  </button>
                ))}
              </div>
            </section>
          ))}
        </Window>
      </div>
    </Page>
  );
}
