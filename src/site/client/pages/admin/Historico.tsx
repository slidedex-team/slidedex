import { Tag } from "../../components/Badge.js";
import { EmptyState } from "../../components/EmptyState.js";
import { Loading, Skeleton } from "../../components/Skeleton.js";
import { Heading, Window } from "../../components/Window.js";
import { clockAt } from "../../format.js";
import { useDesk } from "./act.js";

interface Entry {
  em: number;
  quem: string;
  via: "comando" | "site";
  texto: string;
}

const dayOf = (at: number) => {
  const day = new Date(at).toLocaleDateString("pt-BR", { day: "numeric", month: "long" });
  const today = new Date();
  if (new Date(at).toDateString() === today.toDateString()) return "Hoje";
  today.setDate(today.getDate() - 1);
  return new Date(at).toDateString() === today.toDateString() ? "Ontem" : day;
};

export function HistoricoTab() {
  const { data, problem } = useDesk<{ itens: Entry[] }>("historico");
  if (problem) return problem;
  if (!data)
    return (
      <Loading>
        <Skeleton variant="card" className="h-96" />
      </Loading>
    );
  const days: { day: string; list: Entry[] }[] = [];
  for (const entry of data.itens) {
    const day = dayOf(entry.em);
    if (days.at(-1)?.day === day) days.at(-1)!.list.push(entry);
    else days.push({ day, list: [entry] });
  }
  if (!days.length) return <EmptyState title="Nada por aqui ainda">O que vocês dois fizerem pelo .adm ou por aqui fica guardado por seis meses.</EmptyState>;
  return (
    <div className="flex flex-col gap-4">
      {days.map(({ day, list }) => (
        <Window key={day}>
          <Heading>{day}</Heading>
          <ul>
            {list.map((entry) => (
              <li key={entry.em + entry.texto} className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 border-b-2 border-line py-2.5 text-read last:border-0">
                <span className="tnum text-ink-3">{clockAt(entry.em)}</span>
                <span className="min-w-0">
                  <span className="flex flex-wrap items-center gap-2">
                    <b>{entry.quem}</b>
                    <Tag>{entry.via === "site" ? "Pelo site" : "Pelo Discord"}</Tag>
                  </span>
                  <span className="block break-words whitespace-pre-line text-ink-2">{entry.texto}</span>
                </span>
              </li>
            ))}
          </ul>
        </Window>
      ))}
    </div>
  );
}
