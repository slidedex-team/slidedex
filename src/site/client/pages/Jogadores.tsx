import { useMemo } from "react";
import { Tag } from "../components/Badge.js";
import { ButtonLink } from "../components/Button.js";
import { EmptyState } from "../components/EmptyState.js";
import { CardGrid, Loading, Skeleton } from "../components/Skeleton.js";
import { SearchInput, Select, Toggle } from "../components/Fields.js";
import { Icon } from "../components/Icon.js";
import { TrainerPhoto } from "../components/Sprites.js";
import { CommunityTabs } from "../components/Tabs.js";
import { Page, PageHeader } from "../components/Window.js";
import { fold } from "../dom.js";
import { ago } from "../format.js";
import { useFilters } from "../hooks/useFilters.js";
import { useNow, useTitle } from "../hooks/usePage.js";
import { useQuery } from "../hooks/useQuery.js";
import { Link } from "../router.js";

/** GET /api/treinadores: quem joga no servidor (só os que quem entrou pode ver). */
export interface Trainer {
  nome: string;
  voce: boolean;
  menina: boolean;
  foto?: string;
  visual?: string;
  online: boolean;
  atualizado: number;
  lugar: string;
  insignias: number;
  pokedex: number;
  titulo: string | null;
  campeao: boolean;
}

const ORDERS = [
  { id: "", nome: "Jogando agora primeiro" },
  { id: "insignias", nome: "Mais insígnias" },
  { id: "pokedex", nome: "Mais Pokémon" },
  { id: "nome", nome: "Nome (A a Z)" },
];

const sorters: Record<string, (a: Trainer, b: Trainer) => number> = {
  "": (a, b) => Number(b.online) - Number(a.online) || b.atualizado - a.atualizado,
  insignias: (a, b) => b.insignias - a.insignias || b.pokedex - a.pokedex,
  pokedex: (a, b) => b.pokedex - a.pokedex || b.insignias - a.insignias,
  nome: (a, b) => a.nome.localeCompare(b.nome, "pt-BR"),
};

function Card({ trainer, now }: { trainer: Trainer; now: number }) {
  return (
    <Link to={"/perfil/" + encodeURIComponent(trainer.nome)} className={"box lift grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3.5 bg-raised p-2.5 pr-3.5 " + (trainer.voce ? "ring-2 ring-red ring-offset-2 ring-offset-bg" : "")}>
      <span className="relative grid size-20 place-items-center rounded-md bg-bg-2">
        <TrainerPhoto player={trainer} size={80} className="size-18" />
        {trainer.online ? <span className="pulse absolute top-1.5 right-1.5 shadow-[0_0_0_2px_var(--bg-2)]" /> : null}
      </span>
      <span className="flex min-w-0 flex-col gap-1">
        <span className="flex min-w-0 flex-wrap items-center gap-1.5">
          <b className="truncate text-read font-extrabold">{trainer.voce ? trainer.nome + " (você)" : trainer.nome}</b>
          {trainer.campeao ? (
            <Tag color="amber" icon="crown">
              Campeão
            </Tag>
          ) : null}
        </span>
        {trainer.titulo ? <span className="truncate text-label font-semibold text-red-ink">{trainer.titulo}</span> : null}
        <span className="flex flex-wrap gap-x-3 gap-y-0.5 text-read text-ink-2 [&_.i]:size-3.5">
          <span className="inline-flex items-center gap-1" data-tip="Insígnias de Kanto">
            <Icon name="shield" />
            {trainer.insignias}/8
          </span>
          <span className="inline-flex items-center gap-1" data-tip="Pokémon capturados">
            <Icon name="book-open" />
            {trainer.pokedex}
          </span>
        </span>
        <span className={"truncate text-label " + (trainer.online ? "font-semibold text-green" : "text-ink-3")}>{trainer.online ? "Jogando agora · " + trainer.lugar : "Visto " + ago(trainer.atualizado, now)}</span>
      </span>
    </Link>
  );
}

/** Jogadores: todo mundo do servidor com foto, insígnias, Pokédex e quem está jogando agora. */
export default function Jogadores() {
  useTitle("Jogadores");
  const now = useNow();
  const { data, error, status } = useQuery<{ treinadores: Trainer[] }>("/api/treinadores");
  const [filters, set, clear] = useFilters(["q", "ordem", "online"] as const);
  const list = useMemo(() => {
    const needle = fold(filters.q);
    return (data?.treinadores ?? [])
      .filter((trainer) => (!needle || fold(trainer.nome + " " + (trainer.titulo ?? "")).includes(needle)) && (!filters.online || trainer.online))
      .sort(sorters[filters.ordem] ?? sorters[""]);
  }, [data, filters.q, filters.ordem, filters.online]);
  const online = (data?.treinadores ?? []).filter((trainer) => trainer.online).length;
  const header = (
    <PageHeader title="Jogadores" aside={<CommunityTabs active="jogadores" />}>
      {data && !data.treinadores.length ? "Nenhum treinador no servidor ainda." : data ? data.treinadores.length + (data.treinadores.length === 1 ? " treinador" : " treinadores") + " no servidor, " + online + " jogando agora." : <Skeleton className="inline-block h-[1em] w-[min(100%,26rem)] align-middle" />}
    </PageHeader>
  );
  if (error)
    return (
      <Page>
        {header}
        <EmptyState
          title="Jogadores do servidor"
          action={
            status === 401 ? (
              <ButtonLink href="/entrar" variant="ink" icon="log-in">
                Entrar
              </ButtonLink>
            ) : null
          }
        >
          {error}
        </EmptyState>
      </Page>
    );
  return (
    <Page>
      {header}
      <div className="sticky top-(--head) z-5 -mx-4 mb-5 flex flex-wrap items-center gap-x-4 gap-y-2 bg-bg/95 px-4 py-3 backdrop-blur-sm sm:mx-0 sm:px-0">
        <SearchInput value={filters.q} onChange={(value) => set("q", value)} placeholder="Buscar jogador" className="w-full sm:w-auto sm:flex-[1_1_260px]" />
        <Select className="min-w-max flex-1 sm:flex-none" label="Ordem" value={filters.ordem} onChange={(value) => set("ordem", value)} options={ORDERS} />
        <Toggle checked={filters.online === "1"} onChange={(checked) => set("online", checked ? "1" : "")}>
          Só quem está jogando
        </Toggle>
      </div>
      {!data ? (
        <Loading>
          <CardGrid count={9} className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3" item="h-[104px]" />
        </Loading>
      ) : !data.treinadores.length ? (
        <EmptyState title="Ninguém por aqui ainda">Os treinadores dos seus servidores aparecem aqui quando começam a jogar.</EmptyState>
      ) : !list.length ? (
        <EmptyState title="Ninguém encontrado" action={<button type="button" className="btn btn-ghost" onClick={clear}>Limpar filtros</button>}>
          Tente outro nome ou tire os filtros.
        </EmptyState>
      ) : (
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((trainer) => (
            <Card key={trainer.nome} trainer={trainer} now={now} />
          ))}
        </div>
      )}
    </Page>
  );
}
