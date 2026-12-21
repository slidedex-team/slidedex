import { NPC_KINDS, npcMapLink, type Npc, type NpcBattle, type NpcKind } from "./npcs.js";

/**
 * As pessoas do mapa como o navegador recebe (a página NPCs e a de cada treinador): a lista com o que os filtros usam e
 * o detalhe com as falas e as equipes. Quem monta a lista é o npcs.ts; quem desenha é o React.
 */

const KIND_LABELS: Record<NpcKind, string> = { treinador: "Treinador", lider: "Líder de Ginásio", elite: "Liga Pokémon", rival: "Rival", loja: "Loja", pessoa: "Pessoa" };

/** O boneco do mapa de cada um (/img/npc/<nome>.png). */
const spriteOf = (npc: Npc) => (npc.gfx ? npc.gfx.replace(/^OBJ_EVENT_GFX_/, "").toLowerCase().replace(/_/g, "-") : null);

const team = (battle: NpcBattle) => battle.team.map((mon) => ({ slug: mon.slug, nome: mon.label, nivel: mon.level }));

/** As etiquetas da linha (batalha dupla, insígnia, revanche ou equipe pelo inicial, aparece mais tarde). */
function tags(npc: Npc): { texto: string; cor?: "red" | "amber" }[] {
  const first = npc.battles[0];
  const starters = /^Se você/.test(first?.label ?? "");
  return [
    npc.double ? { texto: "Batalha dupla" } : null,
    npc.badge ? { texto: npc.badge, cor: "red" as const } : null,
    npc.battles.length > 1 ? { texto: starters ? "Equipe conforme o seu inicial" : "Tem revanche" } : null,
    npc.later ? { texto: "Aparece mais tarde", cor: "amber" as const } : null,
  ].filter((entry) => entry !== null);
}

/** A lista da página NPCs, com os lugares e as classes para os filtros e quantos há de cada tipo. */
export function npcList(npcs: Npc[]) {
  const places = [...new Map(npcs.map((npc) => [npc.placeKey, npc.place])).entries()].map(([id, nome]) => ({ id, nome }));
  const classes = [...new Map(npcs.filter((npc) => npc.classKey).map((npc) => [npc.classKey!, npc.className])).entries()].sort((a, b) => a[1].localeCompare(b[1], "pt-BR")).map(([id, nome]) => ({ id, nome }));
  return {
    total: npcs.length,
    batalham: npcs.filter((npc) => npc.battles.length).length,
    tipos: NPC_KINDS.map(([id, nome]) => ({ id, nome, total: npcs.filter((npc) => npc.kind === id).length })),
    lugares: places,
    classes,
    npcs: npcs.map((npc) => {
      const first = npc.battles[0];
      return {
        ...(npc.slug ? { slug: npc.slug } : {}),
        tipo: npc.kind,
        classe: npc.className,
        ...(npc.classKey ? { classeId: npc.classKey } : {}),
        treinador: npc.battles.length > 0,
        nome: npc.name,
        mapa: npc.mapLabel,
        lugarId: npc.placeKey,
        link: npcMapLink(npc),
        boneco: spriteOf(npc),
        etiquetas: tags(npc),
        ...(first ? { equipe: team(first), premio: first.prize } : {}),
        ...(npc.shop ? { loja: npc.shop.map((entry) => ({ slug: entry.name, nome: entry.label, preco: entry.price })) } : {}),
      };
    }),
  };
}

/** A página de um treinador: a foto de batalha, o que ele fala, cada equipe com os golpes e o prêmio. */
export function npcDetail(npc: Npc) {
  const kind = KIND_LABELS[npc.kind].startsWith(npc.className) ? "" : KIND_LABELS[npc.kind];
  const said: [string, string | undefined][] = [["Antes da batalha", npc.texts?.intro], ["Quando perde", npc.texts?.defeat], ["Depois", npc.texts?.after]];
  return {
    slug: npc.slug ?? null,
    tipo: npc.kind,
    tipoNome: kind,
    classe: npc.className,
    nome: npc.name,
    mapa: npc.mapLabel,
    lugar: npc.place,
    dupla: Boolean(npc.double),
    insignia: npc.badge ?? null,
    link: npcMapLink(npc),
    foto: npc.pic ?? null,
    boneco: spriteOf(npc),
    falas: said.flatMap(([quando, texto]) => (texto ? [{ quando, texto }] : [])),
    lutas: npc.battles.map((battle, index) => ({
      titulo: battle.label ?? (npc.battles.length > 1 ? "Luta " + (index + 1) : "Equipe"),
      premio: battle.prize,
      ...(battle.items ? { itens: battle.items.map((item) => ({ slug: item.name, nome: item.label, qtd: item.count })) } : {}),
      equipe: battle.team.map((mon) => ({ slug: mon.slug, nome: mon.label, nivel: mon.level, ...(mon.item ? { item: { slug: mon.item.name, nome: mon.item.label } } : {}), golpes: mon.moves.map((move) => ({ slug: move.name, nome: move.label })) })),
    })),
  };
}
