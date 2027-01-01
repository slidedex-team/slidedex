import { useState } from "react";
import { Tag } from "../../components/Badge.js";
import { EmptyState } from "../../components/EmptyState.js";
import { SearchInput } from "../../components/Fields.js";
import { Icon } from "../../components/Icon.js";
import { Loading, Skeleton } from "../../components/Skeleton.js";
import { Tabs } from "../../components/Tabs.js";
import { Heading, Window } from "../../components/Window.js";
import { fold } from "../../dom.js";
import { ago, fmt } from "../../format.js";
import { useNow } from "../../hooks/usePage.js";
import { Link } from "../../router.js";
import { Avatar, Do, personPath, PersonPicker, TextInput, useDesk, type Option } from "./act.js";

interface Row {
  id: string;
  nome: string;
  usuario?: string;
  avatar?: string;
  inscricao?: number;
  em?: number;
  motivo?: string;
  joga: boolean;
  situacao: "waiting" | "allowed" | "refused" | "removed";
}
interface Access {
  portas: boolean;
  fixas: boolean;
  hoenn: boolean;
  convite?: string;
  fila: Row[];
  liberados: Row[];
  fora: Row[];
  totais: { fila: number; liberados: number; fora: number };
  anuncio: number;
  zerar: boolean;
}

function Door({ title, open, lines, fazer, onDone, locked }: { title: string; open: boolean; lines: [string, string]; fazer: string; onDone: () => void; locked?: boolean }) {
  return (
    <Window>
      <div className="flex flex-wrap items-center gap-3">
        <span className={"grid size-14 place-items-center rounded-md " + (open ? "bg-green-soft text-green" : "bg-bg-2 text-ink-2")}>
          <Icon name={open ? "door-open" : "lock"} className="size-6!" />
        </span>
        <div className="min-w-0 flex-1">
          <h2>{title}</h2>
          <p className="text-label text-ink-2">{open ? lines[0] : lines[1]}</p>
        </div>
        <Do order={{ fazer, abrir: !open }} onDone={onDone} disabled={Boolean(locked)}>
          {open ? "Fechar" : "Abrir"}
        </Do>
      </div>
    </Window>
  );
}

/** Liberar quem nunca pediu, pelo nome ou pelo ID do Discord. */
function Invite({ onDone }: { onDone: () => void }) {
  const [people, setPeople] = useState<Option[]>([]);
  return (
    <Window>
      <Heading>Liberar alguém</Heading>
      <p className="mb-3 text-read text-ink-2">Cole o ID do Discord, mesmo de quem nunca pediu. A pessoa recebe um aviso na DM.</p>
      <PersonPicker onPick={(option) => setPeople((list) => (list.some((entry) => entry.id === option.id) || list.length >= 25 ? list : [...list, option]))} />
      {people.length ? (
        <>
          <span className="mt-2 flex flex-wrap gap-1.5">
            {people.map((person) => (
              <button key={person.id} type="button" className="chip" aria-label={"Tirar " + person.nome} onClick={() => setPeople((list) => list.filter((entry) => entry.id !== person.id))}>
                {person.nome}
                <Icon name="x" />
              </button>
            ))}
          </span>
          <p className="mt-3">
            <Do order={{ fazer: "acesso", modo: "permitir", ids: people.map((person) => person.id) }} onDone={() => (setPeople([]), onDone())} variant="red" size="m" icon="check">
              {people.length === 1 ? "Liberar" : "Liberar os " + people.length}
            </Do>
          </p>
        </>
      ) : null}
    </Window>
  );
}

function ServerInvite({ link, onDone }: { link: string; onDone: () => void }) {
  const [value, setValue] = useState(link);
  return (
    <Window>
      <Heading>Convite do servidor</Heading>
      <p className="mb-3 text-read text-ink-2">O site mostra para quem foi liberado e ainda não joga. Use um convite que não expira.</p>
      <TextInput label="Convite do servidor" value={value} onChange={setValue} max={120} placeholder="https://discord.gg/abc123" />
      <div className="mt-3 flex flex-wrap gap-2">
        <Do order={{ fazer: "convite", link: value }} onDone={onDone} disabled={!value.trim() || value.trim() === link} variant={value.trim() && value.trim() !== link ? "red" : "ghost"} size="m" icon="check">
          Salvar
        </Do>
        {link ? (
          <Do order={{ fazer: "convite", link: "" }} onDone={() => (setValue(""), onDone())} size="m">
            Tirar o convite
          </Do>
        ) : null}
      </div>
    </Window>
  );
}

const RESETS = [
  { id: "waitlist", nome: "A waitlist", o: "As inscrições, os números e os presentes." },
  { id: "jogos", nome: "Todos os jogos", o: "O jogo de todo mundo, em Kanto e em Hoenn." },
  { id: "tudo", nome: "Tudo", o: "Os jogos e a waitlist." },
];

/** Apagar os testes antes do lançamento (some no dia 10, e o bot também recusa). */
function Resets({ onDone }: { onDone: () => void }) {
  return (
    <Window className="mt-4">
      <Heading>Zerar os testes</Heading>
      <p className="mb-3 text-read text-ink-2">Só até o lançamento. Quem está liberado, os bans, os canais e os ajustes ficam. Antes de apagar, você digita um código e um backup vai para a sua DM. Para zerar uma pessoa só, abra a ficha dela em Jogadores.</p>
      <ul className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
        {RESETS.map((part) => (
          <li key={part.id} className="box flex flex-col gap-2 bg-raised p-3">
            <b className="text-read">{part.nome}</b>
            <p className="flex-1 text-label text-ink-2">{part.o}</p>
            <Do order={{ fazer: "zerar", parte: part.id }} onDone={onDone} icon="flame">
              Zerar
            </Do>
          </li>
        ))}
      </ul>
    </Window>
  );
}

const LISTS = { fila: "Waitlist", liberados: "Liberados", fora: "Sem acesso" };
const EMPTY = { fila: "A waitlist está vazia", liberados: "Ninguém liberado ainda", fora: "Ninguém recusado" };

export function AcessoTab() {
  const { data, problem, reload } = useDesk<Access>("acesso");
  const [list, setList] = useState<keyof typeof LISTS>("fila");
  const [query, setQuery] = useState("");
  const now = useNow();
  if (problem) return problem;
  if (!data)
    return (
      <Loading label="Abrindo a lista">
        <div className="mb-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Skeleton variant="card" className="h-28" />
          <Skeleton variant="card" className="h-28" />
        </div>
        <Skeleton variant="card" className="h-96" />
      </Loading>
    );
  const needle = fold(query);
  const rows = data[list].filter((row) => !needle || fold(row.nome + " " + (row.usuario ?? "") + " " + row.id).includes(needle));
  return (
    <>
      <div className="mb-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Door title="Portas do jogo" open={data.portas} locked={data.fixas && data.portas} lines={["Qualquer pessoa entra no bot e no site.", "Só entra quem está na lista."]} fazer="portas" onDone={reload} />
        <Door title="Hoenn" open={data.hoenn} lines={["Quem joga pode ir para Hoenn e voltar.", "Ninguém vai para Hoenn ainda."]} fazer="hoenn" onDone={reload} />
        <Invite onDone={reload} />
        <ServerInvite key={data.convite ?? ""} link={data.convite ?? ""} onDone={reload} />
      </div>
      <Window>
        <Heading>Lista de acesso</Heading>
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <Tabs label="Lista de acesso" value={list} onChange={setList} items={(Object.keys(LISTS) as (keyof typeof LISTS)[]).map((id) => ({ id, label: LISTS[id] + " (" + fmt(data.totais[id]) + ")" }))} />
          <SearchInput value={query} onChange={setQuery} placeholder="Nome ou ID" className="min-w-0 flex-1 basis-56" />
        </div>
        {rows.length ? (
          <ul>
            {rows.map((row) => (
              <li key={row.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b-2 border-line py-2.5 last:border-0">
                <Avatar src={row.avatar} />
                <Link to={personPath(row.id)} className="min-w-0 flex-1 basis-48 hover:underline">
                  <span className="flex flex-wrap items-center gap-2 text-read">
                    <b className="truncate">{row.nome}</b>
                    {row.inscricao ? <Tag>{"nº " + row.inscricao}</Tag> : null}
                    {list === "liberados" && !row.joga ? <Tag color="amber">Ainda não joga</Tag> : null}
                    {list === "fila" && row.situacao === "allowed" ? <Tag color="green">Já liberado</Tag> : null}
                    {row.situacao === "refused" || row.situacao === "removed" ? <Tag>{row.situacao === "refused" ? "Não convocado" : "Acesso tirado"}</Tag> : null}
                  </span>
                  <span className="block text-label text-ink-3">{(row.usuario ? "@" + row.usuario : row.id) + (row.em ? " · " + ago(row.em, now) : "")}</span>
                  {row.motivo ? <span className="mt-0.5 block text-label break-words text-ink-2">{"“" + row.motivo + "”"}</span> : null}
                </Link>
                {list === "fila" ? (
                  <span className="flex flex-wrap gap-2">
                    <Do order={{ fazer: "waitlist", id: row.id }} onDone={reload}>
                      Apagar
                    </Do>
                    {row.situacao === "waiting" ? (
                      <Do order={{ fazer: "acesso", modo: "recusar", id: row.id }} onDone={reload}>
                        Recusar
                      </Do>
                    ) : null}
                    {row.situacao !== "allowed" ? (
                      <Do order={{ fazer: "acesso", modo: "permitir", id: row.id }} onDone={reload} variant="red" icon="check">
                        Liberar
                      </Do>
                    ) : null}
                  </span>
                ) : list === "liberados" ? (
                  <Do order={{ fazer: "acesso", modo: "remover", id: row.id }} onDone={reload}>
                    Tirar
                  </Do>
                ) : (
                  <Do order={{ fazer: "acesso", modo: "permitir", id: row.id }} onDone={reload} icon="check">
                    Liberar
                  </Do>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState title={needle ? "Ninguém com esse nome" : EMPTY[list]} />
        )}
        {data.totais[list] > data[list].length ? <p className="mt-3 text-label text-ink-3">{"Mostrando " + data[list].length + " de " + fmt(data.totais[list]) + ". Os outros aparecem na busca da aba Jogadores, pelo ID."}</p> : null}
        {list === "fila" ? <p className="mt-3 text-label text-ink-3">{"O anúncio mostra " + fmt(data.anuncio) + ". Aqui está todo mundo que entrou, até quem já foi liberado ou ficou sem acesso. Apagar tira a inscrição, o número e o presente; Recusar avisa a pessoa no site."}</p> : null}
      </Window>
      {data.zerar ? <Resets onDone={reload} /> : null}
    </>
  );
}
