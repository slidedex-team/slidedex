import { closestName, plainName } from "../../shared/text.js";

/**
 * A ajuda do .adm: uma lista só, por assunto, de onde saem os cartões, a busca e o "use assim" de cada comando. O teste
 * (src/commands/admin/ajuda.test.ts) confere que toda palavra que o .adm entende está aqui.
 */

/** Quem usa um comando: só os donos do bot, também quem tem Gerenciar servidor, ou também quem tem Moderar membros. */
export type AdminLevel = "dono" | "servidor" | "moderacao";

export interface AdminEntry {
  /** As palavras que levam ao comando: a primeira é a que aparece, as outras também valem. */
  words: string[];
  /** Como se escreve, depois do .adm: <obrigatório> e [opcional]. */
  use: string;
  what: string;
  example?: string;
  level?: AdminLevel;
  /** É outro comando (.teaser, .evento), e não um do .adm. */
  alone?: boolean;
}

export interface AdminTopic {
  id: string;
  title: string;
  emoji: string;
  summary: string;
  /** Outras palavras que abrem o assunto. */
  words: string[];
  /** A aba do painel do site que faz a mesma coisa. */
  panel: string;
  entries: AdminEntry[];
}

const PARTS = "tudo, batalhas, trocas, minijogos, eventos, avisos, presentes, cadastro ou site";

export const ADMIN_TOPICS: AdminTopic[] = [
  {
    id: "jogadores",
    title: "Jogadores",
    emoji: "🎒",
    summary: "Ver a ficha de alguém, dar e tirar item, dinheiro e Pokémon.",
    words: ["jogador", "players"],
    panel: "/admin?aba=jogadores",
    entries: [
      { words: ["ver"], use: "ver @jogador", what: "Mostra o dinheiro, a mochila e a equipe." },
      { words: ["item", "itens"], use: "item dar @jogador <item> [quantidade]", what: "Põe um item na mochila.", example: "item dar @Ash poke ball 10" },
      { words: ["item", "itens"], use: "item tirar @jogador <item> [quantidade|tudo]", what: "Tira um item da mochila.", example: "item tirar @Ash master ball tudo" },
      { words: ["dinheiro", "money"], use: "dinheiro dar|tirar|definir @jogador <valor>", what: "Muda o dinheiro. O definir deixa com esse valor exato.", example: "dinheiro dar @Ash 5.000" },
      { words: ["pokemon"], use: "pokemon dar @jogador <espécie> [nível] [shiny]", what: "Dá um Pokémon (nível 5 se não disser).", example: "pokemon dar @Ash eevee 20 shiny" },
      { words: ["pokemon"], use: "pokemon ver|tirar|devolver @jogador [número]", what: "Lista os Pokémon com o número de cada um, tira um deles do jogo e devolve como era.", example: "pokemon tirar @Ash 12" },
      { words: ["curar"], use: "curar @jogador", what: "Cura a equipe inteira." },
    ],
  },
  {
    id: "presentes",
    title: "Presentes",
    emoji: "🎁",
    summary: "Mandar prêmio para o PC de alguém ou de todo mundo, e o Mystery Gift.",
    words: ["premios", "sorteio"],
    panel: "/admin?aba=avisos",
    entries: [
      { words: ["presente", "presentes"], use: "presente @jogador [outros] <dinheiro e itens> | <motivo>", what: "Põe um presente no PC de até 25 pessoas, mesmo de quem ainda não joga.", example: "presente @Ash 1000, poke ball 10, rare candy 2 | Sorteio de Natal" },
      { words: ["presente", "presentes"], use: "presente todos|ativos [tempo] <dinheiro e itens> | <motivo>", what: "O mesmo presente para todo mundo, ou só para quem jogou há pouco (24h se não disser). Mostra para quantos vai antes de mandar, e o mesmo motivo nunca chega duas vezes.", example: "presente ativos 48h 2000, potion 5 | Desculpa pela queda" },
      { words: ["evento"], use: "evento", what: "Cria, publica e encerra os Wonder Cards (com prêmio) e as Wonder News do Mystery Gift.", alone: true },
    ],
  },
  {
    id: "acesso",
    title: "Acesso e waitlist",
    emoji: "🔑",
    summary: "Quem entra no teste fechado, quem espera e o convite do servidor.",
    words: ["lista", "teste"],
    panel: "/admin?aba=acesso",
    entries: [
      { words: ["acesso", "permitidos", "autorizados"], use: "acesso", what: "Mostra quem já pode usar o bot e o site." },
      { words: ["permitir", "autorizar", "convocar", "aprovar"], use: "permitir @pessoa [outras]", what: "Libera e avisa por DM, também quem está na waitlist." },
      { words: ["remover", "desautorizar"], use: "remover @pessoa [outras]", what: "Tira o acesso. O save continua guardado." },
      { words: ["recusar"], use: "recusar @pessoa [outras]", what: "A pessoa vê no site que não foi convocada desta vez." },
      { words: ["situacao"], use: "situacao @pessoa", what: "Mostra como está o acesso de alguém." },
      { words: ["waitlist", "fila"], use: "waitlist [página]", what: "Mostra quem está na waitlist e o total do anúncio." },
      { words: ["waitlist", "fila"], use: "waitlist tirar @pessoa [outras]", what: "Apaga a inscrição, o número e o presente. A pessoa pode entrar de novo." },
      { words: ["convite"], use: "convite [link|tirar]", what: "O servidor que o site mostra para quem foi liberado e ainda não joga.", example: "convite https://discord.gg/abc123" },
    ],
  },
  {
    id: "lancamento",
    title: "Lançamento",
    emoji: "🚀",
    summary: "O teaser, abrir o jogo para todos, liberar Hoenn e apagar os testes.",
    words: ["lancar", "abertura"],
    panel: "/admin?aba=acesso",
    entries: [
      { words: ["teaser"], use: "teaser #canal", what: "Manda o anúncio com o trailer e o botão da waitlist só nesse canal. Sai na hora e, no servidor oficial, menciona o cargo Comunidade.", alone: true },
      { words: ["portas", "porta"], use: "portas [abrir|fechar]", what: "Abre o jogo para todo mundo, no bot e no site, ou volta a ser só de quem está na lista. Pede para confirmar." },
      { words: ["hoenn"], use: "hoenn [abrir|fechar]", what: "Libera Hoenn para todo mundo que joga, ou tranca de novo. Abrir as portas não abre Hoenn. Pede para confirmar." },
      { words: ["zerar", "resetar", "reset"], use: "zerar @jogador|waitlist|jogos|tudo", what: "Apaga os testes. Mostra o que vai sumir, pede um código e manda antes um backup na sua DM. Depois do lançamento, só uma pessoa de cada vez.", example: "zerar waitlist" },
    ],
  },
  {
    id: "emergencia",
    title: "Se algo der errado",
    emoji: "🚨",
    summary: "Ver o que caiu, pausar uma parte, avisar todo mundo e soltar quem travou.",
    words: ["emergencias", "socorro", "problema", "problemas"],
    panel: "/admin",
    entries: [
      { words: ["saude", "status"], use: "saude", what: "O bot, o Discord, o banco, o site, os erros da última hora e o que está pausado." },
      { words: ["pausar", "pausa"], use: "pausar <o quê> [tempo] [motivo]", what: "Para uma parte sem desligar o bot: " + PARTS + ". Você continua podendo testar.", example: "pausar trocas 30m Arrumando um erro" },
      { words: ["voltar", "retomar", "despausar"], use: "voltar <o quê>", what: "Tira a pausa. O voltar tudo tira todas." },
      { words: ["pausas", "pausado", "pausados"], use: "pausas", what: "O que está pausado e o que cada pausa para." },
      { words: ["anunciar", "anuncio", "recado"], use: "anunciar <texto>", what: "Manda um aviso ao canal de avisos de cada servidor, sem marcar ninguém. Mostra como fica antes de sair.", example: "anunciar Voltamos às 20h, ninguém perde nada." },
      { words: ["anunciar", "anuncio", "recado"], use: "anunciar editar <texto>|apagar", what: "Corrige ou apaga o último aviso." },
      { words: ["soltar"], use: "soltar @jogador", what: "Tira de batalha, troca, minijogo, viagem ou cena travada e leva ao Centro Pokémon. Ninguém perde nada." },
      { words: ["save"], use: "save @jogador [número]", what: "Volta o progresso de uma pessoa para um dos backups, depois de comparar os dois." },
    ],
  },
  {
    id: "moderacao",
    title: "Moderação",
    emoji: "👮",
    summary: "Banir, fechar lugares do jogo e destravar quem ficou preso.",
    words: ["mod", "moderar"],
    panel: "/admin?aba=servidor",
    entries: [
      { words: ["banir", "ban"], use: "banir @jogador [tempo] [motivo]", what: "A pessoa não usa mais o bot neste servidor. Tempo: 30m, 2h, 7d ou 2sem; sem ele, até tirar.", example: "banir @Ash 2d flood no chat", level: "moderacao" },
      { words: ["desbanir", "unban"], use: "desbanir @jogador", what: "Tira o ban.", level: "moderacao" },
      { words: ["banidos", "bans"], use: "banidos", what: "Quem está banido, até quando e por quê.", level: "moderacao" },
      { words: ["fechar", "bloquear"], use: "fechar <lugar> [tempo] [motivo]", what: "Ninguém do servidor entra no lugar; quem está dentro pode sair. Os andares fecham juntos.", example: "fechar Pokémon Tower 2h evento", level: "moderacao" },
      { words: ["abrir", "desbloquear"], use: "abrir <lugar>", what: "Abre de novo.", level: "moderacao" },
      { words: ["barrar"], use: "barrar @jogador <lugar> [tempo] [motivo]", what: "Só essa pessoa não entra no lugar.", example: "barrar @Ash Game Corner 7d", level: "moderacao" },
      { words: ["liberar"], use: "liberar @jogador <lugar>", what: "Tira a barreira dela.", level: "moderacao" },
      { words: ["fechados", "bloqueados", "lugares"], use: "fechados", what: "Os lugares fechados e quem está barrado de onde.", level: "moderacao" },
      { words: ["destravar", "desprender"], use: "destravar @jogador", what: "Leva quem ficou preso para o último Centro Pokémon, sem perder dinheiro.", level: "moderacao" },
      { words: ["registro", "log", "logs"], use: "registro", what: "As últimas ações da moderação.", level: "moderacao" },
      { words: ["banir", "desbanir", "fechar", "abrir", "global"], use: "banir|desbanir|fechar|abrir ... global", what: "Com global, vale em todos os servidores e no site.", example: "banir @Ash global 7d trapaça" },
    ],
  },
  {
    id: "servidor",
    title: "Canais do servidor",
    emoji: "📢",
    summary: "Onde o jogo abre, onde saem os avisos e o Prof. Oak.",
    words: ["servidores", "configurar"],
    panel: "/admin?aba=servidor",
    entries: [
      { words: ["canais", "canal", "canals"], use: "canais", what: "Mostra os canais escolhidos neste servidor.", level: "servidor" },
      { words: ["canais", "canal", "canals"], use: "canais jogo #canal", what: "Onde nascem os tópicos de jogo. Com ele, o bot só fala nos canais do SlideDex.", level: "servidor" },
      { words: ["canais", "canal", "canals"], use: "canais aparicoes #canal", what: "Onde saem os avisos das aparições e das raids.", level: "servidor" },
      { words: ["canais", "canal", "canals"], use: "canais avisos #canal", what: "Capturas raras, insígnias e campeões. Nos três, off desliga e aqui usa este canal.", level: "servidor" },
      { words: ["oak", "professor"], use: "oak [on|off]", what: "Liga ou desliga as respostas do Prof. Oak neste servidor.", level: "servidor" },
    ],
  },
  {
    id: "bot",
    title: "O bot",
    emoji: "📊",
    summary: "Uso, memória, backup e os erros num canal.",
    words: ["sistema"],
    panel: "/admin",
    entries: [
      { words: ["uso", "usos", "estatisticas", "stats"], use: "uso [dias]", what: "Quantas pessoas usaram e os comandos e botões mais usados (7 dias se não disser, até 90).", example: "uso 30" },
      { words: ["backup"], use: "backup", what: "Faz um backup dos saves agora e manda na sua DM." },
      { words: ["erros"], use: "erros [off]", what: "Este canal passa a receber os avisos e erros do bot. O off desliga." },
      { words: ["memoria", "ram"], use: "memoria", what: "Quanto de RAM o bot está usando." },
    ],
  },
];

/** As palavras que abrem a ajuda. */
const HELP_WORDS = new Set(["ajuda", "help", "comandos", "menu"]);
export const isHelpWord = (word: string): boolean => HELP_WORDS.has(plainName(word));

const ALLOWED: Record<AdminLevel, AdminLevel[]> = { dono: ["dono", "servidor", "moderacao"], servidor: ["servidor", "moderacao"], moderacao: ["moderacao"] };

/** Os assuntos e os comandos que a pessoa pode usar. */
export function topicsFor(level: AdminLevel): AdminTopic[] {
  return ADMIN_TOPICS.map((topic) => ({ ...topic, entries: topic.entries.filter((entry) => ALLOWED[level].includes(entry.level ?? "dono")) })).filter((topic) => topic.entries.length);
}

/** O assunto com esse nome ("emergencia", "mod", "Moderação"). */
export function topicNamed(word: string, topics = ADMIN_TOPICS): AdminTopic | undefined {
  const typed = plainName(word);
  return typed ? topics.find((topic) => [topic.id, topic.title, ...topic.words].some((name) => plainName(name) === typed)) : undefined;
}

const entriesOf = (word: string, topics: AdminTopic[]) => topics.flatMap((topic) => topic.entries).filter((entry) => entry.words.some((name) => plainName(name) === plainName(word)));

/** Como se escreve um comando, inteiro. */
export const fullUse = (entry: AdminEntry, prefix: string): string => prefix + (entry.alone ? "" : "adm ") + entry.use;

export function entryLines(entry: AdminEntry, prefix: string): string[] {
  return ["**`" + fullUse(entry, prefix) + "`**", entry.what, ...(entry.example ? ["-# Ex.: `" + prefix + (entry.alone ? "" : "adm ") + entry.example + "`"] : [])];
}

/** O "use assim" de um comando digitado pela metade, no lugar da lista inteira. */
export function usageFor(word: string, prefix: string): string {
  return ["Use assim:", ...entriesOf(word, ADMIN_TOPICS).flatMap((entry) => entryLines(entry, prefix))].join("\n");
}

/** O comando que a pessoa quis escrever, se há um parecido. */
export function closestCommand(word: string, level: AdminLevel): string | undefined {
  const entry = closestName(word, topicsFor(level).flatMap((topic) => topic.entries).filter((candidate) => !candidate.alone), (candidate) => candidate.words);
  return entry && (entry.words.find((name) => plainName(name).startsWith(plainName(word))) ?? entry.words[0]);
}

export type HelpFound = { topic: AdminTopic } | { entries: AdminEntry[] } | undefined;

/** A busca do .adm ajuda: um assunto, um comando ou qualquer palavra que apareça na explicação. */
export function findHelp(query: string, level: AdminLevel): HelpFound {
  const topics = topicsFor(level);
  const topic = topicNamed(query, topics);
  if (topic) return { topic };
  const [first = "", ...rest] = query.split(/\s+/).filter(Boolean);
  const named = entriesOf(first, topics);
  const narrowed = named.filter((entry) => rest.every((word) => plainName(entry.use).includes(plainName(word))));
  if (named.length) return { entries: narrowed.length ? narrowed : named };
  const words = [first, ...rest].map(plainName).filter(Boolean);
  const found = topics.flatMap((entry) => entry.entries).filter((entry) => words.length && words.every((word) => plainName([...entry.words, entry.use, entry.what, entry.example ?? ""].join(" ")).includes(word)));
  return found.length ? { entries: found } : undefined;
}
