import { useMemo, useState } from "react";
import { short } from "../format.js";
import { useLiveEvent } from "../hooks/useLive.js";
import { useNow } from "../hooks/usePage.js";
import { useQuery } from "../hooks/useQuery.js";
import { Link } from "../router.js";
import type { FeedEntry } from "../types.js";
import { BadgeIcon } from "./Badge.js";
import { ChipGroup } from "./Fields.js";
import { Icon } from "./Icon.js";
import { emojiHtml } from "./Emoji.js";
import { Loading, Skeleton } from "./Skeleton.js";
import { PokemonSprite } from "./Sprites.js";

type Filter = "tudo" | "captura" | "insignia" | "batalha";
const FILTERS: { id: Filter; label: string }[] = [
  { id: "tudo", label: "Tudo" },
  { id: "captura", label: "Capturas" },
  { id: "insignia", label: "Insígnias" },
  { id: "batalha", label: "Batalhas" },
];

/** A imagem de cada acontecimento: o Pokémon (leva à Pokédex), a insígnia ou um ícone. */
function Art({ entry }: { entry: FeedEntry }) {
  const image = entry.imagem;
  const box = "box grid size-11 shrink-0 place-items-center overflow-hidden bg-raised md:size-12";
  if ("pokemon" in image && image.pokemon)
    return (
      <Link to={"/pokedex/" + image.pokemon} className={box + " lift"} data-tip="Ver na Pokédex">
        <PokemonSprite slug={image.pokemon} kind="icon" size={48} />
      </Link>
    );
  if ("insignia" in image) return <span className={box + " bg-amber-soft"}><BadgeIcon index={image.insignia} hoenn={Boolean(image.regiao)} /></span>;
  const tone = entry.grupo === "batalha" ? "bg-red-soft text-red" : entry.grupo === "insignia" ? "bg-amber-soft text-amber" : "text-ink-2";
  return <span className={box + " " + tone}><Icon name={"icone" in image ? image.icone : "star"} className="size-5!" /></span>;
}

/** O "Acontecendo": os últimos 40 do servidor e, ao vivo, o que for chegando, com o filtro por tipo. */
export function Feed() {
  const { data } = useQuery<{ eventos: FeedEntry[] }>("/api/acontecendo");
  const [fresh, setFresh] = useState<FeedEntry[]>([]);
  const [filter, setFilter] = useState<Filter>("tudo");
  const now = useNow();
  useLiveEvent("feed", (entry) => setFresh((current) => (current.some((item) => item.id === entry.id) ? current : [entry, ...current].slice(0, 40))));
  const freshIds = useMemo(() => new Set(fresh.map((entry) => entry.id)), [fresh]);
  const all = useMemo(() => {
    const seen = new Set<string>();
    return [...fresh, ...(data?.eventos ?? [])].filter((entry) => !seen.has(entry.id) && seen.add(entry.id)).slice(0, 40);
  }, [fresh, data]);
  const shown = all.filter((entry) => filter === "tudo" || entry.grupo === filter);
  return (
    <section aria-labelledby="feed-h" className="min-w-0">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 id="feed-h">Acontecendo</h2>
        <ChipGroup label="Filtrar o Acontecendo" items={FILTERS} value={filter} onChange={setFilter} />
      </div>
      {!data && !fresh.length ? (
        <Loading className="border-t-2 border-line">
          {Array.from({ length: 6 }, (_, index) => (
            <div key={index} className="grid grid-cols-[44px_minmax(0,1fr)] items-center gap-3 border-b-2 border-line py-3 md:grid-cols-[52px_48px_minmax(0,1fr)] md:gap-3.5">
              <Skeleton className="hidden h-3 w-10 md:block" />
              <Skeleton variant="card" className="size-11 md:size-12" />
              <span className="grid gap-2">
                <Skeleton className={"h-3.5 " + (index % 2 ? "w-3/5" : "w-4/5")} />
                <Skeleton className="h-3 w-32" />
              </span>
            </div>
          ))}
        </Loading>
      ) : shown.length ? (
        <ul className="border-t-2 border-line">
          {shown.map((entry) => (
            <li key={entry.id} className={"grid grid-cols-[44px_minmax(0,1fr)] items-center gap-3 border-b-2 border-line py-3 md:grid-cols-[52px_48px_minmax(0,1fr)] md:gap-3.5 " + (freshIds.has(entry.id) ? "animate-feed" : "")}>
              <time dateTime={new Date(entry.at).toISOString()} className={"hidden text-label tnum md:block " + (freshIds.has(entry.id) ? "font-semibold text-red" : "text-ink-3")}>
                {short(entry.at, now)}
              </time>
              <Art entry={entry} />
              <div className="min-w-0">
                <p className="feed-text text-read leading-snug" dangerouslySetInnerHTML={{ __html: emojiHtml(entry.texto) }} />
                <small className="mt-0.5 block text-read text-ink-3">
                  <span className="md:hidden">{short(entry.at, now)} · </span>
                  {entry.detalhe}
                </small>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="py-7 text-ink-2">Nada por aqui ainda. Capturas, insígnias e batalhas do servidor aparecem nesta lista na hora.</p>
      )}
    </section>
  );
}
