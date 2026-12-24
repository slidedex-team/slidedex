import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { editDistance } from "../../shared/text.js";
import type { Command } from "../../core/commands/types.js";
import { paths } from "../../shared/paths.js";

/**
 * A base de conhecimento do Professor Oak: os documentos de quem joga (docs/*.md), a página "Como jogar" do site, os
 * comandos do bot e o próximo passo da história, em trechos curtos. A busca é por palavras (BM25), sem acento, sem
 * maiúscula e sem as palavras vazias do português.
 */

export interface KnowledgeEntry {
  /** De onde veio ("comandos.md", "comando", "historia"). */
  source: string;
  /** O caminho do título ("Comandos > Jogo"). */
  title: string;
  text: string;
}

export interface Chunk extends KnowledgeEntry {
  terms: string[];
}

export interface Hit {
  chunk: Chunk;
  score: number;
}

/** Os documentos para quem joga (os de código, traduções e planos ficam de fora). */
export const PLAYER_DOCS = ["perguntas.md", "como-jogar.md", "comandos.md", "campanha.md", "viagem.md", "site.md", "jogadores.md", "aparicoes.md", "raids.md", "eventos.md", "torneio.md", "temporada.md", "personagem.md", "batalha.md", "configuracao.md", "conversa.md", "telas.md"];

/** As seções de bastidor (código, scripts, banco): não respondem dúvida de quem joga. */
const SKIP_HEADINGS = /^(no codigo|codigo|arquivos|onde fica salvo|como a folha|ajustes da foto|as folhas|como os outros quadros|camadas|como o site fala com o bot|mapas e scripts|motor da gen 3|o rng|emojis|telas desenhadas|scripts|banco e backups|variaveis de ambiente|graficos|dados e assets|por que os graficos|como rodar)/;

const STOPWORDS = new Set(
  (
    "a o e é as os um uma uns umas de do da dos das no na nos nas num numa em para pra pro pros por pelo pela pelos pelas com sem ao aos à às " +
    "que se me te lhe eu tu ele ela nos vos eles elas voce voces vc vcs meu minha meus minhas seu sua seus suas teu tua isso isto esse essa este esta aquilo " +
    "como onde quando qual quais quem porque porque oque ja nao sim mais menos muito muita bem tambem so ate entao mas ou " +
    "ser sou era foi sao esta estou estao ter tem tenho tinha ha faz faco fazer fiz posso pode podem consigo consegue quero queria preciso precisa da dar " +
    "algum alguma alguem coisa coisas jeito aqui ali la hoje ainda sobre depois antes vai vou ir ajuda ajude ajudar ajudem ajudo quanto quantos quantas funciona funcionam funcionar serve servem " +
    "oak professor prof slidedex bot ola oi obrigado obrigada por favor pfv " +
    "the an and or of to in on at is are be do does did how what where when why who which can could i you my me it this that with for from"
  ).split(" "),
);

/** Formas da mesma palavra (verbos conjugados, inglês do jogo) viram uma só. */
const SYNONYMS: Record<string, string> = {};
const group = (canon: string, words: string) => {
  for (const word of words.split(" ")) SYNONYMS[word] = canon;
};
group("bicicleta", "bicicleta bicicletas bicycle bike bikes bici magrela");
group("viagem", "viagem viagens viajo viajar viaje viajem viajando viajei viaja viajou travel trajeto");
group("pegar", "pego pegar pega pegue peguei pegam obter obtenho obtem ganho ganhar ganha conseguir");
group("capturar", "capturar capturo captura capturas capturei capturando catch capturado capturados");
group("batalha", "batalha batalhas batalhar batalho lutar luto luta lutas battle");
group("troca", "troca trocas trocar troco trade trocam");
group("evoluir", "evoluir evoluo evolui evolucao evolucoes evolution evolve evoluem");
group("mapa", "mapa mapas map");
group("ginasio", "ginasio ginasios gym gyms");
group("insignia", "insignia insignias badge badges");
group("mochila", "mochila bag bolsa inventario");
group("equipe", "equipe party");
group("curar", "curar curo cura heal");
group("loja", "loja lojas mart comprar compro compra");
group("fly", "fly voar voo");
group("surf", "surf surfar surfo");
group("cut", "cut cortar corto");
group("ovo", "ovo ovos egg eggs chocar choca");
group("relogio", "relogio hora clock");
group("estado", "estado status efeitos efeito");
group("cadastro", "cadastro cadastrar cadastra registrar registro");
group("comecar", "comecar comeco comeca inicio iniciar start");
group("pescar", "pescar pesco pesca vara");
group("selvagem", "selvagem selvagens wild");
// os nomes do jogo em inglês que o bot escreve em português (Hall da Fama, Elite dos Quatro, Centro Pokémon, Cartão de Treinador)
group("fama", "fama fame");
group("quatro", "quatro four");
group("centro", "centro center");
group("cartao", "cartao card");
group("apelido", "apelido apelidos nickname renomear");
group("lendario", "lendario lendarios legendary lendas");
group("zerar", "zerar zerei zerou zerado posjogo");
// "os comandos" (a lista) fica separado de "o comando .x": a palavra no singular está em todo trecho de comando
group("comandos", "comandos");

export function normalize(value: string): string {
  return value.normalize("NFD").replace(/\p{Mn}/gu, "").toLowerCase();
}

/** Plural e algumas terminações saem, para "missões" e "missão" darem a mesma palavra. */
function stem(word: string): string {
  if (SYNONYMS[word]) return SYNONYMS[word];
  let out = word;
  if (out.length > 4) {
    if (out.endsWith("oes") || out.endsWith("aes")) out = out.slice(0, -3) + "ao";
    else if (out.endsWith("ns")) out = out.slice(0, -2) + "m";
    else if (out.endsWith("is") && !out.endsWith("ss")) out = out.slice(0, -2) + "l";
    else if (out.endsWith("s") && !out.endsWith("ss")) out = out.slice(0, -1);
  }
  return SYNONYMS[out] ?? out;
}

/** As palavras que contam na busca. Um comando com ponto (".agora") conta mesmo se for uma palavra vazia. */
export function terms(value: string): string[] {
  const plain = normalize(value);
  const commands = [...plain.matchAll(/(?:^|[\s(\x60"'])\.([a-z]+)/g)].map((match) => match[1]!);
  return [
    ...commands,
    ...plain
      .split(/[^a-z0-9]+/)
      .filter((word) => word.length >= 2 && !STOPWORDS.has(word))
      .map(stem)
      .filter((word) => !STOPWORDS.has(word)),
  ];
}

/** Markdown em texto simples: links viram o texto, tabelas viram "coluna: coluna", sem negrito. */
function plainMarkdown(line: string): string {
  let out = line.replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/\*\*|__/g, "");
  if (/^\s*\|/.test(out)) {
    if (/^\s*\|[\s:|-]+\|?\s*$/.test(out)) return "";
    out = out.replace(/^\s*\||\|\s*$/g, "").split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/\\\|/g, "|")).filter(Boolean).join(": ");
  }
  return out.trim();
}

const MAX_CHUNK = 700;

/** Um documento em trechos: um por seção (título > subtítulo), as seções grandes divididas por parágrafo ou linha. */
export function chunkMarkdown(source: string, markdown: string): KnowledgeEntry[] {
  const entries: KnowledgeEntry[] = [];
  const heads: string[] = [];
  let blocks: string[] = [];
  let skipping = false;
  const flush = () => {
    if (!skipping) {
      const title = heads.filter(Boolean).join(" > ") || source;
      let current = "";
      for (const block of blocks) {
        if (current && current.length + block.length + 1 > MAX_CHUNK) {
          entries.push({ source, title, text: current });
          current = "";
        }
        current = current ? current + "\n" + block : block;
        while (current.length > MAX_CHUNK * 1.6) {
          const cut = current.lastIndexOf(". ", MAX_CHUNK) > 200 ? current.lastIndexOf(". ", MAX_CHUNK) + 1 : MAX_CHUNK;
          entries.push({ source, title, text: current.slice(0, cut).trim() });
          current = current.slice(cut).trim();
        }
      }
      if (current) entries.push({ source, title, text: current });
    }
    blocks = [];
  };
  let paragraph = "";
  const endParagraph = () => {
    if (paragraph) blocks.push(paragraph);
    paragraph = "";
  };
  for (const raw of markdown.split(/\r?\n/)) {
    const heading = /^(#{1,4})\s+(.*)$/.exec(raw);
    if (heading) {
      endParagraph();
      flush();
      const level = heading[1]!.length;
      heads.length = level - 1;
      heads[level - 1] = plainMarkdown(heading[2]!);
      skipping = heads.some((head, index) => index > 0 && SKIP_HEADINGS.test(normalize(head ?? "")));
      continue;
    }
    if (/^\[←/.test(raw.trim()) || /^\s*```/.test(raw)) continue;
    const line = plainMarkdown(raw);
    if (!line) {
      endParagraph();
      continue;
    }
    // item de lista e linha de tabela: cada um é um bloco
    if (/^\s*([-*]|\d+\.)\s/.test(raw) || /^\s*\|/.test(raw)) {
      endParagraph();
      blocks.push(line.replace(/^([-*]|\d+\.)\s+/, ""));
    } else paragraph = paragraph ? paragraph + " " + line : line;
  }
  endParagraph();
  flush();
  return entries;
}

/** A página "Como jogar" do site (MORE do Comandos.tsx: o ícone, o título e o texto), sem o JSX. */
export function siteGuideEntries(tsx: string): KnowledgeEntry[] {
  const entries: KnowledgeEntry[] = [];
  for (const match of tsx.matchAll(/^\s*\["(?:[a-z\d-]+", ")?([^"]+)",\s*<>([\s\S]*?)<\/>\],?\s*$/gm)) {
    const text = match[2]!
      .replace(/\{" "\}/g, " ")
      .replace(/<C>([\s\S]*?)<\/C>/g, "`$1`")
      .replace(/<[^>]+>/g, "")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&amp;/g, "&")
      .replace(/\s+/g, " ")
      .trim();
    if (text) entries.push({ source: "site", title: "Como jogar (site) > " + match[1]!, text });
  }
  return entries;
}

/** Cada comando do bot: o nome, os atalhos, como usar e o que faz. */
export function commandEntries(commands: Command[], prefix = "."): KnowledgeEntry[] {
  return commands.map((command) => ({
    source: "comando",
    title: "Comando " + prefix + command.name,
    text:
      "`" + prefix + command.name + (command.usage ? " " + command.usage : "") + "`: " + command.description +
      (command.aliases?.length ? " Atalhos: " + command.aliases.map((alias) => "`" + prefix + alias + "`").join(", ") + "." : ""),
  }));
}

export class KnowledgeBase {
  readonly chunks: Chunk[];
  private readonly df = new Map<string, number>();
  private readonly avgLength: number;

  constructor(entries: KnowledgeEntry[]) {
    this.chunks = entries.map((entry) => ({ ...entry, terms: [...terms(entry.title), ...terms(entry.title), ...terms(entry.text)] }));
    for (const chunk of this.chunks) for (const term of new Set(chunk.terms)) this.df.set(term, (this.df.get(term) ?? 0) + 1);
    this.avgLength = this.chunks.reduce((sum, chunk) => sum + chunk.terms.length, 0) / Math.max(1, this.chunks.length);
  }

  idf(term: string): number {
    const n = this.df.get(term) ?? 0;
    return Math.log(1 + (this.chunks.length - n + 0.5) / (n + 0.5));
  }

  /** A palavra como está na base, ou a mais parecida (1 letra de diferença, 2 nas longas) para aguentar erro de digitação. */
  private known(term: string): string | undefined {
    if (this.df.has(term)) return term;
    if (term.length < 6 || /\d/.test(term)) return undefined;
    const limit = term.length >= 10 ? 2 : 1;
    let best: { term: string; distance: number; df: number } | undefined;
    for (const [other, df] of this.df) {
      if (Math.abs(other.length - term.length) > limit) continue;
      const distance = editDistance(term, other);
      if (distance <= limit && (!best || distance < best.distance || (distance === best.distance && df > best.df))) best = { term: other, distance, df };
    }
    return best?.term;
  }

  /** As palavras da pergunta e quantas a base não tem (do jeito que foram escritas). */
  coverage(question: string): { terms: string[]; unknown: number } {
    const query = [...new Set(terms(question))];
    return { terms: query, unknown: query.filter((term) => !this.df.has(term)).length };
  }

  /** Os trechos que mais combinam com a pergunta (BM25), do melhor para o pior. */
  search(question: string, limit = 5): Hit[] {
    const query = [...new Set(terms(question).map((term) => this.known(term)).filter((term): term is string => Boolean(term)))];
    if (!query.length) return [];
    const k1 = 1.2;
    const b = 0.75;
    const hits: Hit[] = [];
    for (const chunk of this.chunks) {
      let score = 0;
      for (const term of query) {
        const tf = chunk.terms.reduce((count, other) => count + (other === term ? 1 : 0), 0);
        if (!tf) continue;
        score += this.idf(term) * ((tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * chunk.terms.length) / this.avgLength)));
      }
      if (score > 0) hits.push({ chunk, score });
    }
    return hits.sort((x, y) => y.score - x.score).slice(0, limit);
  }
}

/** Os textos fixos de fora dos documentos (o que tem dentro do .jogar, por exemplo). */
export interface KnowledgeSources {
  commands: Command[];
  extra?: KnowledgeEntry[];
  docsDir?: string;
  siteGuideFile?: string;
}

/** Monta a base: os documentos que existirem, a página do site, os comandos e o que vier a mais. */
export function buildKnowledge(sources: KnowledgeSources): KnowledgeBase {
  const docsDir = sources.docsDir ?? paths.resolve("docs");
  const entries: KnowledgeEntry[] = [];
  for (const file of PLAYER_DOCS) {
    const full = path.join(docsDir, file);
    if (existsSync(full)) entries.push(...chunkMarkdown(file, readFileSync(full, "utf8")));
  }
  const guide = sources.siteGuideFile ?? paths.resolve("src/site/client/pages/Comandos.tsx");
  if (existsSync(guide)) entries.push(...siteGuideEntries(readFileSync(guide, "utf8")));
  entries.push(...commandEntries(sources.commands), ...(sources.extra ?? []));
  return new KnowledgeBase(entries);
}
