import { useCallback, useEffect, useMemo, useState, type CSSProperties, type DragEvent, type ReactNode } from "react";
import { TypeBadge } from "../components/Badge.js";
import { Button, ButtonLink } from "../components/Button.js";
import { Drawer } from "../components/Drawer.js";
import { EmptyState } from "../components/EmptyState.js";
import { SearchInput, Select, Toggle } from "../components/Fields.js";
import { Icon } from "../components/Icon.js";
import { Skeleton } from "../components/Skeleton.js";
import { ItemIcon, pokemonImg } from "../components/Sprites.js";
import { Heading, Page, PageHeader } from "../components/Window.js";
import { boot } from "../boot.js";
import { ago, fmt } from "../format.js";
import { fetchJson } from "../hooks/useQuery.js";
import { useNow, useTitle } from "../hooks/usePage.js";
import { Link, setSearch, useLocation } from "../router.js";

/** GET /api/eu/pc: o PC de quem entrou (src/modules/site/pc.ts), conferido no site (src/site/pc.ts). */
interface Egg {
  ovo: true;
  ref: string;
  nome: string;
  frase: string;
  memo: string;
}
interface Mon {
  ovo?: undefined;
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
type Entry = Mon | Egg;
interface Box {
  nome: string;
  papel: number;
  pokemon: (Entry | null)[];
}
interface Pc {
  caixas: Box[];
  equipe: Entry[];
  /** A versão do PC que a pessoa está vendo: cada escrita leva ela, e o bot recusa se o PC mudou. */
  versao?: string;
  /** Quem não tem vaga (PC de antes do limite de 420): aparece à parte, sem mover. */
  semVaga?: Entry[];
}
interface Reply {
  jogo?: boolean;
  carregando?: true;
  pc?: Pc;
  atualizado?: number;
  erro?: string;
  /** POST /api/eu/pc: o aviso do bot, ou o pedido que ele ainda não respondeu. */
  aviso?: string;
  pedido?: string;
}

/** Onde está o Pokémon escolhido: numa vaga de uma caixa ou na equipe. */
type Spot = { area: "caixa"; box: number; slot: number } | { area: "equipe"; slot: number };
const sameSpot = (a: Spot | null, b: Spot) => Boolean(a && a.area === b.area && a.slot === b.slot && (a.area === "equipe" || a.box === (b as { box: number }).box));
/** O lugar como o bot entende (pcSlots.ts: PcSpot). */
const botSpot = (spot: Spot) => (spot.area === "equipe" ? { party: spot.slot } : { box: spot.box, slot: spot.slot });
/** Os 16 papéis de parede do FRLG, na ordem dos arquivos (src/modules/pc-render: PC_WALLPAPERS). */
const WALLPAPERS = ["Floresta", "Cidade", "Deserto", "Savana", "Rochedo", "Vulcão", "Neve", "Caverna", "Praia", "Fundo do mar", "Rio", "Céu", "Bolinhas", "Centro Pokémon", "Máquina", "Simples"];
/** O nome da caixa no jogo: até 8 letras (BOX_NAME_LENGTH). */
const BOX_NAME_LENGTH = 8;
/** Quanto a página espera a resposta de uma escrita antes de dizer que o bot não respondeu. */
const WRITE_WAIT_MS = 40_000;

const COLUMNS = 6;
const img = (name: string) => "/img/pc/" + name + ".png?v=" + boot.config.img;
const iconOf = (entry: Entry) => (entry.ovo ? img("ovo") : "/img/pc/icone/" + entry.especie + ".png?v=" + boot.config.img + (entry.forma ? "&forma=" + entry.forma : ""));
const at = (x: number, y: number) => ({ ["--x" as string]: x, ["--y" as string]: y }) as CSSProperties;
const STATUS: Record<string, string> = { sleep: "Dormindo", poison: "Envenenado", toxic: "Muito envenenado", paralysis: "Paralisado", burn: "Queimado", freeze: "Congelado" };
const LEVELS = [
  { id: "", nome: "Qualquer nível" },
  { id: "1-20", nome: "Nível 1 a 20" },
  { id: "21-40", nome: "Nível 21 a 40" },
  { id: "41-60", nome: "Nível 41 a 60" },
  { id: "61-80", nome: "Nível 61 a 80" },
  { id: "81-100", nome: "Nível 81 a 100" },
];
const plain = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

interface Filters {
  q: string;
  tipo: string;
  nivel: string;
  shiny: boolean;
}
const active = (filters: Filters) => Boolean(filters.q.trim() || filters.tipo || filters.nivel || filters.shiny);

/** O Pokémon passa na busca: o nome ou a espécie, o tipo, a faixa de nível e o brilhante (o ovo só pelo nome). */
function matches(entry: Entry, filters: Filters): boolean {
  const q = plain(filters.q.trim());
  if (entry.ovo) return !filters.tipo && !filters.nivel && !filters.shiny && Boolean(q) && plain(entry.nome).includes(q);
  if (q && !plain(entry.nome).includes(q) && !plain(entry.nomeEspecie).includes(q)) return false;
  if (filters.tipo && !entry.tipos.includes(filters.tipo)) return false;
  if (filters.nivel) {
    const [min, max] = filters.nivel.split("-").map(Number);
    if (entry.nivel < min! || entry.nivel > max!) return false;
  }
  return !filters.shiny || Boolean(entry.shiny);
}

/**
 * Mover Pokémon (MOVE POKéMON do PC do Bill): ligado, tocar num Pokémon pega e tocar numa vaga solta (com alguém lá, os
 * dois trocam de lugar); com o mouse, arrastar também. Quem confere e salva é o bot: a tela só muda com a resposta dele.
 */
interface Mover {
  on: boolean;
  held: Spot | null;
  busy: boolean;
  /** Arrastou de um lugar e soltou em outro. */
  dragged: (from: Spot, to: Spot) => void;
}
const DRAG_TYPE = "application/x-pokemon-box";

/** Os eventos de arrastar de um lugar (o Pokémon) e de soltar nele (o Pokémon ou a vaga livre). */
function dragProps(mover: Mover, spot: Spot, entry: Entry | null) {
  if (!mover.on || mover.busy) return {};
  return {
    draggable: entry ? true : undefined,
    onDragStart: entry ? (event: DragEvent) => event.dataTransfer.setData(DRAG_TYPE, JSON.stringify(spot)) : undefined,
    onDragOver: (event: DragEvent) => {
      if (event.dataTransfer.types.includes(DRAG_TYPE)) event.preventDefault();
    },
    onDrop: (event: DragEvent) => {
      const from = event.dataTransfer.getData(DRAG_TYPE);
      if (!from) return;
      event.preventDefault();
      mover.dragged(JSON.parse(from) as Spot, spot);
    },
  };
}

/** O ícone do jogo numa vaga (botão de 24x24 pixels do GBA, como o passo da grade do PC). */
function Slot({ entry, x, y, current, dim, onPick, label, spot, mover }: { entry: Entry; x: number; y: number; current: boolean; dim: boolean; onPick: () => void; label: string; spot: Spot; mover: Mover }) {
  const held = sameSpot(mover.held, spot);
  return (
    <button type="button" className={"pc-at pc-slot" + (dim ? " dim" : "") + (held ? " held" : "") + (mover.on ? " pc-target" : "")} style={at(x, y)} aria-label={held ? label + " (pego)" : label} aria-current={current || undefined} aria-pressed={mover.on ? held : undefined} data-tip={label} onClick={onPick} {...dragProps(mover, spot, entry)}>
      <span className="pc-icon" style={{ backgroundImage: "url(" + iconOf(entry) + ")" }} />
    </button>
  );
}

/** Uma vaga livre, que só vira botão com o Mover ligado (para soltar o Pokémon pego ali). */
function FreeSlot({ x, y, label, onPick, spot, mover }: { x: number; y: number; label: string; onPick: () => void; spot: Spot; mover: Mover }) {
  return <button type="button" className="pc-at pc-slot pc-target" style={at(x, y)} aria-label={label} data-tip={label} disabled={!mover.held || mover.busy} onClick={onPick} {...dragProps(mover, spot, null)} />;
}

/** A mão do PC: aberta no Pokémon do resumo, fechada (CURSOR_ANIM_FIST) no Pokémon pego. */
const hand = (x: number, y: number, fist: boolean) => <span className={"pc-at pc-art pc-hand" + (fist ? " fist" : "")} style={{ ...at(x, y), backgroundImage: "url(" + img("mao") + ")" }} />;

const labelOf = (entry: Entry) => (entry.ovo ? "Ovo" : entry.nome + (entry.nome !== entry.nomeEspecie ? " (" + entry.nomeEspecie + ")" : "") + ", Nv. " + entry.nivel + (entry.shiny ? ", brilhante" : ""));

/** A caixa como no PC do FRLG: o papel de parede, o nome entre as setas e a grade de 6x5 (posições de pokemon_storage_system_graphics.c). */
function BoxScreen({ box, index, total, spot, filters, onPick, onBox, mover }: { box: Box; index: number; total: number; spot: Spot | null; filters: Filters; onPick: (slot: number) => void; onBox: (box: number) => void; mover: Mover }) {
  const filtering = active(filters);
  const heldHere = mover.held?.area === "caixa" && mover.held.box === index ? mover.held.slot : -1;
  const chosen = heldHere >= 0 ? heldHere : spot?.area === "caixa" && spot.box === index ? spot.slot : -1;
  const where = (slot: number): Spot => ({ area: "caixa", box: index, slot });
  return (
    <div className="pc-art pc-box shrink-0" style={{ backgroundImage: "url(" + img("papel-" + box.papel) + ")" }} role="group" aria-label={box.nome}>
      <button type="button" className="pc-at pc-art pc-arrow" style={{ ...at(8, 4), backgroundImage: "url(" + img("setas") + ")" }} aria-label="Caixa anterior" onClick={() => onBox((index + total - 1) % total)} />
      <p className="pc-title pixel-2 lg:pixel-3" aria-live="polite">
        {box.nome}
      </p>
      <button type="button" className="pc-at pc-art pc-arrow right" style={{ ...at(144, 4), backgroundImage: "url(" + img("setas") + ")" }} aria-label="Próxima caixa" onClick={() => onBox((index + 1) % total)} />
      {box.pokemon.map((entry, slot) =>
        entry ? (
          <Slot key={slot} entry={entry} x={8 + (slot % COLUMNS) * 24} y={16 + Math.floor(slot / COLUMNS) * 24} current={slot === chosen} dim={filtering && !matches(entry, filters)} onPick={() => onPick(slot)} label={labelOf(entry)} spot={where(slot)} mover={mover} />
        ) : mover.on ? (
          <FreeSlot key={slot} x={8 + (slot % COLUMNS) * 24} y={16 + Math.floor(slot / COLUMNS) * 24} label={"Vaga " + (slot + 1) + " livre"} onPick={() => onPick(slot)} spot={where(slot)} mover={mover} />
        ) : null,
      )}
      {chosen >= 0 ? hand(4 + (chosen % COLUMNS) * 24, Math.floor(chosen / COLUMNS) * 24, heldHere >= 0) : null}
    </div>
  );
}

/** O painel da equipe do PC (gPokeStoragePartyMenu_Tilemap): o 1º na vaga grande e os outros 5 à direita. */
function PartyPanel({ party, spot, filters, onPick, mover }: { party: Entry[]; spot: Spot | null; filters: Filters; onPick: (slot: number) => void; mover: Mover }) {
  const filtering = active(filters);
  const heldHere = mover.held?.area === "equipe" ? mover.held.slot : -1;
  const chosen = heldHere >= 0 ? heldHere : spot?.area === "equipe" ? spot.slot : -1;
  const free = party.length;
  const panel = { backgroundImage: "url(" + img("equipe") + ")" };
  return (
    <div className="pc-art pc-party shrink-0" style={panel} role="group" aria-label="Equipe">
      <span className="pc-party-cancel" style={panel} aria-hidden="true" />
      {[1, 2, 3, 4, 5].map((slot) => (
        <span key={slot} className="pc-at pc-art" style={{ ...at(56, 8 + (slot - 1) * 24), width: "calc(var(--u) * 32)", height: "calc(var(--u) * 24)", backgroundImage: "url(" + img(party[slot] ? "vaga-ocupada" : "vaga-livre") + ")" }} aria-hidden="true" />
      ))}
      {party.map((entry, slot) => (
        <Slot key={slot} entry={entry} x={slot === 0 ? 12 : 60} y={slot === 0 ? 52 : 4 + (slot - 1) * 24} current={slot === chosen} dim={filtering && !matches(entry, filters)} onPick={() => onPick(slot)} label={labelOf(entry)} spot={{ area: "equipe", slot }} mover={mover} />
      ))}
      {mover.on && free < 6 ? <FreeSlot x={free === 0 ? 12 : 60} y={free === 0 ? 52 : 4 + (free - 1) * 24} label="Vaga livre na equipe" onPick={() => onPick(free)} spot={{ area: "equipe", slot: free }} mover={mover} /> : null}
      {chosen >= 0 ? hand(chosen === 0 ? 8 : 56, chosen === 0 ? 36 : (chosen - 1) * 24 - 12, heldHere >= 0) : null}
    </div>
  );
}

/** As 14 caixas em miniatura: o papel de parede, um ponto em cada vaga ocupada (dourado se passa na busca) e quantas tem. */
function BoxList({ boxes, current, filters, onBox }: { boxes: Box[]; current: number; filters: Filters; onBox: (box: number) => void }) {
  const filtering = active(filters);
  return (
    <ol className="-mx-4 flex scrollbar-none gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0 lg:grid lg:grid-cols-[repeat(3,120px)] lg:overflow-visible" aria-label="Caixas">
      {boxes.map((box, index) => {
        const count = box.pokemon.filter(Boolean).length;
        const hits = filtering ? box.pokemon.filter((entry) => entry && matches(entry, filters)).length : 0;
        return (
          <li key={index} className="shrink-0">
            <button type="button" onClick={() => onBox(index)} aria-current={index === current || undefined} className={"box relative flex w-[120px] flex-col items-center gap-1 px-1 py-1.5 text-center " + (index === current ? "bg-ink text-bg" : "bg-raised hover:bg-bg-2")}>
              <span className="pc-thumb" style={{ backgroundImage: "url(" + img("papel-" + box.papel) + ")" }} aria-hidden="true">
                {box.pokemon.map((entry, slot) => (entry ? <i key={slot} className={"pc-dot" + (filtering && matches(entry, filters) ? " hit" : "")} style={{ left: 7 + (slot % COLUMNS) * 12 + "px", top: 11 + Math.floor(slot / COLUMNS) * 12 + "px" }} /> : null))}
              </span>
              <span className="max-w-full truncate text-read">{box.nome}</span>
              <span className={"text-label " + (index === current ? "" : "text-ink-3")}>{count === 30 ? "Cheia" : count + "/30"}</span>
              {hits ? (
                <span className="count absolute top-1 right-1" data-tip={hits === 1 ? "1 na busca" : hits + " na busca"}>
                  {hits}
                </span>
              ) : null}
            </button>
          </li>
        );
      })}
    </ol>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-3 sm:grid-cols-[8.5rem_minmax(0,1fr)] border-b-2 border-line py-2 last:border-0">
      <dt className="text-read text-ink-3">{label}</dt>
      <dd className="min-w-0 text-read">{children}</dd>
    </div>
  );
}

const genderSign = (gender: "male" | "female" | undefined) => (gender === "male" ? <span className="text-blue">♂</span> : gender === "female" ? <span className="text-red">♀</span> : null);

/** O resumo como o do jogo (DADOS POKéMON, ATRIBUTOS e GOLPES), sem IVs e EVs; o ovo só com o que o jogo mostra dele. */
function Summary({ entry, where }: { entry: Entry; where: string }) {
  if (entry.ovo)
    return (
      <div className="p-4 pt-12">
        <div className="flex items-center gap-4">
          <img className="px size-24" src={img("ovo-frente")} alt="" width={96} height={96} />
          <div>
            <p className="pixel-2">{entry.nome}</p>
            <p className="text-label text-ink-3">{where}</p>
          </div>
        </div>
        <p className="mt-4 text-read">{entry.frase}</p>
        <p className="mt-2 text-read text-ink-2">{entry.memo}</p>
      </div>
    );
  const stats: [string, number][] = [
    ["Ataque", entry.atributos.ataque],
    ["Defesa", entry.atributos.defesa],
    ["At. Esp.", entry.atributos.atEsp],
    ["Df. Esp.", entry.atributos.dfEsp],
    ["Velocidade", entry.atributos.veloc],
  ];
  const share = entry.ps.max ? entry.ps.atual / entry.ps.max : 0;
  return (
    <div className="p-4 pt-12">
      <div className="flex items-center gap-4">
        <img className="px size-24 shrink-0" src={pokemonImg(entry.especie, entry.shiny ? "front-shiny" : "front") + (entry.forma ? "&forma=" + entry.forma : "")} alt="" width={96} height={96} />
        <div className="min-w-0">
          <p className="pixel-2 break-words">
            {entry.nome} {genderSign(entry.genero)}
          </p>
          <p className="text-read text-ink-2">
            {"Nº " + String(entry.numero).padStart(3, "0") + " " + entry.nomeEspecie + " · Nv. " + entry.nivel}
          </p>
          <p className="mt-1 flex flex-wrap items-center gap-1.5">
            {entry.tipos.map((type) => (
              <TypeBadge key={type} type={type} small />
            ))}
            {entry.shiny ? (
              <span className="tag">
                <Icon name="sparkles" />
                Brilhante
              </span>
            ) : null}
          </p>
          <p className="mt-1 text-label text-ink-3">{where}</p>
        </div>
      </div>
      <Heading level={3} className="mt-5">
        Dados
      </Heading>
      <dl>
        <Row label="Natureza">{entry.natureza}</Row>
        <Row label="Habilidade">
          {entry.habilidade.nome}
          {entry.habilidade.descricao ? <span className="block text-label text-ink-2">{entry.habilidade.descricao}</span> : null}
        </Row>
        <Row label="Item">
          {entry.item ? (
            <Link to={"/itens/" + entry.item.slug} className="inline-flex items-center gap-1.5 hover:underline">
              <ItemIcon slug={entry.item.slug} />
              {entry.item.nome}
            </Link>
          ) : (
            "Nenhum"
          )}
        </Row>
        <Row label="Poké Ball">
          <span className="inline-flex items-center gap-1.5">
            <ItemIcon slug={entry.bola.slug} />
            {entry.bola.nome}
          </span>
        </Row>
        <Row label="Treinador">
          {entry.ot.nome} {genderSign(entry.ot.genero)}
          <span className="block text-label text-ink-2">{"ID nº " + entry.ot.id}</span>
        </Row>
        <Row label="Encontro">{entry.memo}</Row>
        {entry.status ? <Row label="Status">{STATUS[entry.status] ?? entry.status}</Row> : null}
      </dl>
      <Heading level={3} className="mt-5">
        Atributos
      </Heading>
      <dl>
        <Row label="PS">
          {entry.ps.atual + "/" + entry.ps.max}
          <span className="meter mt-1 block max-w-48">
            <i className={share <= 0.2 ? "bg-red" : share <= 0.5 ? "bg-amber" : "bg-green"} style={{ width: Math.round(share * 100) + "%" }} />
          </span>
        </Row>
        {stats.map(([label, value]) => (
          <Row key={label} label={label}>
            <span className="tnum">{value}</span>
          </Row>
        ))}
        <Row label="Pontos EXP.">
          <span className="tnum">{fmt(entry.exp.atual)}</span>
          <span className="block text-label text-ink-2">{entry.exp.falta === null ? "No nível máximo" : "Faltam " + fmt(entry.exp.falta) + " para o nível " + (entry.nivel + 1)}</span>
        </Row>
      </dl>
      <Heading level={3} className="mt-5">
        Golpes
      </Heading>
      <ul className="flex flex-col gap-1.5">
        {entry.golpes.map((move, index) => (
          <li key={index} className="box flex items-center gap-2 bg-raised px-2.5 py-2">
            <TypeBadge type={move.tipo} small />
            <Link to={"/golpes/" + move.slug} className="min-w-0 flex-1 truncate text-read hover:underline">
              {move.nome}
            </Link>
            <span className="text-label text-ink-2 tnum">{"PP " + move.pp + "/" + move.ppMax}</span>
          </li>
        ))}
      </ul>
      <p className="mt-5">
        <ButtonLink href={"/pokedex/" + entry.especie} size="s" icon="book-open">
          {entry.nomeEspecie + " na Pokédex"}
        </ButtonLink>
      </p>
    </div>
  );
}

/** Quem passou na busca, em todas as caixas e na equipe: o clique leva à caixa certa e abre o resumo. */
function Results({ pc, filters, onPick }: { pc: Pc; filters: Filters; onPick: (spot: Spot) => void }) {
  const found: { spot: Spot; entry: Entry; where: string }[] = [
    ...pc.equipe.flatMap((entry, slot) => (matches(entry, filters) ? [{ spot: { area: "equipe" as const, slot }, entry, where: "Equipe" }] : [])),
    ...pc.caixas.flatMap((box, index) => box.pokemon.flatMap((entry, slot) => (entry && matches(entry, filters) ? [{ spot: { area: "caixa" as const, box: index, slot }, entry, where: box.nome }] : []))),
  ];
  if (!found.length) return <p className="mt-3 text-read text-ink-2">Nenhum Pokémon do PC passa nessa busca.</p>;
  return (
    <div className="mt-3">
      <p className="mb-2 text-label text-ink-3">{found.length === 1 ? "1 Pokémon encontrado" : found.length + " Pokémon encontrados"}</p>
      <ul className="flex flex-wrap gap-1.5">
        {found.slice(0, 60).map(({ spot, entry, where }) => (
          <li key={where + (spot.area === "caixa" ? spot.box + ":" : "") + spot.slot}>
            <button type="button" className="chip" onClick={() => onPick(spot)}>
              <span className="px inline-block size-8" style={{ backgroundImage: "url(" + iconOf(entry) + ")", backgroundSize: "32px auto", backgroundRepeat: "no-repeat" }} aria-hidden="true" />
              {entry.ovo ? "Ovo" : entry.nome + " · Nv. " + entry.nivel}
              <span className="count">{where}</span>
            </button>
          </li>
        ))}
      </ul>
      {found.length > 60 ? <p className="mt-2 text-label text-ink-3">{"E mais " + (found.length - 60) + ": refine a busca."}</p> : null}
    </div>
  );
}

/**
 * As ferramentas da caixa: Mover Pokémon (tocar para pegar e tocar para soltar), o nome da caixa (até 8 letras, como o
 * NAME do jogo) e o papel de parede (os 16 do FRLG). O aviso ou o erro é o que o bot respondeu.
 */
function Tools(props: {
  pc: Pc;
  box: number;
  moving: boolean;
  sending: boolean;
  editing: "nome" | "papel" | null;
  name: string;
  heldLabel: string | undefined;
  note: { aviso?: string; erro?: string } | null;
  onMoving: (on: boolean) => void;
  onDrop: () => void;
  onEdit: (what: "nome" | "papel" | null) => void;
  onName: (name: string) => void;
  onSave: (body: Record<string, unknown>) => void;
}) {
  const { pc, box, moving, sending, editing, name, heldLabel, note } = props;
  const current = pc.caixas[box]!;
  if (!pc.versao) return <p className="max-w-[480px] text-center text-read text-ink-3">O bot ainda não aceita mudanças pelo site. Para mover, use o PC de um Centro Pokémon no Discord.</p>;
  return (
    <div className="flex w-full max-w-[480px] flex-col gap-3">
      <div className="flex flex-wrap justify-center gap-2" role="toolbar" aria-label="Ferramentas da caixa">
        <Button size="s" variant={moving ? "ink" : "ghost"} icon="hand" aria-pressed={moving} disabled={sending} onClick={() => props.onMoving(!moving)}>
          Mover Pokémon
        </Button>
        <Button size="s" variant={editing === "nome" ? "ink" : "ghost"} icon="tag" aria-pressed={editing === "nome"} disabled={sending} onClick={() => props.onEdit(editing === "nome" ? null : "nome")}>
          Nome da caixa
        </Button>
        <Button size="s" variant={editing === "papel" ? "ink" : "ghost"} icon="layers-2" aria-pressed={editing === "papel"} disabled={sending} onClick={() => props.onEdit(editing === "papel" ? null : "papel")}>
          Papel de parede
        </Button>
      </div>
      {moving ? (
        <div className="box bg-raised px-3 py-2.5">
          {heldLabel ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-read">
                <span className="text-label text-ink-3">Pego: </span>
                {heldLabel}
              </p>
              <Button size="xs" icon="x" disabled={sending} onClick={props.onDrop}>
                Largar
              </Button>
            </div>
          ) : null}
          <p className={"text-read text-ink-2" + (heldLabel ? " mt-1" : "")}>
            {heldLabel
              ? "Toque na vaga de destino, nesta caixa, em outra (pelas setas ou pela lista de caixas) ou na equipe. Se a vaga tiver alguém, os dois trocam de lugar."
              : "Toque num Pokémon para pegar e depois na vaga para soltar. Com o mouse, também dá para arrastar."}
          </p>
        </div>
      ) : null}
      {editing === "nome" ? (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            props.onSave({ acao: "pcnome", caixa: box, nome: name });
          }}
        >
          <label className="input min-w-0 flex-1">
            <span className="sr-only">{"Nome da caixa " + (box + 1)}</span>
            <input value={name} maxLength={BOX_NAME_LENGTH} placeholder={"CAIXA " + (box + 1)} autoComplete="off" autoFocus onChange={(event) => props.onName(event.target.value)} />
          </label>
          <Button size="s" variant="red" icon="check" type="submit" disabled={sending}>
            Salvar
          </Button>
          <p className="w-full text-label text-ink-3">{"Até " + BOX_NAME_LENGTH + " letras. Vazio volta para CAIXA " + (box + 1) + "."}</p>
        </form>
      ) : null}
      {editing === "papel" ? (
        <ul className="grid grid-cols-4 gap-2" aria-label={"Papel de parede de " + current.nome}>
          {WALLPAPERS.map((label, index) => (
            <li key={index}>
              <button type="button" className={"box flex w-full flex-col items-center gap-1 px-1 py-1.5 " + (index === current.papel ? "bg-ink text-bg" : "bg-raised hover:bg-bg-2")} aria-pressed={index === current.papel} disabled={sending} onClick={() => index !== current.papel && props.onSave({ acao: "pcpapel", caixa: box, papel: index })}>
                <span className="pc-thumb w-full max-w-[80px]" style={{ backgroundImage: "url(" + img("papel-" + index) + ")" }} aria-hidden="true" />
                <span className="max-w-full truncate text-label">{label}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <p className={"min-h-6 text-center text-read " + (note?.erro ? "text-red-ink" : note?.aviso ? "text-green" : "text-ink-3")} role="status" aria-live="polite">
        {sending ? "O bot está conferindo e salvando…" : (note?.erro ?? note?.aviso ?? "")}
      </p>
    </div>
  );
}

function Loading() {
  return (
    <div className="pc flex flex-col gap-4 lg:flex-row" aria-busy="true">
      <Skeleton variant="card" className="h-[288px] w-[320px] max-w-full lg:h-[432px] lg:w-[480px]" />
      <Skeleton variant="card" className="hidden h-[480px] w-[288px] lg:block" />
      <p className="sr-only">Abrindo o PC…</p>
    </div>
  );
}

/** A Pokémon Box: o PC de Kanto de quem entrou (as caixas, a equipe e o resumo de cada Pokémon), com o Mover, o nome e o papel de parede. */
export default function BoxPage() {
  useTitle("Pokémon Box");
  const now = useNow();
  const { search } = useLocation();
  const [reply, setReply] = useState<{ status: number; body: Reply | null }>();
  const [busy, setBusy] = useState(false);
  const [spot, setSpot] = useState<Spot | null>(null);
  const [open, setOpen] = useState(false);
  const [filters, setFilters] = useState<Filters>({ q: "", tipo: "", nivel: "", shiny: false });
  const [moving, setMoving] = useState(false);
  const [held, setHeld] = useState<Spot | null>(null);
  const [sending, setSending] = useState(false);
  const [note, setNote] = useState<{ aviso?: string; erro?: string } | null>(null);
  const [editing, setEditing] = useState<"nome" | "papel" | null>(null);
  const [name, setName] = useState("");
  const box = Math.min(13, Math.max(0, (Number(search.get("caixa")) || 1) - 1));

  const load = useCallback(async (novo = false) => {
    setBusy(true);
    const result = await fetchJson("/api/eu/pc" + (novo ? "?novo=1" : ""));
    setReply(result);
    setHeld(null);
    setBusy(false);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  // o bot ainda não respondeu: pergunta de novo (o site segura o pedido e devolve assim que o PC chega)
  useEffect(() => {
    if (!reply?.body?.carregando) return;
    const timer = setTimeout(() => void load(), 600);
    return () => clearTimeout(timer);
  }, [reply, load]);

  const goBox = useCallback(
    (index: number) => {
      const params = new URLSearchParams(window.location.search);
      if (index) params.set("caixa", String(index + 1));
      else params.delete("caixa");
      setSearch(params);
    },
    [],
  );
  const close = useCallback(() => setOpen(false), []);

  const pc = reply?.body?.pc;
  const entryAt = useCallback((where: Spot) => (!pc ? undefined : where.area === "equipe" ? pc.equipe[where.slot] : (pc.caixas[where.box]?.pokemon[where.slot] ?? undefined)), [pc]);

  /**
   * Uma escrita no PC: vai ao bot com a versão que a pessoa está vendo e espera a resposta dele (o site segura até 8 s
   * e devolve o id do pedido; a página pergunta de novo). Nada muda na tela antes: só o PC que o bot devolve.
   */
  const write = useCallback(
    async (body: Record<string, unknown>) => {
      if (!pc?.versao || sending) return false;
      setSending(true);
      setNote(null);
      let result = await fetchJson("/api/eu/pc", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...body, versao: pc.versao }) });
      const started = Date.now();
      while (result.body?.pedido && !result.body.aviso && !result.body.erro && Date.now() - started < WRITE_WAIT_MS) result = await fetchJson("/api/eu/pc?pedido=" + encodeURIComponent(result.body.pedido));
      const answer = (result.body ?? {}) as Reply;
      if (answer.pc) setReply({ status: 200, body: { jogo: true, pc: answer.pc, atualizado: Date.now() } });
      if (answer.aviso) setNote({ aviso: answer.aviso });
      else if (answer.erro) setNote({ erro: answer.erro });
      else setNote({ erro: "O bot não respondeu a tempo. Clique em Atualizar para ver como o PC ficou." });
      setHeld(null);
      setSending(false);
      return Boolean(answer.aviso);
    },
    [pc?.versao, sending],
  );
  const move = useCallback(
    (from: Spot, to: Spot) => {
      const entry = entryAt(from);
      if (!entry || sameSpot(from, to)) return;
      void write({ acao: "pcmover", de: botSpot(from), para: botSpot(to), ref: entry.ref });
    },
    [entryAt, write],
  );

  const pick = useCallback(
    (next: Spot) => {
      if (sending) return;
      if (moving) {
        // Mover ligado: o primeiro toque pega, o segundo solta (no mesmo lugar, só larga)
        if (!held) {
          if (entryAt(next)) setHeld(next);
        } else if (sameSpot(held, next)) setHeld(null);
        else move(held, next);
        return;
      }
      if (next.area === "caixa") goBox(next.box);
      setSpot(next);
      setOpen(true);
    },
    [goBox, moving, held, sending, entryAt, move],
  );
  const mover: Mover = { on: moving, held, busy: sending, dragged: move };
  const startMove = useCallback(
    (from: Spot | null) => {
      setMoving(true);
      setEditing(null);
      setNote(null);
      setHeld(from);
      setOpen(false);
    },
    [],
  );
  const picked = useMemo(() => {
    if (!pc || !spot) return undefined;
    const entry = spot.area === "equipe" ? pc.equipe[spot.slot] : pc.caixas[spot.box]?.pokemon[spot.slot];
    return entry ? { entry, where: spot.area === "equipe" ? "Na equipe" : "Na " + pc.caixas[spot.box]!.nome } : undefined;
  }, [pc, spot]);
  const heldEntry = held ? entryAt(held) : undefined;
  const typeOptions = useMemo(() => [{ id: "", nome: "Todos os tipos" }, ...Object.entries(boot.config.tipos).map(([id, info]) => ({ id, nome: info.nome }))], []);

  const header = (
    <PageHeader
      title="Pokémon Box"
      aside={
        pc ? (
          <div className="flex items-center gap-3">
            <span className="text-read text-ink-3">{reply?.body?.atualizado ? "Atualizado " + ago(reply.body.atualizado, now) : ""}</span>
            <Button size="s" icon="refresh-cw" onClick={() => void load(true)} disabled={busy}>
              Atualizar
            </Button>
          </div>
        ) : undefined
      }
    >
      O seu PC de Kanto: as caixas, a equipe e o resumo de cada Pokémon. Mova os Pokémon entre as vagas, as caixas e a equipe, dê nome às caixas e troque o papel de parede: o bot confere e salva cada mudança.
    </PageHeader>
  );

  let body: ReactNode;
  if (!reply || reply.body?.carregando) body = <Loading />;
  else if (reply.status === 401)
    body = (
      <EmptyState title="Entre para ver o seu PC" action={<ButtonLink href="/entrar?volta=/pokemon-box" variant="discord" icon="log-in">Entrar com o Discord</ButtonLink>}>
        A Pokémon Box mostra o PC de quem entrou com o Discord.
      </EmptyState>
    );
  else if (reply.body?.jogo === false)
    body = (
      <EmptyState title="Você ainda não tem um PC" action={<ButtonLink href="/comandos" variant="red" icon="sparkles">Como começar</ButtonLink>}>
        O PC abre quando você começa o jogo no Discord.
      </EmptyState>
    );
  else if (!pc)
    body = (
      <EmptyState title="O PC não abriu" art={<img className="px size-16" src={img("ovo")} alt="" width={64} height={64} style={{ objectFit: "cover", objectPosition: "top" }} />} action={<Button icon="refresh-cw" onClick={() => void load(true)} disabled={busy}>Tentar de novo</Button>}>
        {reply.body?.erro ?? "Não deu para falar com o site. Confira a conexão e tente de novo."}
      </EmptyState>
    );
  else {
    const current = pc.caixas[box]!;
    const stored = pc.caixas.reduce((sum, entry) => sum + entry.pokemon.filter(Boolean).length, 0);
    const filtering = active(filters);
    body = (
      <>
        <div className="mb-5 flex flex-wrap items-center gap-2">
          <SearchInput value={filters.q} onChange={(q) => setFilters({ ...filters, q })} placeholder="Buscar pelo nome" className="w-full sm:w-64" />
          <Select value={filters.tipo} onChange={(tipo) => setFilters({ ...filters, tipo })} label="Tipo" options={typeOptions} />
          <Select value={filters.nivel} onChange={(nivel) => setFilters({ ...filters, nivel })} label="Nível" options={LEVELS} />
          <Toggle checked={filters.shiny} onChange={(shiny) => setFilters({ ...filters, shiny })}>
            Só brilhantes
          </Toggle>
          {filtering ? (
            <Button size="s" variant="ghost" icon="x" onClick={() => setFilters({ q: "", tipo: "", nivel: "", shiny: false })}>
              Limpar
            </Button>
          ) : null}
        </div>
        {filtering ? <Results pc={pc} filters={filters} onPick={pick} /> : null}
        <div className={"pc mt-5 grid grid-cols-1 gap-6 lg:grid-cols-[auto_auto_minmax(0,1fr)] lg:items-start"}>
          <section aria-label="Caixa" className="flex flex-col items-center gap-2">
            <div className={moving ? "pc-moving" : undefined} aria-busy={sending || undefined}>
              <BoxScreen box={current} index={box} total={pc.caixas.length} spot={open ? spot : null} filters={filters} onPick={(slot) => pick({ area: "caixa", box, slot })} onBox={goBox} mover={mover} />
            </div>
            <p className="text-center text-read text-ink-3">
              {current.pokemon.filter(Boolean).length === 30 ? "Caixa cheia" : current.pokemon.filter(Boolean).length + " de 30 vagas ocupadas"}
              {" · "}
              {stored === 0 ? "nenhum Pokémon guardado no PC ainda" : stored === 1 ? "1 Pokémon no PC" : stored + " Pokémon no PC"}
            </p>
            <Tools
              pc={pc}
              box={box}
              moving={moving}
              sending={sending}
              editing={editing}
              name={name}
              heldLabel={heldEntry ? labelOf(heldEntry) + (held?.area === "equipe" ? " (equipe)" : held ? " (" + pc.caixas[held.box]!.nome + ")" : "") : undefined}
              note={note}
              onMoving={(on) => (on ? startMove(null) : (setMoving(false), setHeld(null)))}
              onDrop={() => setHeld(null)}
              onEdit={(what) => {
                setEditing(what);
                setMoving(false);
                setHeld(null);
                setNote(null);
                setName(current.nome.startsWith("CAIXA ") ? "" : current.nome);
              }}
              onName={setName}
              onSave={async (body) => {
                if (await write(body)) setEditing(null);
              }}
            />
          </section>
          <section aria-label="Equipe" className="flex flex-col items-center gap-2 max-lg:order-last">
            <Heading level={3} className="mb-0 self-start lg:self-center">
              Equipe
            </Heading>
            <div className={moving ? "pc-moving" : undefined}>
              <PartyPanel party={pc.equipe} spot={open ? spot : null} filters={filters} onPick={(slot) => pick({ area: "equipe", slot })} mover={mover} />
            </div>
          </section>
          <section aria-label="Caixas" className="min-w-0">
            <Heading level={3}>Caixas</Heading>
            <BoxList boxes={pc.caixas} current={box} filters={filters} onBox={goBox} />
            {pc.semVaga?.length ? (
              <div className="mt-5">
                <Heading level={3}>Sem vaga</Heading>
                <p className="mb-2 text-read text-ink-2">Esses Pokémon chegaram quando o PC já tinha os 420 de antes do limite. Eles não somem: ganham vaga quando sobrar espaço nas caixas.</p>
                <ul className="flex flex-wrap gap-1.5">
                  {pc.semVaga.map((entry, index) => (
                    <li key={entry.ref || index} className="chip">
                      <span className="px inline-block size-8" style={{ backgroundImage: "url(" + iconOf(entry) + ")", backgroundSize: "32px auto", backgroundRepeat: "no-repeat" }} aria-hidden="true" />
                      {entry.ovo ? "Ovo" : entry.nome + " · Nv. " + entry.nivel}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </section>
        </div>
        <Drawer open={open && Boolean(picked)} onClose={close} label={picked ? (picked.entry.ovo ? "Resumo do Ovo" : "Resumo de " + picked.entry.nome) : "Resumo"}>
          {picked ? <Summary entry={picked.entry} where={picked.where} /> : null}
          {picked && spot && pc.versao ? (
            <p className="px-4 pb-6">
              <Button size="s" icon="hand" onClick={() => startMove(spot)}>
                {"Mover " + (picked.entry.ovo ? "o Ovo" : picked.entry.nome)}
              </Button>
            </p>
          ) : null}
        </Drawer>
      </>
    );
  }
  return (
    <Page>
      {header}
      {body}
    </Page>
  );
}
