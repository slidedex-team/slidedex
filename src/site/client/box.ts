/**
 * A Pokémon Box no navegador: os lugares, a mudança feita na hora na tela (o bot confere e grava logo depois) e por que
 * ela não pode ser feita. As regras são as de src/modules/site/transfer.ts, que é quem decide.
 */

/** GET /api/eu/pc: o PC de quem entrou (src/modules/site/pc.ts), conferido no site (src/site/pc.ts). */
export interface Egg {
  ovo: true;
  /** Por que não sai do lugar. */
  preso?: string;
  ref: string;
  nome: string;
  frase: string;
  memo: string;
}
export interface Mon {
  ovo?: undefined;
  preso?: string;
  ref: string;
  nome: string;
  especie: string;
  numero: number;
  nomeEspecie: string;
  forma?: string;
  nivel: number;
  genero?: "male" | "female";
  shiny?: true;
  tipos: string[];
  natureza: string;
  habilidade: { nome: string; descricao: string };
  item?: { slug: string; nome: string };
  bola: { slug: string; nome: string };
  ps: { atual: number; max: number };
  atributos: { ataque: number; defesa: number; atEsp: number; dfEsp: number; veloc: number };
  exp: { atual: number; falta: number | null };
  status?: string;
  golpes: { slug: string; nome: string; tipo: string; pp: number; ppMax: number }[];
  ot: { nome: string; genero: "male" | "female"; id: string };
  memo: string;
}
export type Entry = Mon | Egg;
export interface Box {
  nome: string;
  papel: number;
  pokemon: (Entry | null)[];
}
export interface Pc {
  /** Hoenn: o papel de parede da Walda (o de número 16). */
  amigos?: string;
  caixas: Box[];
  equipe: Entry[];
  /** Por que a equipe não muda agora (uma batalha, uma viagem, a Liga); as caixas mudam a qualquer momento. */
  equipePresa?: string;
  /** Quem não tem vaga (PC de antes do limite de 420): aparece à parte. */
  semVaga?: Entry[];
}

export type Region = "kanto" | "hoenn";
export const REGIONS: Record<Region, string> = { kanto: "Kanto", hoenn: "Hoenn" };
export type Pcs = Partial<Record<Region, Pc>>;
export const PARTY_SIZE = 6;

/** Um lugar: uma vaga de uma caixa ou da equipe de um save. */
export type Place = { save: Region; box: number; slot: number } | { save: Region; party: number };
/** O pedido que vai ao bot. */
export interface Move {
  ref: string;
  de: Region;
  para: Place;
  alvo?: string;
}

export const placeId = (place: Place): string => ("party" in place ? place.save + ":equipe:" + place.party : place.save + ":" + place.box + ":" + place.slot);

export function parsePlace(id: string | undefined): Place | undefined {
  const [save, box, slot] = (id ?? "").split(":");
  if ((save !== "kanto" && save !== "hoenn") || slot === undefined) return undefined;
  return box === "equipe" ? { save, party: Number(slot) } : { save, box: Number(box), slot: Number(slot) };
}

export const entryAt = (pcs: Pcs, place: Place): Entry | null => ("party" in place ? pcs[place.save]?.equipe[place.party] : pcs[place.save]?.caixas[place.box]?.pokemon[place.slot]) ?? null;

/** Onde está o Pokémon agora; sem lugar nenhum, ele é um dos sem vaga. */
export function findEntry(pcs: Pcs, ref: string): { save: Region; entry: Entry; place?: Place } | undefined {
  for (const save of ["kanto", "hoenn"] as const) {
    const pc = pcs[save];
    if (!pc) continue;
    const party = pc.equipe.findIndex((entry) => entry.ref === ref);
    if (party >= 0) return { save, entry: pc.equipe[party]!, place: { save, party } };
    for (const [box, { pokemon }] of pc.caixas.entries()) {
      const slot = pokemon.findIndex((entry) => entry?.ref === ref);
      if (slot >= 0) return { save, entry: pokemon[slot]!, place: { save, box, slot } };
    }
    const loose = pc.semVaga?.find((entry) => entry.ref === ref);
    if (loose) return { save, entry: loose };
  }
  return undefined;
}

/** A primeira vaga livre do save, a partir de uma caixa. */
export function firstFree(pc: Pc, save: Region, from = 0): Place | undefined {
  for (let step = 0; step < pc.caixas.length; step++) {
    const box = (from + step) % pc.caixas.length;
    const slot = pc.caixas[box]!.pokemon.indexOf(null);
    if (slot >= 0) return { save, box, slot };
  }
  return undefined;
}

const nameOf = (entry: Entry) => (entry.ovo ? "O Ovo" : entry.nome);
const fights = (entry: Entry) => !entry.ovo && entry.ps.atual > 0;

/** Os PCs depois de mudar o Pokémon de lugar (se o lugar tem alguém, os dois trocam) ou o motivo de não dar. */
export function applyMove(pcs: Pcs, ref: string, to: Place): { pcs: Pcs; move: Move } | { recusa: string } {
  const found = findEntry(pcs, ref);
  const target = pcs[to.save];
  if (!found || !target) return { recusa: "Esse Pokémon não está mais aí. Atualize a página." };
  const { save, entry, place } = found;
  const there = entryAt(pcs, to);
  if (there?.ref === ref) return { recusa: "Ele já está nesse lugar." };
  const stuck = entry.preso ?? there?.preso;
  if (stuck) return { recusa: stuck };
  if (there && !place) return { recusa: "Escolha uma vaga livre: ele ainda não tem vaga no PC." };
  const fromParty = Boolean(place && "party" in place);
  const toParty = "party" in to;
  const crossing = save !== to.save;
  for (const [who, toBox] of [[entry, !toParty], [there, !fromParty]] as const)
    if (who && !who.ovo && who.item?.slug.endsWith("-mail") && (toBox || crossing)) return { recusa: nameOf(who) + " segura uma carta. Retire a carta antes." };
  const locked = (fromParty && pcs[save]!.equipePresa) || (toParty && target.equipePresa);
  if (locked) return { recusa: locked };

  const next: Pcs = { ...pcs };
  for (const id of new Set([save, to.save])) {
    const pc = pcs[id]!;
    next[id] = { ...pc, equipe: [...pc.equipe], caixas: pc.caixas.map((box) => ({ ...box, pokemon: [...box.pokemon] })), ...(pc.semVaga ? { semVaga: pc.semVaga.filter((other) => other.ref !== ref) } : {}) };
  }
  const seat = there ? target.equipe.indexOf(there) : -1;
  if (place && "party" in place) next[save]!.equipe.splice(place.party, 1, ...(there ? [there] : []));
  else if (place) next[save]!.caixas[place.box]!.pokemon[place.slot] = there;
  if (!("party" in to)) next[to.save]!.caixas[to.box]!.pokemon[to.slot] = entry;
  else if (seat >= 0) next[to.save]!.equipe[seat] = entry;
  else next[to.save]!.equipe.push(entry);
  for (const id of [...(fromParty ? [save] : []), ...(toParty ? [to.save] : [])]) {
    if (next[id]!.equipe.length > PARTY_SIZE) return { recusa: "A sua equipe de " + REGIONS[id] + " já tem 6 Pokémon." };
    if (!next[id]!.equipe.some(fights)) return { recusa: "A equipe de " + REGIONS[id] + " não pode ficar sem nenhum Pokémon que lute." };
  }
  return { pcs: next, move: { ref, de: save, para: to, ...(there ? { alvo: there.ref } : {}) } };
}

export interface Reply {
  jogo?: boolean;
  carregando?: true;
  pc?: Pc;
  /** Com os dois saves, o de Hoenn (e o pc é o de Kanto). */
  hoenn?: Pc;
  aviso?: string;
  recusa?: string;
  atualizado?: number;
  erro?: string;
}
export type Answer = { status: number; body: Reply | null };

/** Os dois saves da resposta (com um só, o de quem pediu: o de Hoenn é o que tem o papel de parede da Walda). */
export const pcsOf = (reply: Reply | null | undefined): Pcs => (!reply?.pc ? {} : reply.hoenn ? { kanto: reply.pc, hoenn: reply.hoenn } : { [reply.pc.amigos ? "hoenn" : "kanto"]: reply.pc });

/**
 * Manda as mudanças ao bot na ordem. Se ele recusa uma ou a conexão cai, a tela volta para o PC de verdade: o que ele
 * mandar agora ou, sem resposta, o último que ele confirmou. Devolve o PC confirmado.
 */
export async function sendMoves(
  queue: Move[],
  confirmed: Pcs,
  bot: { move(move: Move): Promise<Answer>; read(): Promise<Answer> },
  screen: { show(pcs: Pcs): void; notice(text: string): void; refuse(text: string): void },
): Promise<Pcs> {
  while (queue.length) {
    const result = await bot.move(queue[0]!);
    queue.shift();
    const { aviso, recusa, erro } = result.body ?? {};
    if (aviso) {
      confirmed = pcsOf(result.body);
      screen.notice(aviso.replaceAll("**", ""));
      if (!queue.length) screen.show(confirmed);
      continue;
    }
    queue.length = 0;
    screen.notice("");
    screen.refuse((recusa ?? erro ?? "O bot não respondeu. Atualize a página para ver onde ele está.").replaceAll("**", ""));
    const real = result.body?.pc ? result : await bot.read();
    if (real.body?.pc) confirmed = pcsOf(real.body);
    screen.show(confirmed);
  }
  return confirmed;
}
