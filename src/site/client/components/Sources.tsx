import { Link } from "../router.js";
import type { SourceEntry } from "../types.js";
import { Icon } from "./Icon.js";

/** Onde encontrar um Pokémon ou conseguir um item, com o link para o mapa naquele lugar. */
export function Sources({ list, empty = "Não aparece em nenhum lugar do mapa do jogo." }: { list: SourceEntry[]; empty?: string }) {
  if (!list.length) return <p className="text-ink-2">{empty}</p>;
  return (
    <ul className="grid">
      {list.map((source, index) => (
        <li key={index} className="flex items-center gap-3 border-t-2 border-line py-2 first:border-t-0">
          <span className="box grid size-9 shrink-0 place-items-center bg-bg-2 text-red [&_.i]:size-4">
            <Icon name={source.icone} />
          </span>
          <div className="min-w-0">
            <Link to={"/mapa?local=" + encodeURIComponent(source.mapa)} className="font-semibold hover:text-red">
              {source.lugar}
            </Link>
            <span className="block text-[13px] text-ink-2">{source.como}</span>
          </div>
        </li>
      ))}
    </ul>
  );
}
