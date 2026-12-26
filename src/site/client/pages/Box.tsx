import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as Pointer, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { TypeBadge } from "../components/Badge.js";
import { Button, ButtonLink } from "../components/Button.js";
import { Drawer } from "../components/Drawer.js";
import { EmptyState } from "../components/EmptyState.js";
import { SearchInput, Select, Toggle } from "../components/Fields.js";
import { Icon } from "../components/Icon.js";
import { Skeleton } from "../components/Skeleton.js";
import { toast } from "../components/Toasts.js";
import { ItemIcon, pokemonImg } from "../components/Sprites.js";
import { Heading, Page } from "../components/Window.js";
import { boot } from "../boot.js";
import { applyMove, entryAt, findEntry, firstFree, PARTY_SIZE, parsePlace, placeId, REGIONS, type Box, type Entry, type Move, type Pc, type Pcs, type Place, type Region } from "../box.js";
import { fmt } from "../format.js";
import { fetchJson } from "../hooks/useQuery.js";
import { useTitle } from "../hooks/usePage.js";
import { Link, setSearch, useLocation } from "../router.js";

interface Reply {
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
type Answer = { status: number; body: Reply | null };

/** Uma das duas caixas abertas na tela. */
interface Panel {
  save: Region;
  box: number;
}

/** O Pokémon na mão: arrastado, escolhido com um toque ou esperando com quem trocar. */
interface Held {
  ref: string;
  how: "drag" | "tap" | "swap";
}

const COLUMNS = 6;
const img = (name: string) => "/img/pc/" + name + ".png?v=" + boot.config.img;
/** A arte do PC do jogo daquele save: a do FRLG ou a do Emerald. */
type Art = (name: string) => string;
const artOf = (pc: Pc): Art => (name) => img(!pc.amigos ? name : name === "papel-16" ? "hoenn/amigos-" + pc.amigos : "hoenn/" + name);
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

const labelOf = (entry: Entry) => (entry.ovo ? "Ovo" : entry.nome + (entry.nome !== entry.nomeEspecie ? " (" + entry.nomeEspecie + ")" : "") + ", Nv. " + entry.nivel + (entry.shiny ? ", brilhante" : ""));

/** O que cada vaga precisa saber: quem está na mão, sobre qual vaga ele está e a busca. */
interface Table {
  held: Held | null;
  over: string;
  filters: Filters;
  onPlace: (place: Place) => void;
}

/** O nível e o PS de quem está na equipe, como no menu Pokémon do jogo. */
function Vitals({ entry }: { entry: Exclude<Entry, { ovo: true }> }) {
  const share = entry.ps.max ? entry.ps.atual / entry.ps.max : 0;
  return (
    <span className="pc-vitals" aria-hidden="true">
      <span className="pc-level">
        <small>Nv.</small>
        {entry.nivel}
      </span>
      <span className="meter">
        <i className={share <= 0.2 ? "bg-red" : share <= 0.5 ? "bg-amber" : "bg-green"} style={{ width: Math.round(share * 100) + "%" }} />
      </span>
    </span>
  );
}

/** Uma vaga (de caixa ou da equipe): o botão recebe o toque, e o arrasto acha a vaga pelo data-place. */
function Cell({ place, entry, table, className, style, label }: { place: Place; entry: Entry | null; table: Table; className: string; style?: CSSProperties; label: string }) {
  const id = placeId(place);
  const { held, over, filters } = table;
  const mine = Boolean(entry && held?.ref === entry.ref);
  const state = (held && !mine ? " target" : "") + (over === id && !mine ? " over" : "") + (mine ? (held!.how === "drag" ? " lifted" : " chosen") : "") + (entry && active(filters) && !matches(entry, filters) ? " dim" : "");
  return (
    <button
      type="button"
      className={"pc-slot " + className + state}
      style={style}
      data-place={id}
      data-mon={entry?.ref}
      data-tip={entry && !held ? labelOf(entry) : undefined}
      aria-label={entry ? labelOf(entry) : label}
      aria-pressed={entry ? mine : undefined}
      tabIndex={entry || held ? undefined : -1}
      onClick={() => table.onPlace(place)}
    >
      {entry ? <span className="pc-icon" style={{ backgroundImage: "url(" + iconOf(entry) + ")" }} /> : null}
      {entry && "party" in place && !entry.ovo ? <Vitals entry={entry} /> : null}
    </button>
  );
}

/** A caixa como no PC do jogo: o papel de parede, o nome entre as setas e a grade de 6x5 (posições de pokemon_storage_system_graphics.c). */
function BoxScreen({ art, box, panel, index, total, table, onBox, onList }: { art: Art; box: Box; panel: Panel; index: number; total: number; table: Table; onBox: (box: number) => void; onList: () => void }) {
  const chosen = table.held && table.held.how !== "drag" ? box.pokemon.findIndex((entry) => entry?.ref === table.held!.ref) : -1;
  const arrow = (step: 1 | -1) => (
    <button type="button" className={"pc-arrow" + (step > 0 ? " right" : "") + (table.over === "flip:" + index + ":" + step ? " over" : "")} data-flip={index + ":" + step} aria-label={step > 0 ? "Próxima caixa" : "Caixa anterior"} onClick={() => onBox((panel.box + total + step) % total)}>
      <span className="pc-art" style={{ backgroundImage: "url(" + art("setas") + ")" }} />
    </button>
  );
  return (
    <div className="pc-art pc-box" style={{ backgroundImage: "url(" + art("papel-" + box.papel) + ")" }} role="group" aria-label={box.nome + " de " + REGIONS[panel.save]}>
      {arrow(-1)}
      <button type="button" className="pc-title pixel-1 md:pixel-2" data-tip="Ver todas as caixas" onClick={onList}>
        {box.nome}
      </button>
      {arrow(1)}
      {box.pokemon.map((entry, slot) => (
        <Cell key={slot} place={{ save: panel.save, box: panel.box, slot }} entry={entry} table={table} className="pc-at" style={at(8 + (slot % COLUMNS) * 24, 16 + Math.floor(slot / COLUMNS) * 24)} label={"Vaga " + (slot + 1) + " livre"} />
      ))}
      {chosen >= 0 ? <span className="pc-at pc-art pc-hand" style={{ ...at(4 + (chosen % COLUMNS) * 24, Math.floor(chosen / COLUMNS) * 24), backgroundImage: "url(" + art("mao") + ")" }} /> : null}
    </div>
  );
}

/** A equipe do save, do lado da caixa. */
function Team({ save, pc, table }: { save: Region; pc: Pc; table: Table }) {
  return (
    <div className={"pc-team" + (pc.equipePresa ? " locked" : "")} role="group" aria-label={"Equipe de " + REGIONS[save]} data-tip={pc.equipePresa}>
      {Array.from({ length: PARTY_SIZE }, (_, party) => (
        <Cell key={party} place={{ save, party }} entry={pc.equipe[party] ?? null} table={table} className="pc-seat" label={"Vaga " + (party + 1) + " da equipe, livre"} />
      ))}
      {pc.equipePresa ? <Icon name="lock" className="pc-lock" /> : null}
    </div>
  );
}

/** As 14 caixas em miniatura: o papel de parede, um ponto em cada vaga ocupada (dourado se passa na busca) e quantas tem. */
function BoxList({ art, boxes, current, filters, onBox }: { art: Art; boxes: Box[]; current: number; filters: Filters; onBox: (box: number) => void }) {
  const filtering = active(filters);
  return (
    <ol className="grid grid-cols-2 gap-2 min-[400px]:grid-cols-3" aria-label="Caixas">
      {boxes.map((box, index) => {
        const count = box.pokemon.filter(Boolean).length;
        const hits = filtering ? box.pokemon.filter((entry) => entry && matches(entry, filters)).length : 0;
        return (
          <li key={index}>
            <button type="button" onClick={() => onBox(index)} aria-current={index === current || undefined} className={"box relative flex w-full flex-col items-center gap-1 px-1 py-1.5 text-center " + (index === current ? "bg-ink text-bg" : "bg-raised hover:bg-bg-2")}>
              <span className="pc-thumb" style={{ backgroundImage: "url(" + art("papel-" + box.papel) + ")" }} aria-hidden="true">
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
function Summary({ entry, where, children }: { entry: Entry; where: string; children?: ReactNode }) {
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
        {children}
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
      {children}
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

const MiniIcon = ({ entry }: { entry: Entry }) => <span className="px inline-block size-8 shrink-0" style={{ backgroundImage: "url(" + iconOf(entry) + ")", backgroundSize: "32px auto", backgroundRepeat: "no-repeat" }} aria-hidden="true" />;

/** Quem passou na busca, nas caixas e nas equipes: o clique abre a caixa certa com ele escolhido. */
function Results({ pcs, filters, onPick }: { pcs: Pcs; filters: Filters; onPick: (entry: Entry) => void }) {
  const both = Boolean(pcs.kanto && pcs.hoenn);
  const found = (["kanto", "hoenn"] as const).flatMap((save) => {
    const pc = pcs[save];
    const from = both ? " de " + REGIONS[save] : "";
    return [...(pc?.equipe ?? []).map((entry) => ({ entry, where: "Equipe" + from })), ...(pc?.caixas ?? []).flatMap((box) => box.pokemon.flatMap((entry) => (entry ? [{ entry, where: box.nome + from }] : [])))].filter(({ entry }) => matches(entry, filters));
  });
  if (!found.length) return <p className="mt-3 text-read text-ink-2">Nenhum Pokémon seu passa nessa busca.</p>;
  return (
    <div className="mt-3">
      <p className="mb-2 text-label text-ink-3">{found.length === 1 ? "1 Pokémon encontrado" : found.length + " Pokémon encontrados"}</p>
      <ul className="flex flex-wrap gap-1.5">
        {found.slice(0, 60).map(({ entry, where }) => (
          <li key={entry.ref}>
            <button type="button" className="chip" onClick={() => onPick(entry)}>
              <MiniIcon entry={entry} />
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

function Loading() {
  return (
    <div className="pc pc-panels" aria-busy="true">
      <Skeleton variant="card" className="pc-box" />
      <Skeleton variant="card" className="pc-box" />
      <p className="sr-only">Abrindo o PC…</p>
    </div>
  );
}

const parsePanel = (text: string | null, pcs: Pcs, fallback: Panel): Panel => {
  const [save, box] = (text ?? "").split("-");
  const number = Number(box);
  return (save === "kanto" || save === "hoenn") && pcs[save] && number >= 1 && number <= 14 ? { save, box: Math.trunc(number) - 1 } : fallback;
};

/** Os dois saves da resposta (com um só, o de quem pediu: o de Hoenn é o que tem o papel de parede da Walda). */
const pcsOf = (reply: Reply | null | undefined): Pcs => (!reply?.pc ? {} : reply.hoenn ? { kanto: reply.pc, hoenn: reply.hoenn } : { [reply.pc.amigos ? "hoenn" : "kanto"]: reply.pc });

/** Repete a pergunta enquanto o bot não responde. */
async function settled(first: Promise<Answer>): Promise<Answer> {
  let result = await first;
  while (result.body?.carregando) {
    await new Promise((resolve) => setTimeout(resolve, 600));
    result = await fetchJson("/api/eu/pc");
  }
  return result;
}

/** Quanto o Pokémon arrastado fica em cima da seta até a caixa virar. */
const FLIP_MS = 550;

/** A Pokémon Box: duas caixas abertas, e qualquer Pokémon vai de uma para a outra, na mesma região ou entre Kanto e Hoenn. */
export default function BoxPage() {
  useTitle("Pokémon Box");
  const { search } = useLocation();
  const [reply, setReply] = useState<Answer>();
  const [pcs, setPcs] = useState<Pcs>({});
  const [busy, setBusy] = useState(false);
  const [held, setHeld] = useState<Held | null>(null);
  const [over, setOver] = useState("");
  const [summary, setSummary] = useState("");
  const [list, setList] = useState<0 | 1 | null>(null);
  const [notice, setNotice] = useState("");
  const [searching, setSearching] = useState(false);
  const [filters, setFilters] = useState<Filters>({ q: "", tipo: "", nivel: "", shiny: false });
  /** O PC da tela já com as mudanças que ainda estão indo para o bot, uma de cada vez. */
  const now = useRef<Pcs>({});
  const queue = useRef<Move[]>([]);
  const sending = useRef(false);

  const show = useCallback((next: Pcs) => {
    now.current = next;
    setPcs(next);
  }, []);
  const load = useCallback(async (novo = false) => {
    setBusy(true);
    const result = await settled(fetchJson("/api/eu/pc" + (novo ? "?novo=1" : "")));
    setReply(result);
    show(pcsOf(result.body));
    setBusy(false);
  }, [show]);
  useEffect(() => {
    void load();
  }, [load]);

  const both = Boolean(pcs.kanto && pcs.hoenn);
  const only: Region = pcs.kanto ? "kanto" : "hoenn";
  const panels = useMemo<[Panel, Panel]>(() => [parsePanel(search.get("a"), pcs, { save: only, box: 0 }), parsePanel(search.get("b"), pcs, both ? { save: "hoenn", box: 0 } : { save: only, box: 1 })], [search, pcs, both, only]);
  const panelsNow = useRef(panels);
  panelsNow.current = panels;
  const setPanel = useCallback((index: 0 | 1, next: Partial<Panel>) => {
    const all = [...panelsNow.current] as [Panel, Panel];
    all[index] = { ...all[index], ...next };
    panelsNow.current = all;
    setSearch(new URLSearchParams({ a: all[0].save + "-" + (all[0].box + 1), b: all[1].save + "-" + (all[1].box + 1) }));
  }, []);

  /** Manda as mudanças ao bot na ordem; se ele recusa uma, a tela volta para o PC de verdade. */
  const pump = useCallback(async () => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    while (queue.current.length) {
      const move = queue.current[0]!;
      const result = await settled(fetchJson("/api/eu/pc/mover", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(move) }));
      queue.current.shift();
      const { aviso, recusa, erro } = result.body ?? {};
      if (aviso) {
        setNotice(aviso.replaceAll("**", ""));
        if (!queue.current.length) show(pcsOf(result.body));
        continue;
      }
      queue.current = [];
      setNotice("");
      toast((recusa ?? erro ?? "O bot não respondeu. Atualize a página para ver onde ele está.").replaceAll("**", ""), { icon: "ban", ms: 6000 });
      const real = result.body?.pc ? result : await settled(fetchJson("/api/eu/pc?novo=1"));
      if (real.body?.pc) show(pcsOf(real.body));
      else setReply(real);
    }
    sending.current = false;
    setBusy(false);
  }, [show]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (queue.current.length) event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  const drop = useCallback(
    (ref: string, to: Place) => {
      const result = applyMove(now.current, ref, to);
      if ("recusa" in result) return void toast(result.recusa, { icon: "ban", ms: 5000 });
      show(result.pcs);
      queue.current.push(result.move);
      void pump();
    },
    [pump, show],
  );

  // o toque: escolhe um Pokémon; depois, uma vaga livre recebe ele, o mesmo de novo abre o resumo e outro passa a ser o escolhido
  const onPlace = (place: Place) => {
    const entry = entryAt(pcs, place);
    if (held && (!entry || (held.how === "swap" && entry.ref !== held.ref))) {
      setHeld(null);
      drop(held.ref, place);
    } else if (entry && held?.ref === entry.ref) setSummary(entry.ref);
    else if (entry) setHeld({ ref: entry.ref, how: "tap" });
  };

  // o arrasto, igual no mouse e no dedo: a vaga embaixo do ponteiro recebe o Pokémon, e parar em cima da seta vira a caixa
  const desk = useRef<HTMLDivElement>(null);
  const ghost = useRef<HTMLDivElement>(null);
  const grab = useRef<{ ref: string; x: number; y: number; id: number; on: boolean } | null>(null);
  const flip = useRef<{ key: string; timer: ReturnType<typeof setInterval> } | null>(null);
  const dragged = useRef(false);
  const scrollWay = useRef(0);
  const stopFlip = () => {
    if (flip.current) clearInterval(flip.current.timer);
    flip.current = null;
  };
  const endDrag = useCallback(() => {
    if (grab.current?.on) setHeld(null);
    grab.current = null;
    scrollWay.current = 0;
    stopFlip();
    setOver("");
  }, []);
  useEffect(() => stopFlip, []);
  /** Onde a página acaba na janela: a barra de baixo do celular fica por cima dela. */
  const floor = () => document.querySelector(".site-tabs")?.getBoundingClientRect().top || window.innerHeight;
  /** A vaga ou a seta embaixo do ponteiro, mesmo com um aviso por cima; atrás do menu do site não vale. */
  const under = (event: Pointer) => {
    const hit = document.elementsFromPoint(event.clientX, event.clientY).find((node) => node.closest("[data-place],[data-flip],.site-tabs,.site-head"));
    return hit?.closest<HTMLElement>("[data-place],[data-flip]") ?? null;
  };
  const onPointerDown = (event: Pointer) => {
    const ref = (event.target as Element).closest<HTMLElement>("[data-mon]")?.dataset.mon;
    if (ref && event.button === 0 && event.isPrimary) grab.current = { ref, x: event.clientX, y: event.clientY, id: event.pointerId, on: false };
  };
  const onPointerMove = (event: Pointer) => {
    const drag = grab.current;
    if (!drag || drag.id !== event.pointerId) return;
    if (!drag.on) {
      if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 6) return;
      drag.on = true;
      desk.current?.setPointerCapture(event.pointerId);
      setHeld({ ref: drag.ref, how: "drag" });
      const step = () => {
        if (!grab.current) return;
        // perto da borda, a página acompanha até a outra caixa aparecer inteira
        const { top, bottom } = desk.current!.getBoundingClientRect();
        if (scrollWay.current > 0 ? bottom > floor() - 8 : scrollWay.current < 0 && top < 76) window.scrollBy(0, scrollWay.current * 5);
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }
    if (ghost.current) ghost.current.style.transform = "translate(" + event.clientX + "px," + event.clientY + "px)";
    const target = under(event);
    const key = target?.dataset.flip;
    setOver(target?.dataset.place ?? (key ? "flip:" + key : ""));
    if (flip.current?.key !== key) {
      stopFlip();
      if (key) {
        const [index, step] = key.split(":").map(Number) as [0 | 1, number];
        flip.current = { key, timer: setInterval(() => setPanel(index, { box: (panelsNow.current[index].box + 14 + step) % 14 }), FLIP_MS) };
      }
    }
    scrollWay.current = event.clientY > floor() - 24 ? 1 : event.clientY < 110 ? -1 : 0;
  };
  const onPointerUp = (event: Pointer) => {
    const drag = grab.current;
    if (!drag || drag.id !== event.pointerId) return;
    const to = drag.on ? parsePlace(under(event)?.dataset.place) : undefined;
    if (drag.on) {
      dragged.current = true;
      setTimeout(() => (dragged.current = false), 0);
    }
    endDrag();
    if (to && entryAt(now.current, to)?.ref !== drag.ref) drop(drag.ref, to);
  };
  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      endDrag();
      setHeld(null);
    };
    document.addEventListener("keydown", keys);
    return () => document.removeEventListener("keydown", keys);
  }, [endDrag]);

  const inHand = held ? findEntry(pcs, held.ref) : undefined;
  const opened = summary ? findEntry(pcs, summary) : undefined;
  const closeSummary = useCallback(() => setSummary(""), []);
  const closeList = useCallback(() => setList(null), []);
  const typeOptions = useMemo(() => [{ id: "", nome: "Todos os tipos" }, ...Object.entries(boot.config.tipos).map(([id, info]) => ({ id, nome: info.nome }))], []);
  const filtering = active(filters);
  const table: Table = { held, over, filters, onPlace };

  /** A busca achou: abre a caixa dele no painel daquele save. */
  const reveal = (entry: Entry) => {
    const found = findEntry(pcs, entry.ref);
    if (!found) return;
    const index = panels[0].save !== found.save && panels[1].save === found.save ? 1 : 0;
    setPanel(index, { save: found.save, ...(found.place && "box" in found.place ? { box: found.place.box } : {}) });
    setHeld({ ref: entry.ref, how: "tap" });
    desk.current?.scrollIntoView({ block: "nearest" });
  };
  const sendAcross = (ref: string, from: Region) => {
    const to: Region = from === "kanto" ? "hoenn" : "kanto";
    const free = firstFree(pcs[to]!, to, panels.find((panel) => panel.save === to)?.box);
    setHeld(null);
    if (free) drop(ref, free);
    else toast("O PC de " + REGIONS[to] + " está cheio.", { icon: "ban" });
  };

  let body: ReactNode;
  if (!reply) body = <Loading />;
  else if (reply.status === 401)
    body = (
      <EmptyState title="Entre para abrir a Pokémon Box" action={<ButtonLink href="/entrar?volta=/pokemon-box" variant="discord" icon="log-in">Entrar com o Discord</ButtonLink>}>
        A Pokémon Box guarda e move os Pokémon de quem entrou com o Discord.
      </EmptyState>
    );
  else if (reply.body?.jogo === false)
    body = (
      <EmptyState title="Você ainda não tem um PC" action={<ButtonLink href="/tutorial" variant="red" icon="sparkles">Como jogar</ButtonLink>}>
        O PC abre quando você começa o jogo: use .cadastro num canal com o SlideDex.
      </EmptyState>
    );
  else if (!pcs.kanto && !pcs.hoenn)
    body = (
      <EmptyState title="O PC não abriu" art={<img className="px size-16" src={img("ovo")} alt="" width={64} height={64} style={{ objectFit: "cover", objectPosition: "top" }} />} action={<Button icon="refresh-cw" onClick={() => void load(true)} disabled={busy}>Tentar de novo</Button>}>
        {reply.body?.erro ?? "Não deu para falar com o site. Confira a conexão e tente de novo."}
      </EmptyState>
    );
  else {
    const loose = (["kanto", "hoenn"] as const).flatMap((save) => pcs[save]?.semVaga ?? []);
    const picked = held && held.how !== "drag" ? inHand : undefined;
    body = (
      <>
        <div
          ref={desk}
          className={"pc pc-panels" + (held ? " holding" : "")}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={endDrag}
          onClickCapture={(event) => {
            if (dragged.current) event.stopPropagation();
            else if (!(event.target as Element).closest("button")) setHeld(null);
          }}
          onContextMenu={(event) => {
            const ref = (event.target as Element).closest<HTMLElement>("[data-mon]")?.dataset.mon;
            if (!ref) return;
            event.preventDefault();
            if (!grab.current) setSummary(ref);
          }}
        >
          {panels.map((panel, index) => {
            const side = index as 0 | 1;
            const pc = pcs[panel.save]!;
            const box = pc.caixas[panel.box]!;
            return (
              <section key={index} className="pc-panel" aria-label={index ? "Segunda caixa" : "Primeira caixa"}>
                <div className="pc-head">
                  {both ? (
                    <div className="pc-saves" role="group" aria-label="Save">
                      {(["kanto", "hoenn"] as const).map((save) => (
                        <button key={save} type="button" aria-pressed={panel.save === save} onClick={() => setPanel(side, { save, box: panel.save === save ? panel.box : 0 })}>
                          {REGIONS[save]}
                        </button>
                      ))}
                    </div>
                  ) : null}
                  <Button size="s" icon="layout-grid" className="pc-list" aria-label="Ver todas as caixas" onClick={() => setList(side)}>
                    <span>{box.pokemon.filter(Boolean).length + "/30"}</span>
                  </Button>
                </div>
                <BoxScreen art={artOf(pc)} box={box} panel={panel} index={index} total={pc.caixas.length} table={table} onBox={(next) => setPanel(side, { box: next })} onList={() => setList(side)} />
                <Team save={panel.save} pc={pc} table={table} />
              </section>
            );
          })}
          {held?.how === "drag" && inHand
            ? createPortal(
                <div ref={ghost} className="pc-ghost" style={{ transform: "translate(" + (grab.current?.x ?? -99) + "px," + (grab.current?.y ?? -99) + "px)" }} aria-hidden="true">
                  <span className="pc-icon" style={{ backgroundImage: "url(" + iconOf(inHand.entry) + ")" }} />
                </div>,
                document.body,
              )
            : null}
        </div>
        <div className={"pc-bar win-pop" + (picked ? " on" : "")} role="status" aria-live="polite">
          {picked ? (
            <>
              <MiniIcon entry={picked.entry} />
              <p className="min-w-0 flex-1">
                <b className="block truncate">{picked.entry.ovo ? "Ovo" : picked.entry.nome}</b>
                <span className="block truncate text-label text-ink-3">
                  {held!.how === "swap" ? "Toque em outro" : picked.entry.ovo ? "Toque no lugar" : "Nv. " + picked.entry.nivel}
                </span>
              </p>
              <Button size="s" icon="notebook" className="shrink-0" aria-label="Resumo" onClick={() => setSummary(picked.entry.ref)}>
                <span className="max-sm:hidden">Resumo</span>
              </Button>
              <Button size="s" icon="repeat" className="shrink-0" variant={held!.how === "swap" ? "ink" : "ghost"} aria-label="Trocar de lugar com outro" aria-pressed={held!.how === "swap"} onClick={() => setHeld({ ref: held!.ref, how: held!.how === "swap" ? "tap" : "swap" })}>
                <span className="max-sm:hidden">Trocar</span>
              </Button>
              {both ? (
                <Button size="s" variant="red" className="shrink-0" onClick={() => sendAcross(picked.entry.ref, picked.save)}>
                  <span>
                    <span className="max-sm:hidden">Para </span>
                    {REGIONS[picked.save === "kanto" ? "hoenn" : "kanto"]}
                  </span>
                </Button>
              ) : null}
              <button type="button" className="icon-btn -mr-2 shrink-0 max-sm:hidden" aria-label="Soltar" onClick={() => setHeld(null)}>
                <Icon name="x" />
              </button>
            </>
          ) : (
            <>
              <p className="line-clamp-2 min-w-0 flex-1 text-label text-ink-2 sm:text-read">
                {notice || (
                  <>
                    <span className="max-lg:hidden">Arraste um Pokémon para onde quiser, ou clique nele e depois no lugar.</span>
                    <span className="lg:hidden">Arraste um Pokémon, ou toque nele e no lugar.</span>
                  </>
                )}
              </p>
              <button type="button" className="icon-btn shrink-0 lg:hidden" aria-label="Buscar" aria-expanded={searching || filtering} onClick={() => (setSearching(!(searching || filtering)), setFilters({ q: "", tipo: "", nivel: "", shiny: false }))}>
                <Icon name={searching || filtering ? "x" : "search"} />
              </button>
              <button type="button" className="icon-btn -mx-2 shrink-0 lg:hidden" aria-label="Atualizar" onClick={() => void load(true)} disabled={busy}>
                <Icon name="refresh-cw" className={busy ? "animate-spin" : ""} />
              </button>
            </>
          )}
        </div>
        {filtering ? <Results pcs={pcs} filters={filters} onPick={reveal} /> : null}
        {loose.length ? (
          <div className="mt-5">
            <Heading level={3}>Sem vaga</Heading>
            <p className="mb-2 text-read text-ink-2">Esses Pokémon chegaram com o PC cheio. Escolha um e toque numa vaga livre.</p>
            <ul className="flex flex-wrap gap-1.5">
              {loose.map((entry) => (
                <li key={entry.ref}>
                  <button type="button" className="chip" aria-pressed={held?.ref === entry.ref} onClick={() => setHeld({ ref: entry.ref, how: "tap" })}>
                    <MiniIcon entry={entry} />
                    {entry.ovo ? "Ovo" : entry.nome + " · Nv. " + entry.nivel}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        <Drawer open={Boolean(opened)} onClose={closeSummary} label={opened ? (opened.entry.ovo ? "Resumo do Ovo" : "Resumo de " + opened.entry.nome) : "Resumo"}>
          {opened ? (
            <Summary entry={opened.entry} where={(!opened.place ? "Sem vaga" : "party" in opened.place ? "Na equipe" : "Na " + pcs[opened.save]!.caixas[opened.place.box]!.nome) + (both ? " de " + REGIONS[opened.save] : "")}>
              {opened.entry.preso ? (
                <p className="box mt-4 flex items-start gap-2 bg-bg-2 px-3 py-2.5 text-read text-ink-2">
                  <Icon name="ban" />
                  {opened.entry.preso}
                </p>
              ) : null}
            </Summary>
          ) : null}
        </Drawer>
        <Drawer open={list !== null} onClose={closeList} label="Caixas">
          {list !== null ? (
            <div className="p-4">
              <Heading>{"Caixas de " + REGIONS[panels[list].save]}</Heading>
              <BoxList
                art={artOf(pcs[panels[list].save]!)}
                boxes={pcs[panels[list].save]!.caixas}
                current={panels[list].box}
                filters={filters}
                onBox={(box) => {
                  setPanel(list, { box });
                  setList(null);
                }}
              />
            </div>
          ) : null}
        </Drawer>
      </>
    );
  }
  const ready = Boolean(pcs.kanto || pcs.hoenn);
  return (
    <Page className="pc-page">
      <header className={"flex flex-wrap items-center gap-2 lg:flex-nowrap lg:py-3 " + (ready ? "" : "py-3")}>
        <h1 className={"mr-auto pixel-2 " + (ready ? "max-lg:sr-only" : "")}>Pokémon Box</h1>
        {ready ? (
          <>
            <div className={"flex flex-wrap items-center gap-2 max-lg:w-full max-lg:pt-2 " + (searching || filtering ? "" : "max-lg:hidden")}>
              <SearchInput value={filters.q} onChange={(q) => setFilters({ ...filters, q })} placeholder="Buscar" className="w-full lg:w-36 xl:w-52" />
              <Select value={filters.tipo} onChange={(tipo) => setFilters({ ...filters, tipo })} label="Tipo" options={typeOptions} className="max-lg:flex-1" />
              <Select value={filters.nivel} onChange={(nivel) => setFilters({ ...filters, nivel })} label="Nível" options={LEVELS} className="max-lg:flex-1" />
              <Toggle checked={filters.shiny} onChange={(shiny) => setFilters({ ...filters, shiny })}>
                Só brilhantes
              </Toggle>
            </div>
            <button type="button" className="icon-btn max-lg:hidden" aria-label="Atualizar" data-tip="Atualizar" onClick={() => void load(true)} disabled={busy}>
              <Icon name="refresh-cw" className={busy ? "animate-spin" : ""} />
            </button>
          </>
        ) : null}
      </header>
      {body}
    </Page>
  );
}
