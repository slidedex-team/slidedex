import type { ReactNode } from "react";
import { Icon } from "../components/Icon.js";
import { HelpTabs } from "../components/Tabs.js";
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
      ["cadastro", "", ".cadastro", "iniciar, start, registrar", "Cria o seu treinador."],
      ["jogar", "", ".jogar", "jogo, mapa, play", "Abre o jogo de onde você parou."],
    ],
  ],
  [
    "Seus Pokémon",
    "heart-pulse",
    [
      ["equipe ver", "", ".equipe", "pokemon, party, time", "Mostra a sua equipe."],
      ["equipe info", "[posicao:]", ".equipe info 2", "equipe resumo", "Mostra o resumo de um Pokémon."],
      ["equipe lider", "posicao:", ".equipe lider 3", "equipe primeiro", "Põe um Pokémon em primeiro."],
      ["equipe posicao", "de: para:", ".equipe posicao 1 2", "equipe posição, equipe pos", "Troca dois Pokémon de lugar."],
      ["equipe item", "posicao:", ".equipe item 1", "pokemon item", "Dá ou tira o item que ele segura."],
      ["estado", "", ".estado", "status, condição, efeitos", "Mostra o Repel, os envenenados e os ovos."],
      ["pokedex", "[especie:]", ".pokedex pikachu", "dex", "Abre a sua Pokédex, depois que o Prof. Oak te entrega."],
    ],
  ],
  [
    "Itens e batalha",
    "backpack",
    [
      ["mochila ver", "[bolso:]", ".mochila", "bolsa, bag, itens, inventario", "Abre a mochila."],
      ["mochila usar", "item: [posicao:]", ".mochila usar potion 1", "bolsa usar, bag use", "Usa um item direto num Pokémon."],
      ["batalha", "", ".batalha", "b, battle", "Mostra de novo a batalha em andamento."],
    ],
  ],
  [
    "Treinador e outros",
    "user-round",
    [
      ["agora", "", ".agora", "guia, dicas, proximo", "Diz o próximo passo da história."],
      ["perfil", "[jogador:]", ".perfil @usuário", "treinador, card", "Mostra o seu Cartão de Treinador ou o de alguém."],
      ["relogio", "", ".relogio", "hora, clock", "Mostra o relógio do jogo."],
      ["missoes", "", ".missoes", "missões, tarefas, quests", "Mostra as missões do dia e da semana."],
      ["conquistas", "", ".conquistas", "titulo, títulos", "Mostra as conquistas e troca o seu título."],
      ["eventos", "", ".eventos", "agenda, surto", "Mostra o evento de agora e a agenda."],
      ["conversa", "", ".conversa", "chat, papo, sequencia", "Mostra o que o chat já rendeu no seu jogo."],
      ["torneio", "[ação:]", ".torneio", "campeonato, copa", "Mostra o torneio. Com entrar, você se inscreve."],
      ["temporada", "", ".temporada", "season, mes", "Mostra os seus pontos do mês e o pódio."],
      ["ranking", "[categoria:]", ".ranking", "rank, top", "Mostra o ranking do servidor."],
      ["site", "", ".site", "website, link", "Manda o link do site."],
      ["oak", "pergunta:", ".oak como pego a bicicleta?", "professor, perguntar", "Responde dúvidas sobre o jogo."],
      ["ajuda", "[comando:]", ".ajuda", "help, comandos", "Lista os comandos ou explica um deles."],
    ],
  ],
];

const C = ({ children }: { children: ReactNode }) => <code className="rounded bg-bg-2 px-1.5 py-0.5 font-semibold text-red-ink">{children}</code>;

/** O que as aulas não mostram: cada assunto abre com um clique. */
const MORE: [string, string, ReactNode][] = [
  ["footprints", "Viagem", <>O caminho precisa estar aberto no seu jogo; se não der para chegar, o site diz o que falta. Na parada do Pokémon selvagem dá para <b>Fugir</b> direto, e com a equipe fraca a viagem passa antes num Centro Pokémon. Ao montar a rota, dá para pôr até 3 destinos na fila e usar Repel. <C>.viagem</C> mostra como ela está.</>],
  ["message-square-quote", "Conversar no chat", <>Cada mensagem (uma a cada 30 segundos) adianta a viagem em 15 segundos, conta 64 passos para os ovos e dá amizade ao primeiro da equipe. Responder ou mencionar alguém vale o dobro. Cinco mensagens no dia mantêm a sequência, que dá prêmio. Às vezes aparece um Pokémon selvagem no chat: quem clicar primeiro batalha. <C>.conversa</C> mostra tudo.</>],
  ["check", "Missões e conquistas", <>São 3 missões por dia e 3 por semana, com prêmio na hora. As conquistas viram título no Cartão de Treinador. Veja em <C>.missoes</C> e <C>.conquistas</C>.</>],
  ["swords", "Aparições e raids", <>Aparições são 2 ou 3 por dia: um Pokémon forte num lugar de Kanto, para quem chegar primeiro capturar. As raids são às 13h e às 20h: até 8 treinadores contra o mesmo chefe, valendo EXP. Vá até o lugar que aparece no <Link className="link" to="/mapa">mapa</Link> e use <b>Enfrentar</b> ou <b>Entrar na raid</b>.</>],
  ["zap", "Eventos", <>Das 19h às 23h, e a partir do meio-dia no fim de semana. <b>Surto</b>: Pokémon de fora num lugar. <b>Chuva de Brilho</b>: shiny 8 vezes mais comum. <b>EXP em Dobro</b>: batalhas valem o dobro. A agenda está em <C>.eventos</C>.</>],
  ["trophy", "Temporada", <>Capturar, vencer, cumprir missões e ganhar insígnias dão pontos. No dia 1º o pódio do servidor ganha dinheiro e Rare Candy, e a contagem recomeça. Veja no <Link className="link" to="/ranking">Ranking</Link> ou em <C>.temporada</C>.</>],
  ["layers", "Opções do jogo", <>No menu do <C>.jogar</C>, em <b>Opções</b>: o estilo de batalha (TROCAR ou FIXO), onde chegam os avisos (no tópico, na DM ou desligados), o Repel automático e o Evitar treinadores, que desvia a viagem de quem você ainda não enfrentou.</>],
  ["shirt", "Personagem", <>Em <Link className="link" to="/personagem">Personagem</Link> você troca roupa, cabelo, chapéu, sapatos e cores. Vale na foto, no mapa e no Discord.</>],
  ["book", "História", <>Saia de Pallet Town pela Route 1 e o Prof. Oak te dá o primeiro Pokémon. Leve a encomenda de Viridian City para ele e ganhe a Pokédex. Depois vêm os 8 ginásios, a Liga Pokémon e as Sevii Islands. Se se perder, use <C>.agora</C>.</>],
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

/** O que mais existe no jogo e, do lado, os comandos (clique copia). As aulas ficam em /tutorial. */
export default function Comandos() {
  useTitle("Comandos");
  return (
    <Page>
      <PageHeader title="Comandos" aside={<HelpTabs active="comandos" />}>
        Escolha um comando para copiar e cole no Discord.
      </PageHeader>
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-8">
        <section>
          <h2 className="mb-4">Mais do jogo</h2>
          <div className="grid gap-2">
            {MORE.map(([icon, title, text]) => (
              <details key={title} className="box group bg-raised">
                <summary className="flex min-h-13 cursor-pointer list-none items-center gap-3 px-4 py-2 text-read [&_.i]:text-red">
                  <Icon name={icon} />
                  <span className="min-w-0 flex-1">{title}</span>
                  <Icon name="chevron-down" className="group-open:rotate-180" />
                </summary>
                <p className="px-4 pt-1 pb-4 text-read text-ink-2 [&_b]:text-ink">{text}</p>
              </details>
            ))}
          </div>
        </section>
        <Window as="aside" aria-label="Comandos" className="max-lg:order-first lg:sticky lg:top-[calc(var(--head)+16px)] lg:max-h-[calc(100dvh-var(--head)-32px)] lg:overflow-y-auto">
          <h2 className="mb-3">Comandos</h2>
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
