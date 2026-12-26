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
import { Do, personPath, useDesk } from "./act.js";

interface Row {
  id: string;
  nome: string;
  usuario?: string;
  avatar?: string;
  inscricao?: number;
  em?: number;
  motivo?: string;
  joga: boolean;
}
interface Access {
  portas: boolean;
  fixas: boolean;
  hoenn: boolean;
  fila: Row[];
  liberados: Row[];
  totais: { fila: number; liberados: number; recusados: number; encerrados: number };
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

export function AcessoTab() {
  const { data, problem, reload } = useDesk<Access>("acesso");
  const [list, setList] = useState<"fila" | "liberados">("fila");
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
      </div>
      <Window>
        <Heading>Lista de acesso</Heading>
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <Tabs label="Lista de acesso" value={list} onChange={setList} items={[{ id: "fila", label: "Waitlist (" + fmt(data.totais.fila) + ")" }, { id: "liberados", label: "Liberados (" + fmt(data.totais.liberados) + ")" }]} />
          <SearchInput value={query} onChange={setQuery} placeholder="Nome ou ID" className="min-w-0 flex-1 basis-56" />
        </div>
        {rows.length ? (
          <ul>
            {rows.map((row) => (
              <li key={row.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b-2 border-line py-2.5 last:border-0">
                {row.avatar ? <img src={row.avatar} alt="" width={40} height={40} loading="lazy" className="smooth size-10 rounded-full bg-bg-2" /> : <span className="size-10 rounded-full bg-bg-2" />}
                <Link to={personPath(row.id)} className="min-w-0 flex-1 basis-48 hover:underline">
                  <span className="flex flex-wrap items-center gap-2 text-read">
                    <b className="truncate">{row.nome}</b>
                    {row.inscricao ? <Tag>{"nº " + row.inscricao}</Tag> : null}
                    {list === "liberados" && !row.joga ? <Tag color="amber">Ainda não joga</Tag> : null}
                  </span>
                  <span className="block text-label text-ink-3">{(row.usuario ? "@" + row.usuario : row.id) + (row.em ? " · " + ago(row.em, now) : "")}</span>
                  {row.motivo ? <span className="mt-0.5 block text-label break-words text-ink-2">{"“" + row.motivo + "”"}</span> : null}
                </Link>
                {list === "fila" ? (
                  <span className="flex gap-2">
                    <Do order={{ fazer: "acesso", modo: "recusar", id: row.id }} onDone={reload}>
                      Recusar
                    </Do>
                    <Do order={{ fazer: "acesso", modo: "permitir", id: row.id }} onDone={reload} variant="red" icon="check">
                      Liberar
                    </Do>
                  </span>
                ) : (
                  <Do order={{ fazer: "acesso", modo: "remover", id: row.id }} onDone={reload}>
                    Tirar
                  </Do>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState title={needle ? "Ninguém com esse nome" : list === "fila" ? "A waitlist está vazia" : "Ninguém liberado ainda"} />
        )}
        {data.totais[list] > data[list].length ? <p className="mt-3 text-label text-ink-3">{"Mostrando " + data[list].length + " de " + fmt(data.totais[list]) + ". Os outros aparecem na busca da aba Jogadores, pelo ID."}</p> : null}
        <p className="mt-3 text-label text-ink-3">{"Não convocados: " + fmt(data.totais.recusados) + ". Acesso tirado: " + fmt(data.totais.encerrados) + "."}</p>
      </Window>
    </>
  );
}
