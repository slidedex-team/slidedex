import type { SitePc, SitePcBox, SitePcEntry } from "../modules/site/pc.js";
import { PC_BOX_COUNT, PC_BOX_SIZE } from "../modules/trainers/storage.js";

type Loose = Record<string, unknown>;

const text = (value: unknown, max: number, fallback = ""): string => (typeof value === "string" ? value.slice(0, max) : fallback);
const int = (value: unknown, min: number, max: number, fallback = min): number => (typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.trunc(value))) : fallback);
const slug = (value: unknown): string | undefined => (typeof value === "string" && /^[a-z0-9-]{1,40}$/.test(value) ? value : undefined);
/** O papel de parede da Walda no endereço da imagem: o desenho, o ícone e as duas cores (0-12-a8c8f0-306090). */
export const WALDA = /^(\d|1[0-5])-(\d|[12]\d)-([0-9a-f]{6})-([0-9a-f]{6})$/;
const object = (value: unknown): Loose | undefined => (value && typeof value === "object" && !Array.isArray(value) ? (value as Loose) : undefined);

/**
 * Um Pokémon do PC como o site guarda e manda ao navegador: só os campos do resumo, um a um (o que mais vier do bot
 * não passa, então IVs, EVs e personalidade nunca saem). O ovo leva só o nome e as duas frases, sem a espécie.
 */
export function parsePcEntry(value: unknown): SitePcEntry | null {
  const mon = object(value);
  if (!mon) return null;
  const ref = typeof mon.ref === "string" && /^[a-z0-9]{1,8}$/.test(mon.ref) ? mon.ref : "";
  const preso = text(mon.preso, 160);
  if (mon.ovo === true) return { ovo: true, ...(preso ? { preso } : {}), ref, nome: text(mon.nome, 12, "Ovo") || "Ovo", frase: text(mon.frase, 200), memo: text(mon.memo, 200) };
  const especie = slug(mon.especie);
  if (!especie) return null;
  const ability = object(mon.habilidade);
  const item = object(mon.item);
  const ball = object(mon.bola);
  const hp = object(mon.ps);
  const stats = object(mon.atributos);
  const exp = object(mon.exp);
  const ot = object(mon.ot);
  const itemSlug = item && slug(item.slug);
  return {
    ref,
    ...(preso ? { preso } : {}),
    nome: text(mon.nome, 20) || especie,
    especie,
    numero: int(mon.numero, 0, 9999),
    nomeEspecie: text(mon.nomeEspecie, 20) || especie,
    ...(slug(mon.forma) ? { forma: slug(mon.forma)! } : {}),
    nivel: int(mon.nivel, 1, 100),
    ...(mon.genero === "male" || mon.genero === "female" ? { genero: mon.genero } : {}),
    ...(mon.shiny === true ? { shiny: true as const } : {}),
    tipos: (Array.isArray(mon.tipos) ? mon.tipos : []).slice(0, 2).flatMap((type) => (slug(type) ? [type as string] : [])),
    natureza: text(mon.natureza, 20),
    habilidade: { nome: text(ability?.nome, 30), descricao: text(ability?.descricao, 200) },
    ...(itemSlug ? { item: { slug: itemSlug, nome: text(item.nome, 30, itemSlug) } } : {}),
    bola: { slug: slug(ball?.slug) ?? "poke-ball", nome: text(ball?.nome, 30, "Poké Ball") },
    ps: { atual: int(hp?.atual, 0, 999), max: int(hp?.max, 1, 999) },
    atributos: { ataque: int(stats?.ataque, 0, 999), defesa: int(stats?.defesa, 0, 999), atEsp: int(stats?.atEsp, 0, 999), dfEsp: int(stats?.dfEsp, 0, 999), veloc: int(stats?.veloc, 0, 999) },
    exp: { atual: int(exp?.atual, 0, 9_999_999), falta: exp?.falta === null ? null : int(exp?.falta, 0, 9_999_999) },
    ...(slug(mon.status) ? { status: slug(mon.status)! } : {}),
    golpes: (Array.isArray(mon.golpes) ? mon.golpes : []).slice(0, 4).flatMap((entry) => {
      const move = object(entry);
      const moveSlug = move && slug(move.slug);
      return move && moveSlug ? [{ slug: moveSlug, nome: text(move.nome, 30, moveSlug), tipo: slug(move.tipo) ?? "normal", pp: int(move.pp, 0, 99), ppMax: int(move.ppMax, 0, 99) }] : [];
    }),
    ot: { nome: text(ot?.nome, 12), genero: ot?.genero === "female" ? "female" : "male", id: /^\d{5}$/.test(text(ot?.id, 5)) ? text(ot?.id, 5) : "00000" },
    memo: text(mon.memo, 200),
  };
}

/** O PC que veio do bot, conferido campo a campo: sempre as 14 caixas de 30 vagas e até 6 na equipe. undefined: não é um PC. */
export function parsePc(value: unknown): SitePc | undefined {
  const pc = object(value);
  if (!pc || !Array.isArray(pc.caixas) || !Array.isArray(pc.equipe)) return undefined;
  const boxes = pc.caixas as unknown[];
  const amigos = typeof pc.amigos === "string" && WALDA.test(pc.amigos) ? pc.amigos : undefined;
  const caixas = Array.from({ length: PC_BOX_COUNT }, (_, index): SitePcBox => {
    const box = object(boxes[index]);
    const list = Array.isArray(box?.pokemon) ? box.pokemon : [];
    return {
      nome: text(box?.nome, 16) || "CAIXA " + (index + 1),
      papel: int(box?.papel, 0, amigos ? 16 : 15, index % 4),
      pokemon: Array.from({ length: PC_BOX_SIZE }, (_, slot) => parsePcEntry(list[slot])),
    };
  });
  const versao = typeof pc.versao === "string" && /^[a-z0-9]{1,16}$/.test(pc.versao) ? pc.versao : undefined;
  const semVaga = Array.isArray(pc.semVaga) ? pc.semVaga.slice(0, 100).flatMap((entry) => parsePcEntry(entry) ?? []) : [];
  return { caixas, equipe: pc.equipe.slice(0, 6).flatMap((entry) => parsePcEntry(entry) ?? []), ...(versao ? { versao } : {}), ...(amigos ? { amigos } : {}), ...(semVaga.length ? { semVaga } : {}) };
}
