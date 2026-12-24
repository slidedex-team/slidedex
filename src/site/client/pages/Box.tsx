import { useCallback, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { TypeBadge } from "../components/Badge.js";
import { Button, ButtonLink } from "../components/Button.js";
import { Drawer } from "../components/Drawer.js";
import { EmptyState } from "../components/EmptyState.js";
import { SearchInput, Select, Toggle } from "../components/Fields.js";
import { Icon } from "../components/Icon.js";
import { Skeleton } from "../components/Skeleton.js";
import { toast } from "../components/Toasts.js";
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
  /** Por que não pode ir para o outro save. */
  preso?: string;
  ref: string;
  nome: string;
  frase: string;
  memo: string;
}
interface Mon {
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
type Entry = Mon | Egg;
interface Box {
  nome: string;
  papel: number;
  pokemon: (Entry | null)[];
}
interface Pc {
  /** Hoenn: o papel de parede da Walda (o de número 16). */
  amigos?: string;
  versao?: string;
  caixas: Box[];
  equipe: Entry[];
  /** Quem não tem vaga (PC de antes do limite de 420): aparece à parte. */
  semVaga?: Entry[];
}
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

/** Onde está o Pokémon escolhido: numa vaga de uma caixa ou na equipe. */
type Spot = { area: "caixa"; box: number; slot: number } | { area: "equipe"; slot: number };

type Region = "kanto" | "hoenn";
const REGIONS: Record<Region, string> = { kanto: "Kanto", hoenn: "Hoenn" };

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

/** O ícone do jogo numa vaga (botão de 24x24 pixels do GBA, como o passo da grade do PC). */
function Slot({ entry, x, y, current, dim, onPick }: { entry: Entry; x: number; y: number; current: boolean; dim: boolean; onPick: () => void }) {
  const label = labelOf(entry);
  return (
    <button type="button" className={"pc-at pc-slot" + (dim ? " dim" : "")} style={at(x, y)} aria-label={label} aria-current={current || undefined} data-tip={label} onClick={onPick}>
      <span className="pc-icon" style={{ backgroundImage: "url(" + iconOf(entry) + ")" }} />
    </button>
  );
}

/** A mão do PC no Pokémon do resumo. */
const hand = (art: Art, x: number, y: number) => <span className="pc-at pc-art pc-hand" style={{ ...at(x, y), backgroundImage: "url(" + art("mao") + ")" }} />;

const labelOf = (entry: Entry) => (entry.ovo ? "Ovo" : entry.nome + (entry.nome !== entry.nomeEspecie ? " (" + entry.nomeEspecie + ")" : "") + ", Nv. " + entry.nivel + (entry.shiny ? ", brilhante" : ""));

/** A caixa como no PC do FRLG: o papel de parede, o nome entre as setas e a grade de 6x5 (posições de pokemon_storage_system_graphics.c). */
function BoxScreen({ art, box, index, total, spot, filters, onPick, onBox }: { art: Art; box: Box; index: number; total: number; spot: Spot | null; filters: Filters; onPick: (slot: number) => void; onBox: (box: number) => void }) {
  const filtering = active(filters);
  const chosen = spot?.area === "caixa" && spot.box === index ? spot.slot : -1;
  return (
    <div className="pc-art pc-box shrink-0" style={{ backgroundImage: "url(" + art("papel-" + box.papel) + ")" }} role="group" aria-label={box.nome}>
      <button type="button" className="pc-at pc-art pc-arrow" style={{ ...at(8, 4), backgroundImage: "url(" + art("setas") + ")" }} aria-label="Caixa anterior" onClick={() => onBox((index + total - 1) % total)} />
      <p className="pc-title pixel-2 lg:pixel-3" aria-live="polite">
        {box.nome}
      </p>
      <button type="button" className="pc-at pc-art pc-arrow right" style={{ ...at(144, 4), backgroundImage: "url(" + art("setas") + ")" }} aria-label="Próxima caixa" onClick={() => onBox((index + 1) % total)} />
      {box.pokemon.map((entry, slot) =>
        entry ? (
          <Slot key={slot} entry={entry} x={8 + (slot % COLUMNS) * 24} y={16 + Math.floor(slot / COLUMNS) * 24} current={slot === chosen} dim={filtering && !matches(entry, filters)} onPick={() => onPick(slot)} />
        ) : null,
      )}
      {chosen >= 0 ? hand(art, 4 + (chosen % COLUMNS) * 24, Math.floor(chosen / COLUMNS) * 24) : null}
    </div>
  );
}

/** O painel da equipe do PC (gPokeStoragePartyMenu_Tilemap): o 1º na vaga grande e os outros 5 à direita. */
function PartyPanel({ art, party, spot, filters, onPick }: { art: Art; party: Entry[]; spot: Spot | null; filters: Filters; onPick: (slot: number) => void }) {
  const filtering = active(filters);
  const chosen = spot?.area === "equipe" ? spot.slot : -1;
  const panel = { backgroundImage: "url(" + art("equipe") + ")" };
  return (
    <div className="pc-art pc-party shrink-0" style={panel} role="group" aria-label="Equipe">
      <span className="pc-party-cancel" style={panel} aria-hidden="true" />
      {[1, 2, 3, 4, 5].map((slot) => (
        <span key={slot} className="pc-at pc-art" style={{ ...at(56, 8 + (slot - 1) * 24), width: "calc(var(--u) * 32)", height: "calc(var(--u) * 24)", backgroundImage: "url(" + art(party[slot] ? "vaga-ocupada" : "vaga-livre") + ")" }} aria-hidden="true" />
      ))}
      {party.map((entry, slot) => (
        <Slot key={slot} entry={entry} x={slot === 0 ? 12 : 60} y={slot === 0 ? 52 : 4 + (slot - 1) * 24} current={slot === chosen} dim={filtering && !matches(entry, filters)} onPick={() => onPick(slot)} />
      ))}
      {chosen >= 0 ? hand(art, chosen === 0 ? 8 : 56, chosen === 0 ? 36 : (chosen - 1) * 24 - 12) : null}
    </div>
  );
}

/** As 14 caixas em miniatura: o papel de parede, um ponto em cada vaga ocupada (dourado se passa na busca) e quantas tem. */
function BoxList({ art, boxes, current, filters, onBox }: { art: Art; boxes: Box[]; current: number; filters: Filters; onBox: (box: number) => void }) {
  const filtering = active(filters);
  return (
    <ol className="-mx-4 flex scrollbar-none gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0 lg:grid lg:grid-cols-[repeat(3,120px)] lg:overflow-visible" aria-label="Caixas">
      {boxes.map((box, index) => {
        const count = box.pokemon.filter(Boolean).length;
        const hits = filtering ? box.pokemon.filter((entry) => entry && matches(entry, filters)).length : 0;
        return (
          <li key={index} className="shrink-0">
            <button type="button" onClick={() => onBox(index)} aria-current={index === current || undefined} className={"box relative flex w-[120px] flex-col items-center gap-1 px-1 py-1.5 text-center " + (index === current ? "bg-ink text-bg" : "bg-raised hover:bg-bg-2")}>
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

/** Levar para o outro save: o botão e a confirmação ou, para quem não pode ir, o motivo (transferBlock no bot). */
function Transfer({ entry, to, busy, onSend }: { entry: Entry; to: Region; busy: boolean; onSend: () => void }) {
  const [sure, setSure] = useState(false);
  const place = REGIONS[to];
  if (entry.preso)
    return (
      <div className="box mt-4 flex items-start gap-2 bg-bg-2 px-3 py-2.5 text-read text-ink-2">
        <Icon name="ban" />
        <p>{"Não pode ir para " + place + ". " + entry.preso}</p>
      </div>
    );
  if (!sure)
    return (
      <p className="mt-4">
        <Button variant="red" icon="arrow-left-right" onClick={() => setSure(true)}>
          {"Levar para " + place}
        </Button>
      </p>
    );
  return (
    <div className="box mt-4 bg-raised px-3 py-3" role="group" aria-label={"Levar para " + place}>
      <p className="text-read">{(entry.ovo ? "O Ovo" : entry.nome) + " sai deste save e vai para o PC de " + place + "."}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="red" size="s" onClick={onSend} disabled={busy} autoFocus>
          {busy ? "Levando…" : "Levar"}
        </Button>
        <Button size="s" onClick={() => setSure(false)} disabled={busy}>
          Cancelar
        </Button>
      </div>
    </div>
  );
}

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

const storedIn = (pc: Pc) => pc.caixas.reduce((sum, entry) => sum + entry.pokemon.filter(Boolean).length, 0);
const holds = (pc: Pc) => storedIn(pc) + " no PC e " + pc.equipe.length + " na equipe";

/** De qual save para qual: com os dois, cada cartão abre o PC dele; só com um, o outro avisa que ainda não dá. */
function Saves({ pcs, region, onRegion }: { pcs: Partial<Record<Region, Pc>>; region: Region; onRegion: (region: Region) => void }) {
  const card = "box flex min-w-0 flex-1 flex-col gap-1 px-4 py-3 ";
  const { kanto, hoenn } = pcs;
  if (hoenn) {
    const save = (id: Region) => {
      const pc = pcs[id];
      const open = id === region;
      return (
        <button type="button" className={card + "text-left " + (open ? "bg-ink text-bg" : pc ? "bg-raised hover:bg-bg-2" : "bg-bg-2 text-ink-3")} aria-pressed={open} disabled={!pc} onClick={() => onRegion(id)}>
          <span className="pixel-2">{REGIONS[id]}</span>
          <span className={"text-read " + (open ? "" : "text-ink-2")}>{pc ? holds(pc) : "Você ainda não começou o jogo aqui"}</span>
        </button>
      );
    };
    return (
      <section aria-label="Saves" className="mb-6 flex flex-col items-stretch gap-3 sm:flex-row sm:items-center">
        {save("kanto")}
        <span className="self-center text-ink-3 max-sm:rotate-90">
          <Icon name="arrow-left-right" />
        </span>
        {save("hoenn")}
      </section>
    );
  }
  return (
    <section aria-label="Saves" className="mb-6 flex flex-col items-stretch gap-3 sm:flex-row sm:items-center">
      <div className={card + "bg-raised"}>
        <p className="pixel-2">Kanto</p>
        <p className="text-read text-ink-2">{"O seu save: " + holds(kanto!)}</p>
      </div>
      <span className="self-center text-ink-3 max-sm:rotate-90">
        <Icon name="arrow-left-right" />
      </span>
      <div className={card + "bg-bg-2 text-ink-3"}>
        <p className="pixel-2">Hoenn</p>
        <p className="text-read">A transferência abre junto com a região</p>
      </div>
    </section>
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

/** A Pokémon Box: levar um Pokémon de um save para o outro. Arrumar o PC é no jogo, no Discord. */
export default function BoxPage() {
  useTitle("Pokémon Box");
  const now = useNow();
  const { search } = useLocation();
  const [reply, setReply] = useState<{ status: number; body: Reply | null }>();
  const [busy, setBusy] = useState(false);
  const [spot, setSpot] = useState<Spot | null>(null);
  const [open, setOpen] = useState(false);
  const [filters, setFilters] = useState<Filters>({ q: "", tipo: "", nivel: "", shiny: false });
  const box = Math.min(13, Math.max(0, (Number(search.get("caixa")) || 1) - 1));

  const load = useCallback(async (novo = false) => {
    setBusy(true);
    const result = await fetchJson("/api/eu/pc" + (novo ? "?novo=1" : ""));
    setReply(result);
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

  const pcs = useMemo<Partial<Record<Region, Pc>>>(() => {
    const { pc, hoenn } = reply?.body ?? {};
    if (!pc) return {};
    return hoenn ? { kanto: pc, hoenn } : { [pc.amigos ? "hoenn" : "kanto"]: pc };
  }, [reply]);
  const both = Boolean(pcs.kanto && pcs.hoenn);
  const wanted = search.get("save");
  const region: Region = !both ? (pcs.hoenn ? "hoenn" : "kanto") : wanted === "kanto" || wanted === "hoenn" ? wanted : (boot.config.regiao ?? "kanto");
  const other: Region = region === "kanto" ? "hoenn" : "kanto";
  const pc = pcs[region];
  const goRegion = useCallback((next: Region) => {
    setOpen(false);
    setSpot(null);
    setSearch(new URLSearchParams({ save: next }));
  }, []);
  const send = async (entry: Entry) => {
    setBusy(true);
    let result: { status: number; body: Reply | null } = await fetchJson("/api/eu/pc/transferir", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ref: entry.ref, de: region, versao: pc?.versao }) });
    while (result.body?.carregando) {
      await new Promise((resolve) => setTimeout(resolve, 600));
      result = await fetchJson("/api/eu/pc");
    }
    setBusy(false);
    const { aviso, recusa, erro } = result.body ?? {};
    if (result.status === 200) {
      setReply(result);
      setOpen(false);
      setSpot(null);
    }
    if (aviso) toast(aviso, { img: entry.ovo ? img("ovo-frente") : pokemonImg(entry.especie, entry.shiny ? "front-shiny" : "front") + (entry.forma ? "&forma=" + entry.forma : ""), ms: 6000 });
    else toast(recusa ?? erro ?? "O bot não respondeu. Atualize a página para ver onde ele está.", { icon: "ban", ms: 6000 });
  };
  const pick = useCallback(
    (next: Spot) => {
      if (next.area === "caixa") goBox(next.box);
      setSpot(next);
      setOpen(true);
    },
    [goBox],
  );
  const picked = useMemo(() => {
    if (!pc || !spot) return undefined;
    const entry = spot.area === "equipe" ? pc.equipe[spot.slot] : pc.caixas[spot.box]?.pokemon[spot.slot];
    return entry ? { entry, where: spot.area === "equipe" ? "Na equipe" : "Na " + pc.caixas[spot.box]!.nome } : undefined;
  }, [pc, spot]);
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
      Leve um Pokémon de um save para o outro. Para guardar, retirar, mover, soltar e arrumar as caixas, use o PC do Centro Pokémon no jogo, pelo Discord.
    </PageHeader>
  );

  let body: ReactNode;
  if (!reply || reply.body?.carregando) body = <Loading />;
  else if (reply.status === 401)
    body = (
      <EmptyState title="Entre para abrir a Pokémon Box" action={<ButtonLink href="/entrar?volta=/pokemon-box" variant="discord" icon="log-in">Entrar com o Discord</ButtonLink>}>
        A Pokémon Box leva Pokémon entre os saves de quem entrou com o Discord.
      </EmptyState>
    );
  else if (reply.body?.jogo === false)
    body = (
      <EmptyState title="Você ainda não tem um PC" action={<ButtonLink href="/tutorial" variant="red" icon="sparkles">Como começar</ButtonLink>}>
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
    const stored = storedIn(pc);
    const art = artOf(pc);
    const filtering = active(filters);
    body = (
      <>
        <Saves pcs={pcs} region={region} onRegion={goRegion} />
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
            <BoxScreen art={art} box={current} index={box} total={pc.caixas.length} spot={open ? spot : null} filters={filters} onPick={(slot) => pick({ area: "caixa", box, slot })} onBox={goBox} />
            <p className="text-center text-read text-ink-3">
              {current.pokemon.filter(Boolean).length === 30 ? "Caixa cheia" : current.pokemon.filter(Boolean).length + " de 30 vagas ocupadas"}
              {" · "}
              {stored === 0 ? "nenhum Pokémon guardado no PC ainda" : stored === 1 ? "1 Pokémon no PC" : stored + " Pokémon no PC"}
            </p>
          </section>
          <section aria-label="Equipe" className="flex flex-col items-center gap-2 max-lg:order-last">
            <Heading level={3} className="mb-0 self-start lg:self-center">
              Equipe
            </Heading>
            <PartyPanel art={art} party={pc.equipe} spot={open ? spot : null} filters={filters} onPick={(slot) => pick({ area: "equipe", slot })} />
          </section>
          <section aria-label="Caixas" className="min-w-0">
            <Heading level={3}>Caixas</Heading>
            <BoxList art={art} boxes={pc.caixas} current={box} filters={filters} onBox={goBox} />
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
          {picked ? (
            <Summary entry={picked.entry} where={picked.where}>
              {both ? <Transfer key={picked.entry.ref} entry={picked.entry} to={other} busy={busy} onSend={() => void send(picked.entry)} /> : null}
            </Summary>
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
