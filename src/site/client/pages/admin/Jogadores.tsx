import { useEffect, useMemo, useState, type ReactNode } from "react";
import { BadgeIcon, Tag } from "../../components/Badge.js";
import { Button } from "../../components/Button.js";
import { EmptyState } from "../../components/EmptyState.js";
import { SearchInput, Select, Toggle } from "../../components/Fields.js";
import { Icon } from "../../components/Icon.js";
import { CardGrid, Loading, Skeleton } from "../../components/Skeleton.js";
import { ItemIcon, itemImg, PokemonSprite, pokemonImg, TrainerPhoto } from "../../components/Sprites.js";
import { Tabs } from "../../components/Tabs.js";
import { Heading, Window } from "../../components/Window.js";
import { ago, fmt } from "../../format.js";
import { useNow } from "../../hooks/usePage.js";
import { useQuery } from "../../hooks/useQuery.js";
import { Link, navigate } from "../../router.js";
import { dayTime, Do, Field, personPath, Picker, TextInput, TIMES, useDesk, type Option } from "./act.js";

export interface Person {
  id: string;
  nome: string;
  menina: boolean;
  foto?: string;
  online: boolean;
  atualizado: number;
  lugar: string;
}

interface Mon {
  numero: number;
  slug: string;
  nome: string;
  nivel: number;
  apelido?: string;
  shiny?: true;
  ovo?: true;
}
interface Sheet {
  id: string;
  nome: string;
  usuario?: string;
  avatar?: string;
  dono: boolean;
  acesso?: "allowed" | "waiting" | "refused" | "removed";
  inscricao?: number;
  banido?: { ate?: number; motivo?: string };
  presentes: number;
  joga: boolean;
  dinheiro?: number;
  regiao?: "kanto" | "hoenn";
  versao?: string;
  lugar?: string;
  visto?: number;
  insignias?: number;
  equipe?: Mon[];
  pokemon?: { total: number; pagina: number; paginas: number; lista: (Mon & { equipe: boolean; desde: number })[] };
  tirados?: (Mon & { em: number })[];
  mochila?: { slug: string; nome: string; quantidade: number }[];
  backups?: { nome: string; em: number }[];
}

/** Espera a pessoa parar de escrever antes de perguntar ao site. */
export function useSettled(value: string, ms = 250): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

export function JogadoresTab({ id }: { id: string }) {
  return id ? <PlayerSheet key={id} id={id} /> : <PlayerSearch />;
}

function PlayerSearch() {
  const [query, setQuery] = useState("");
  const settled = useSettled(query.trim());
  const now = useNow();
  const { data } = useQuery<{ total: number; jogadores: Person[] }>("/api/adm/jogadores?q=" + encodeURIComponent(settled));
  const known = /^\d{17,20}$/.test(settled) && data && !data.total;
  return (
    <>
      <SearchInput value={query} onChange={setQuery} placeholder="Nome ou ID do Discord" className="mb-4" autoFocus />
      {!data ? (
        <Loading>
          <CardGrid count={6} className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3" item="h-[88px]" />
        </Loading>
      ) : known ? (
        <EmptyState title="Essa conta ainda não joga" action={<Button variant="ink" icon="user-round" onClick={() => navigate(personPath(settled))}>Abrir a ficha mesmo assim</Button>}>
          Dá para ver o acesso dela, banir ou mandar um presente que espera no PC.
        </EmptyState>
      ) : !data.jogadores.length ? (
        <EmptyState title="Ninguém encontrado">Procure pelo nome no Discord ou cole o ID da conta.</EmptyState>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {data.jogadores.map((person) => (
              <Link key={person.id} to={personPath(person.id)} className="box lift grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 bg-raised p-2.5">
                <span className="relative grid size-16 place-items-center rounded-md bg-bg-2">
                  <TrainerPhoto player={person} size={64} className="size-14" />
                  {person.online ? <span className="pulse absolute top-1.5 right-1.5 shadow-[0_0_0_2px_var(--bg-2)]" /> : null}
                </span>
                <span className="flex min-w-0 flex-col gap-1">
                  <b className="truncate text-read">{person.nome}</b>
                  <span className={"truncate text-label " + (person.online ? "text-green" : "text-ink-3")}>{person.online ? "Jogando · " + person.lugar : "Visto " + ago(person.atualizado, now)}</span>
                </span>
              </Link>
            ))}
          </div>
          {data.total > data.jogadores.length ? <p className="mt-3 text-label text-ink-3">{"Mostrando " + data.jogadores.length + " de " + fmt(data.total) + ". Escreva mais do nome para achar alguém."}</p> : null}
        </>
      )}
    </>
  );
}

const ACCESS: Record<NonNullable<Sheet["acesso"]>, [string, "green" | "amber" | "red"]> = { allowed: ["Liberado", "green"], waiting: ["Na waitlist", "amber"], refused: ["Não convocado", "amber"], removed: ["Acesso tirado", "red"] };
const monName = (mon: Mon) => (mon.ovo ? "Ovo" : (mon.apelido ? mon.apelido + " (" + mon.nome + ")" : mon.nome));

function MonIcon({ mon, size = 48 }: { mon: Mon; size?: number }) {
  return mon.ovo || !mon.slug ? <span className="grid place-items-center text-ink-3" style={{ width: size, height: size }}><Icon name="egg" /></span> : <PokemonSprite slug={mon.slug} kind="icon" size={size} />;
}

function PlayerSheet({ id }: { id: string }) {
  const [page, setPage] = useState(0);
  const { data, problem, reload } = useDesk<Sheet>("jogador?id=" + encodeURIComponent(id) + (page ? "&pagina=" + page : ""));
  const [last, setLast] = useState<Sheet>();
  const now = useNow();
  useEffect(() => data && setLast(data), [data]);
  // a página nova dos Pokémon chega sem a ficha inteira sumir
  const sheet = data ?? last;
  const back = (
    <p className="mb-4">
      <Link to="/admin?aba=jogadores" className="link">
        <Icon name="arrow-left" />
        Todos os jogadores
      </Link>
    </p>
  );
  if (problem)
    return (
      <>
        {back}
        {problem}
      </>
    );
  if (!sheet)
    return (
      <>
        {back}
        <Loading label="Abrindo a ficha">
          <Skeleton variant="card" className="mb-4 h-36" />
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Skeleton variant="card" className="h-72" />
            <Skeleton variant="card" className="h-72" />
          </div>
        </Loading>
      </>
    );
  return (
    <>
      {back}
      <Window className="mb-4">
        <div className="flex flex-wrap items-center gap-4">
          {sheet.avatar ? <img src={sheet.avatar} alt="" width={64} height={64} className="smooth size-16 rounded-full bg-bg-2" /> : <span className="grid size-16 place-items-center rounded-full bg-bg-2 text-ink-3"><Icon name="user-round" /></span>}
          <div className="min-w-0 flex-1 basis-60">
            <h2 className="truncate">{sheet.nome}</h2>
            <p className="text-label break-all text-ink-3">{(sheet.usuario ? "@" + sheet.usuario + " · " : "") + sheet.id}</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {sheet.dono ? <Tag color="amber" icon="crown">Dono do bot</Tag> : null}
              {sheet.banido ? <Tag color="red" icon="ban">{"Banido " + (sheet.banido.ate ? "até " + dayTime(sheet.banido.ate) : "sem prazo")}</Tag> : null}
              {sheet.acesso ? <Tag color={ACCESS[sheet.acesso][1]}>{ACCESS[sheet.acesso][0] + (sheet.inscricao ? ", nº " + sheet.inscricao : "")}</Tag> : null}
              {sheet.versao ? <Tag icon="gamepad-2">{sheet.versao}</Tag> : null}
              {sheet.presentes ? <Tag icon="gift">{sheet.presentes + (sheet.presentes === 1 ? " presente esperando no PC" : " presentes esperando no PC")}</Tag> : null}
            </div>
            {sheet.banido?.motivo ? <p className="mt-2 text-label text-ink-2">{"Motivo do ban: " + sheet.banido.motivo}</p> : null}
          </div>
          {sheet.joga ? (
            <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-read">
              <dt className="text-ink-2">Dinheiro</dt>
              <dd className="tnum text-right">{"₽" + fmt(sheet.dinheiro ?? 0)}</dd>
              <dt className="text-ink-2">Pokémon</dt>
              <dd className="tnum text-right">{fmt(sheet.pokemon?.total ?? 0)}</dd>
              <dt className="text-ink-2">Está em</dt>
              <dd className="text-right">{sheet.lugar ?? "Não começou a história"}</dd>
              {sheet.visto ? (
                <>
                  <dt className="text-ink-2">Jogou</dt>
                  <dd className="text-right">{ago(sheet.visto, now)}</dd>
                </>
              ) : null}
            </dl>
          ) : null}
        </div>
        {sheet.insignias ? (
          <div className="mt-3 flex gap-1" aria-label={sheet.insignias + " de 8 insígnias"}>
            {Array.from({ length: 8 }, (_, index) => (
              <BadgeIcon key={index} index={index + 1} owned={index < sheet.insignias!} hoenn={sheet.regiao === "hoenn"} />
            ))}
          </div>
        ) : null}
        <div className="mt-4 flex flex-wrap gap-2 border-t-2 border-line pt-4">
          {sheet.joga ? (
            <>
              <Do order={{ fazer: "curar", id }} onDone={reload} icon="heart-pulse">Curar a equipe</Do>
              <Do order={{ fazer: "soltar", id }} onDone={reload} icon="key-round">Destravar</Do>
            </>
          ) : null}
          {sheet.acesso === "waiting" || sheet.acesso === "refused" || sheet.acesso === "removed" ? <Do order={{ fazer: "acesso", modo: "permitir", id }} onDone={reload} icon="door-open">Liberar o acesso</Do> : null}
          {sheet.banido ? <Do order={{ fazer: "desbanir", id }} onDone={reload} icon="rotate-ccw">Tirar o ban</Do> : null}
          <Link to={"/admin?aba=avisos&para=" + id} className="btn btn-s btn-ghost">
            <Icon name="gift" />
            Mandar presente
          </Link>
        </div>
      </Window>
      {sheet.joga ? (
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
          <Give id={id} money={sheet.dinheiro ?? 0} onDone={reload} />
          <Bag id={id} items={sheet.mochila ?? []} onDone={reload} />
          <Party id={id} sheet={sheet} onPage={setPage} onDone={reload} />
          <div className="flex min-w-0 flex-col gap-4">
            <Saves id={id} backups={sheet.backups ?? []} />
            {sheet.dono || sheet.banido ? null : <Ban id={id} onDone={reload} />}
          </div>
        </div>
      ) : sheet.dono || sheet.banido ? null : (
        <Ban id={id} onDone={reload} />
      )}
    </>
  );
}

interface Pocket {
  itens: { slug: string; nome: string; golpe?: { nome: string } }[];
}
/** Todos os itens do jogo, para escolher num campo de busca. */
export function useItems(): Option[] {
  const { data } = useQuery<{ bolsos: Pocket[] }>("/api/itens");
  return useMemo(() => (data?.bolsos ?? []).flatMap((pocket) => pocket.itens.map((item) => ({ id: item.slug, nome: item.nome, img: itemImg(item.slug), ...(item.golpe ? { extra: item.golpe.nome } : {}) }))), [data]);
}

function Chosen({ option, onClear }: { option: Option; onClear: () => void }) {
  return (
    <span className="box flex min-h-11 items-center gap-3 bg-bg-2 px-3">
      <img className="px" src={option.img} alt="" width={32} height={32} />
      <b className="min-w-0 truncate text-read">{option.nome}</b>
      <button type="button" className="icon-btn ml-auto" aria-label={"Trocar " + option.nome} onClick={onClear}>
        <Icon name="x" />
      </button>
    </span>
  );
}

function Give({ id, money, onDone }: { id: string; money: number; onDone: () => void }) {
  const [what, setWhat] = useState<"item" | "dinheiro" | "pokemon">("item");
  return (
    <Window>
      <Heading>Dar</Heading>
      <Tabs label="O que dar" value={what} onChange={setWhat} className="mb-4" items={[{ id: "item", label: "Item" }, { id: "dinheiro", label: "Dinheiro" }, { id: "pokemon", label: "Pokémon" }]} />
      {what === "item" ? <GiveItem id={id} onDone={onDone} /> : what === "dinheiro" ? <GiveMoney id={id} money={money} onDone={onDone} /> : <GivePokemon id={id} onDone={onDone} />}
    </Window>
  );
}

function GiveItem({ id, onDone }: { id: string; onDone: () => void }) {
  const items = useItems();
  const [item, setItem] = useState<Option>();
  const [count, setCount] = useState("1");
  return (
    <div className="flex flex-col gap-3">
      <Field label="Item">{item ? <Chosen option={item} onClear={() => setItem(undefined)} /> : <Picker options={items} onPick={setItem} placeholder="Procurar um item" />}</Field>
      <Field label="Quantidade">
        <TextInput label="Quantidade" type="number" min={1} max={999} value={count} onChange={setCount} />
      </Field>
      <Do order={{ fazer: "item", id, item: item?.id, quantidade: count }} disabled={!item} onDone={() => (setItem(undefined), setCount("1"), onDone())} variant="red" size="m" icon="backpack">
        Dar o item
      </Do>
    </div>
  );
}

function GiveMoney({ id, money, onDone }: { id: string; money: number; onDone: () => void }) {
  const [mode, setMode] = useState("dar");
  const [value, setValue] = useState("");
  const number = Number(value) || 0;
  const after = Math.max(0, Math.min(999_999, mode === "dar" ? money + number : mode === "tirar" ? money - number : number));
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-3">
        <Field label="O que fazer">
          <Select label="O que fazer" value={mode} onChange={setMode} options={[{ id: "dar", nome: "Dar" }, { id: "tirar", nome: "Tirar" }, { id: "definir", nome: "Deixar com" }]} />
        </Field>
        <Field label="Valor">
          <TextInput label="Valor" type="number" min={0} max={999_999} value={value} onChange={setValue} placeholder="0" />
        </Field>
      </div>
      <p className="tnum text-read text-ink-2">{"₽" + fmt(money) + " → ₽" + fmt(value ? after : money)}</p>
      <Do order={{ fazer: "dinheiro", id, modo: mode, valor: value }} disabled={!value} onDone={() => (setValue(""), onDone())} variant="red" size="m" icon="coins">
        Mudar o dinheiro
      </Do>
    </div>
  );
}

function GivePokemon({ id, onDone }: { id: string; onDone: () => void }) {
  const { data } = useQuery<{ pokemon: { slug: string; nome: string; numero: number }[] }>("/api/pokedex");
  const options = useMemo(() => (data?.pokemon ?? []).map((mon) => ({ id: mon.slug, nome: mon.nome, img: pokemonImg(mon.slug, "icon"), extra: "#" + String(mon.numero).padStart(3, "0") })), [data]);
  const [mon, setMon] = useState<Option>();
  const [level, setLevel] = useState("5");
  const [shiny, setShiny] = useState(false);
  return (
    <div className="flex flex-col gap-3">
      <Field label="Pokémon">{mon ? <Chosen option={mon} onClear={() => setMon(undefined)} /> : <Picker options={options} onPick={setMon} placeholder="Nome ou número" />}</Field>
      <div className="grid grid-cols-2 items-end gap-3">
        <Field label="Nível">
          <TextInput label="Nível" type="number" min={1} max={100} value={level} onChange={setLevel} />
        </Field>
        <Toggle checked={shiny} onChange={setShiny}>
          Shiny
        </Toggle>
      </div>
      <Do order={{ fazer: "pokemon", id, especie: mon?.id, nivel: level, shiny }} disabled={!mon} onDone={() => (setMon(undefined), setShiny(false), onDone())} variant="red" size="m" icon="circle-dot">
        Dar o Pokémon
      </Do>
    </div>
  );
}

function Bag({ id, items, onDone }: { id: string; items: NonNullable<Sheet["mochila"]>; onDone: () => void }) {
  const [picked, setPicked] = useState<string>();
  const [count, setCount] = useState("1");
  return (
    <Window>
      <Heading>{"Mochila (" + items.length + ")"}</Heading>
      {items.length ? (
        <ul className="-mr-2 flex max-h-80 flex-col overflow-y-auto pr-2">
          {items.map((item) => (
            <li key={item.slug} className="border-b-2 border-line last:border-0">
              <div className="flex min-h-11 items-center gap-3 text-read">
                <ItemIcon slug={item.slug} size={32} />
                <span className="min-w-0 flex-1 truncate">{item.nome}</span>
                <span className="tnum text-ink-2">{"×" + item.quantidade}</span>
                <Button size="xs" aria-expanded={picked === item.slug} onClick={() => (setPicked(picked === item.slug ? undefined : item.slug), setCount(String(item.quantidade)))}>
                  Tirar
                </Button>
              </div>
              {picked === item.slug ? (
                <div className="flex items-center gap-2 pb-2">
                  <TextInput label={"Quantos " + item.nome + " tirar"} type="number" min={1} max={item.quantidade} value={count} onChange={setCount} />
                  <Do order={{ fazer: "item", id, item: item.slug, quantidade: count, tirar: true }} variant="red" onDone={() => (setPicked(undefined), onDone())}>
                    Tirar
                  </Do>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-read text-ink-2">Vazia.</p>
      )}
    </Window>
  );
}

function MonRow({ mon, detail, children }: { mon: Mon; detail: string; children: ReactNode }) {
  return (
    <li className="flex min-h-14 items-center gap-3 border-b-2 border-line py-1 text-read last:border-0">
      <MonIcon mon={mon} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <b className="truncate">{monName(mon)}</b>
          {mon.shiny ? <Icon name="sparkles" className="size-4! text-amber" /> : null}
        </span>
        <span className="block truncate text-label text-ink-3">{(mon.ovo ? "" : "Nv. " + mon.nivel + " · ") + detail}</span>
      </span>
      {children}
    </li>
  );
}

function Party({ id, sheet, onPage, onDone }: { id: string; sheet: Sheet; onPage: (page: number) => void; onDone: () => void }) {
  const [where, setWhere] = useState<"equipe" | "todos" | "tirados">("equipe");
  const { lista = [], pagina = 0, paginas = 1, total = 0 } = sheet.pokemon ?? {};
  const taken = sheet.tirados ?? [];
  const take = (mon: Mon) => (
    <Do order={{ fazer: "tirar", id, numero: mon.numero }} onDone={onDone} size="xs">
      Tirar
    </Do>
  );
  return (
    <Window>
      <Heading>Pokémon</Heading>
      <Tabs label="Pokémon" value={where} onChange={setWhere} className="mb-3" items={[{ id: "equipe", label: "Equipe" }, { id: "todos", label: "Todos (" + fmt(total) + ")" }, ...(taken.length ? [{ id: "tirados" as const, label: "Tirados" }] : [])]} />
      {where === "equipe" ? (
        <ul>
          {(sheet.equipe ?? []).map((mon) => (
            <MonRow key={mon.numero} mon={mon} detail={"número " + mon.numero}>
              {take(mon)}
            </MonRow>
          ))}
        </ul>
      ) : where === "tirados" ? (
        <ul>
          {taken.map((mon) => (
            <MonRow key={mon.numero} mon={mon} detail={"tirado em " + dayTime(mon.em)}>
              <Do order={{ fazer: "devolver", id, numero: mon.numero }} onDone={onDone} size="xs" icon="rotate-ccw">
                Devolver
              </Do>
            </MonRow>
          ))}
        </ul>
      ) : (
        <>
          <ul>
            {lista.map((mon) => (
              <MonRow key={mon.numero} mon={mon} detail={"número " + mon.numero + (mon.equipe ? " · na equipe" : "")}>
                {take(mon)}
              </MonRow>
            ))}
          </ul>
          {paginas > 1 ? (
            <div className="mt-3 flex items-center justify-between gap-2">
              <Button size="s" icon="chevron-left" disabled={pagina === 0} onClick={() => onPage(pagina - 1)}>
                Antes
              </Button>
              <span className="tnum text-label text-ink-2">{pagina + 1 + " de " + paginas}</span>
              <Button size="s" disabled={pagina + 1 >= paginas} onClick={() => onPage(pagina + 1)}>
                Depois
                <Icon name="chevron-right" />
              </Button>
            </div>
          ) : null}
        </>
      )}
      {where === "equipe" && !sheet.equipe?.length ? <p className="text-read text-ink-2">Nenhum Pokémon na equipe.</p> : null}
    </Window>
  );
}

function Saves({ id, backups }: { id: string; backups: NonNullable<Sheet["backups"]> }) {
  const [name, setName] = useState(backups[0]?.nome ?? "");
  return (
    <Window>
      <Heading>Voltar o save</Heading>
      <p className="mb-3 text-read text-ink-2">Para quando a pessoa perde algo por um erro do bot. Antes de mudar, você compara o save guardado com o de agora.</p>
      {backups.length ? (
        <div className="flex flex-wrap items-center gap-2">
          <Select label="Backup" className="min-w-0 flex-1" value={name} onChange={setName} options={backups.map((backup) => ({ id: backup.nome, nome: dayTime(backup.em) }))} />
          <Do order={{ fazer: "save", id, backup: name || backups[0]!.nome }} icon="eye" size="m">
            Comparar
          </Do>
        </div>
      ) : (
        <p className="text-read text-ink-2">Ainda não há nenhum backup guardado.</p>
      )}
    </Window>
  );
}

function Ban({ id, onDone }: { id: string; onDone: () => void }) {
  const [time, setTime] = useState("1d");
  const [reason, setReason] = useState("");
  return (
    <Window>
      <Heading>Banir</Heading>
      <div className="flex flex-col gap-3">
        <Field label="Por quanto tempo">
          <Select label="Por quanto tempo" value={time} onChange={setTime} options={TIMES} />
        </Field>
        <Field label="Motivo (a pessoa vê)">
          <TextInput label="Motivo" value={reason} onChange={setReason} max={300} placeholder="Opcional" />
        </Field>
        <Do order={{ fazer: "banir", id, tempo: time, motivo: reason }} onDone={onDone} icon="ban">
          Banir do bot e do site
        </Do>
      </div>
    </Window>
  );
}
