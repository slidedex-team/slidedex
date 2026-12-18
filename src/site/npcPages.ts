import { html, icon, number, page, raw, type Html } from "./html.js";
import type { IconName } from "./icons.js";
import { NPC_KINDS, npcMapLink, type Npc, type NpcBattle, type NpcKind } from "./npcs.js";
import { catalogTabs } from "./pages.js";

const KIND_ICONS: Record<NpcKind, IconName> = { treinador: "swords", lider: "shield", elite: "crown", rival: "flame", loja: "store", pessoa: "message-square-quote" };
const KIND_LABELS: Record<NpcKind, string> = { treinador: "Treinador", lider: "Líder de Ginásio", elite: "Liga Pokémon", rival: "Rival", loja: "Loja", pessoa: "Pessoa" };

const sprite = (npc: Npc, size: "s" | "m" = "s") =>
  npc.gfx
    ? html`<img class="px npc-ow ${size}" src="/img/npc/${npc.gfx.replace(/^OBJ_EVENT_GFX_/, "").toLowerCase().replace(/_/g, "-")}.png" alt="" loading="lazy">`
    : html`<span class="npc-ow none">${icon(KIND_ICONS[npc.kind])}</span>`;

const money = (value: number) => html`<span class="price">${icon("coins")}<span>₽${number(value)}</span></span>`;

/** A equipe em miniatura: o ícone de cada Pokémon com o nível. */
const teamIcons = (battle: NpcBattle) =>
  html`<span class="npc-team">${battle.team.map((mon) => html`<a href="/pokedex/${mon.slug}" title="${mon.label}, nível ${mon.level}"><img class="px" src="/img/pokemon/${mon.slug}/icon.png" alt="${mon.label}" width="32" height="32" loading="lazy"><small>${mon.level}</small></a>`)}</span>`;

function npcRow(npc: Npc): Html {
  const first = npc.battles[0];
  const q = [npc.name, npc.className, npc.mapLabel, npc.place, ...(npc.shop ?? []).map((entry) => entry.label), ...(first?.team ?? []).map((mon) => mon.label)].join(" ").toLowerCase();
  const title = npc.battles.length ? html`<span class="npc-class">${npc.className}</span> <b>${npc.name}</b>` : html`<b>${npc.name}</b>`;
  const starters = /^Se você/.test(first?.label ?? "");
  const tags = [
    npc.double ? html`<span class="tag">Batalha dupla</span>` : "",
    npc.badge ? html`<span class="tag red">${npc.badge}</span>` : "",
    npc.battles.length > 1 ? html`<span class="tag">${starters ? "Equipe conforme o seu inicial" : "Tem revanche"}</span>` : "",
    npc.later ? html`<span class="tag amber">Aparece mais tarde</span>` : "",
  ];
  const name = npc.slug ? html`<a class="npc-name" href="/npcs/${npc.slug}">${title}</a>` : html`<span class="npc-name">${title}</span>`;
  return html`<article class="npc" data-q="${q}" data-tipo="${npc.kind}" data-lugar="${npc.placeKey}"${npc.classKey ? raw(' data-classe="' + npc.classKey + '"') : ""}>
  ${npc.slug ? html`<a class="npc-spr" href="/npcs/${npc.slug}" tabindex="-1" aria-hidden="true">${sprite(npc)}</a>` : html`<span class="npc-spr">${sprite(npc)}</span>`}
  <div class="npc-main">
    <p class="npc-h">${name}${tags}</p>
    <p class="npc-where">${icon("map-pin")}<a href="${npcMapLink(npc)}" title="Ver no mapa">${npc.mapLabel}</a></p>
    ${first ? teamIcons(first) : ""}
    ${npc.shop ? html`<span class="npc-shop">${npc.shop.map((entry) => html`<a href="/itens/${entry.name}" title="${entry.label}: ₽${number(entry.price)}"><img class="px" src="/img/item/${entry.name}.png" alt="${entry.label}" width="24" height="24" loading="lazy"></a>`)}</span>` : ""}
  </div>
  <div class="npc-meta">${first ? money(first.prize) : ""}${npc.slug ? html`<a class="btn btn-xs btn-ghost" href="/npcs/${npc.slug}">Ver equipe</a>` : html`<a class="btn btn-xs btn-ghost" href="${npcMapLink(npc)}">${icon("map")}<span>No mapa</span></a>`}</div>
</article>`;
}

/** NPCs: todo mundo do mapa, com busca e filtros por tipo, lugar e classe de treinador. */
export function npcsPage(npcs: Npc[]): string {
  const places = [...new Map(npcs.map((npc) => [npc.placeKey, npc.place])).entries()];
  const classes = [...new Map(npcs.filter((npc) => npc.classKey).map((npc) => [npc.classKey!, npc.className])).entries()].sort((a, b) => a[1].localeCompare(b[1], "pt-BR"));
  const count = (kind: NpcKind) => npcs.filter((npc) => npc.kind === kind).length;
  const fighters = npcs.filter((npc) => npc.battles.length).length;
  return page({
    title: "NPCs",
    active: "pokedex",
    page: "lista",
    description: "Os treinadores, líderes de ginásio, a Elite dos Quatro, o rival, as lojas e as pessoas do mapa do SlideDex, com equipe, prêmio e onde estão.",
    body: html`<div class="screen"><div class="wrap detail">
<div class="page-h"><div><h1>NPCs</h1><p>${number(npcs.length)} pessoas no mapa de Kanto e das Sevii Islands, ${number(fighters)} delas para batalhar. Clique no lugar para ver no mapa.</p></div>${catalogTabs("npcs")}</div>
<div class="filters" data-list="npcs">
  <label class="search">${icon("search")}<input type="search" name="q" placeholder="Buscar nome, classe, lugar ou Pokémon" aria-label="Buscar NPC"></label>
  <select name="lugar" aria-label="Lugar"><option value="">Todos os lugares</option>${places.map(([key, label]) => html`<option value="${key}">${label}</option>`)}</select>
  <select name="classe" aria-label="Classe de treinador"><option value="">Todas as classes</option>${classes.map(([key, label]) => html`<option value="${key}">${label}</option>`)}</select>
  <input type="hidden" name="tipo" value="">
  <div class="tabs" data-field="tipo" role="group" aria-label="Tipo">
    <button type="button" data-value="" aria-pressed="true">${icon("users")}<span>Todos</span><span class="count">${npcs.length}</span></button>
    ${NPC_KINDS.map(([kind, label]) => html`<button type="button" data-value="${kind}" aria-pressed="false">${icon(KIND_ICONS[kind])}<span>${label}</span><span class="count">${count(kind)}</span></button>`)}
  </div>
</div>
<div id="npcs">
${places.map(([key, label]) => html`<section class="group" data-group>
  <h2 class="hd">${icon("map-pin")}<span>${label}</span></h2>
  <div class="npc-list">${npcs.filter((npc) => npc.placeKey === key).map(npcRow)}</div>
</section>`)}
</div>
<p class="empty" hidden>Ninguém encontrado com esses filtros.</p>
</div></div>`,
  });
}

function battleSection(battle: NpcBattle, index: number, total: number): Html {
  const title = battle.label ?? (total > 1 ? "Luta " + (index + 1) : "Equipe");
  return html`<section class="card">
  <div class="npc-bh"><h2 class="hd">${icon("swords")}<span>${title}</span></h2><span class="npc-prize"><span class="muted small">Prêmio</span>${money(battle.prize)}</span></div>
  <div class="npc-mons">${battle.team.map((mon) => html`<div class="npc-mon">
    <a class="npc-mon-art" href="/pokedex/${mon.slug}"><img class="px" src="/img/pokemon/${mon.slug}/front.png" alt="" width="96" height="96" loading="lazy"></a>
    <p><a class="npc-mon-name" href="/pokedex/${mon.slug}">${mon.label}</a> <span class="npc-lv">Nv. ${mon.level}</span></p>
    ${mon.item ? html`<a class="npc-item" href="/itens/${mon.item.name}"><img class="px" src="/img/item/${mon.item.name}.png" alt="" width="24" height="24">${mon.item.label}</a>` : ""}
    <ul class="npc-moves">${mon.moves.map((move) => html`<li><a href="/golpes/${move.name}">${move.label}</a></li>`)}</ul>
  </div>`)}</div>
</section>`;
}

/** A página de um treinador: a foto de batalha, o que ele fala, cada equipe com os golpes e o prêmio. */
export function npcPage(npc: Npc): string {
  const kind = KIND_LABELS[npc.kind].startsWith(npc.className) ? "" : KIND_LABELS[npc.kind];
  const said: [string, string | undefined][] = [["Antes da batalha", npc.texts?.intro], ["Quando perde", npc.texts?.defeat], ["Depois", npc.texts?.after]];
  return page({
    title: npc.className + " " + npc.name,
    active: "pokedex",
    description: npc.className + " " + npc.name + " em " + npc.mapLabel + ": equipe, golpes e prêmio no SlideDex.",
    body: html`<div class="screen"><div class="wrap detail">
<p class="crumb"><a href="/npcs">${icon("chevron-left")}<span>NPCs</span></a></p>
<section class="mon-head npc-head">
  <div class="mon-art">${npc.pic ? html`<img class="px" src="/img/treinador/${npc.pic}.png" alt="${npc.className} ${npc.name}" width="128" height="128">` : sprite(npc, "m")}</div>
  <div>
    ${kind || npc.double ? html`<p class="no">${[kind, npc.double ? "Batalha dupla" : ""].filter(Boolean).join(" · ")}</p>` : ""}
    <h1><span class="h1-sub">${npc.className}</span> ${npc.name}</h1>
    <p class="genus">${npc.place === npc.mapLabel ? npc.place : npc.mapLabel + " · " + npc.place}</p>
    <p class="types">${npc.badge ? html`<span class="pill">${npc.badge}</span>` : ""}<a class="btn btn-s btn-ink" href="${npcMapLink(npc)}">${icon("map")}<span>Ver no mapa</span></a></p>
    ${said.filter(([, text]) => text).map(([label, text]) => html`<blockquote>${text}<cite>${label}</cite></blockquote>`)}
  </div>
</section>
${npc.battles.map((battle, index) => battleSection(battle, index, npc.battles.length))}
<p class="muted small">Os golpes são os do jogo: os escolhidos para ele ou, sem escolha, os quatro últimos que o Pokémon aprende até aquele nível.</p>
</div></div>`,
  });
}
