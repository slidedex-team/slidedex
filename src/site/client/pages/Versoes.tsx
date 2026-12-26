import { useEffect, useRef, useState } from "react";
import { boot } from "../boot.js";
import { Button, ButtonLink } from "../components/Button.js";
import { Icon } from "../components/Icon.js";
import { HeaderSkeleton, Skeleton, Spinner } from "../components/Skeleton.js";
import { PokemonSprite } from "../components/Sprites.js";
import { CatalogTabs, Tabs } from "../components/Tabs.js";
import { toast } from "../components/Toasts.js";
import { Heading, Page, PageHeader, Window } from "../components/Window.js";
import { useTitle } from "../hooks/usePage.js";
import { fetchJson, forget, useQuery } from "../hooks/useQuery.js";
import * as live from "../live.js";
import { Link } from "../router.js";

interface Mon {
  slug: string;
  nome: string;
  numero: number;
}
/** depois: só dá para pegar no pós-game. */
type Wild = Mon & { lugares: string[]; depois?: true };

interface Version {
  id: string;
  nome: string;
  so: Wild[];
  faltam: Wild[];
  premios: (Mon & { fichas: number })[];
  trocas: { da: Mon; recebe: Mon; lugar: string }[];
  /** Hoenn: a equipe vilã, o lendário da história e quem vaga pelas rotas depois da Liga. */
  historia?: { equipes: ("aqua" | "magma")[]; lendario: Mon; vagam: Mon[] };
}

/** GET /api/versoes: o que muda em cada versão da região e a de quem entrou. */
interface Versions {
  regiao: string;
  versoes: Version[];
  sua: string | null;
  jogo: boolean;
  resultado?: { id: string; erro?: string; aviso?: string } | null;
}

type Tab = "so" | "faltam" | "premios" | "trocas";

const URL = "/api/versoes";
const art = (id: string) => "/img/versao/" + id + ".png?v=" + boot.config.img;

/** Os Pokémon de um lado: clicar num mostra onde ele fica. */
function WildGrid({ mons, picked, onPick }: { mons: Wild[]; picked: string | null; onPick: (slug: string | null) => void }) {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(76px,1fr))] gap-2" role="group" aria-label="Pokémon">
      {mons.map((mon) => (
        <button key={mon.slug} type="button" aria-pressed={mon.slug === picked} onClick={() => onPick(mon.slug === picked ? null : mon.slug)} className={"box flex min-w-0 flex-col items-center gap-0.5 px-1 py-2 text-label font-bold hover:bg-bg-2 " + (mon.slug === picked ? "bg-amber-soft! ring-2 ring-amber" : "")}>
          <PokemonSprite slug={mon.slug} kind="icon" size={48} />
          <span className="w-full truncate text-center">{mon.nome}</span>
        </button>
      ))}
    </div>
  );
}

function Details({ version, others, tab }: { version: Version; others: Version[]; tab: Tab }) {
  const [picked, setPicked] = useState<string | null>(null);
  useEffect(() => setPicked(null), [version.id, tab]);
  if (tab === "premios")
    return (
      <>
        <p className="mb-3 text-read text-ink-2">Os Pokémon que você troca por fichas no Game Corner de Celadon City.</p>
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          {version.premios.map((mon) => (
            <li key={mon.slug}>
              <Link to={"/pokedex/" + mon.slug} className="box flex flex-col items-center px-2 py-3 text-center text-read font-bold hover:bg-bg-2">
                <PokemonSprite slug={mon.slug} size={96} />
                {mon.nome}
                <span className="tnum text-label font-medium text-ink-3">{mon.fichas.toLocaleString("pt-BR") + " fichas"}</span>
              </Link>
            </li>
          ))}
        </ul>
      </>
    );
  if (tab === "trocas")
    return (
      <>
        <p className="mb-3 text-read text-ink-2">Três personagens pedem e entregam Pokémon diferentes.</p>
        <ul className="flex flex-col gap-2">
          {version.trocas.map((trade) => (
            <li key={trade.lugar} className="box flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-read">
              <b className="w-full sm:w-52">{trade.lugar}</b>
              <span className="flex items-center gap-1.5">
                <PokemonSprite slug={trade.da.slug} kind="icon" size={40} />
                {trade.da.nome}
              </span>
              <Icon name="arrow-right" />
              <span className="flex items-center gap-1.5 font-bold">
                <PokemonSprite slug={trade.recebe.slug} kind="icon" size={40} />
                {trade.recebe.nome}
              </span>
            </li>
          ))}
        </ul>
      </>
    );
  const mons = tab === "so" ? version.so : version.faltam;
  const chosen = mons.find((mon) => mon.slug === picked);
  return (
    <>
      <p className="mb-3 text-read text-ink-2">
        {tab === "so"
          ? "Estes " + mons.length + " são selvagens no " + version.nome + " e faltam no " + others.map((other) => other.nome).join(" ou no ") + "."
          : "Estes " + mons.length + " não são selvagens no " + version.nome + ". Dá para conseguir trocando com quem joga outra versão, no chat e em alguns Surtos."}
      </p>
      {[{ title: "Durante a história", list: mons.filter((mon) => !mon.depois) }, { title: "Pós-game, depois da Liga", list: mons.filter((mon) => mon.depois) }].map(({ title, list }) =>
        list.length ? (
          <section key={title} className="mb-4">
            <h3 className="mb-2 text-read font-bold">{title}</h3>
            <WildGrid mons={list} picked={picked} onPick={setPicked} />
          </section>
        ) : null,
      )}
      <p aria-live="polite" className="mt-3 rounded-md bg-bg-2 px-3 py-2.5 text-read">
        {chosen ? (
          <>
            <b>{chosen.nome}</b>
            {(tab === "so" ? " fica em: " : others.length > 1 ? " fica, em outra versão, em: " : " fica, no " + others[0]!.nome + ", em: ") + chosen.lugares.join(", ") + (chosen.depois ? ", só no pós-game. " : ". ")}
            <Link to={"/pokedex/" + chosen.slug} className="font-bold underline">
              Ver na Pokédex
            </Link>
          </>
        ) : (
          "Clique num Pokémon para ver onde ele fica."
        )}
      </p>
    </>
  );
}

const TEAMS = { aqua: "Equipe Aqua", magma: "Equipe Magma" };

function Story({ story }: { story: NonNullable<Version["historia"]> }) {
  const mon = (entry: Mon) => (
    <Link key={entry.slug} to={"/pokedex/" + entry.slug} className="flex items-center gap-1.5 font-bold underline">
      <PokemonSprite slug={entry.slug} kind="icon" size={40} />
      {entry.nome}
    </Link>
  );
  return (
    <dl className="mb-4 grid gap-2 text-read sm:grid-cols-3 [&_dd]:flex [&_dd]:min-h-10 [&_dd]:flex-wrap [&_dd]:items-center [&_dd]:gap-x-3 [&_dt]:text-label [&_dt]:text-ink-3">
      <div className="box px-3 py-2">
        <dt>Equipe vilã</dt>
        <dd className="font-bold">{story.equipes.map((team) => TEAMS[team]).join(" e ")}</dd>
      </div>
      <div className="box px-3 py-2">
        <dt>Lendário da história</dt>
        <dd>{mon(story.lendario)}</dd>
      </div>
      <div className="box px-3 py-2">
        <dt>{"Vaga pelas rotas depois da Liga" + (story.vagam.length > 1 ? ", à sua escolha" : "")}</dt>
        <dd>{story.vagam.map(mon)}</dd>
      </div>
    </dl>
  );
}

/** Pedir a versão ao bot: a resposta chega pelo ao vivo ou, sem ele, pela leitura da página. */
function useChoice(onDone: () => void) {
  const [saving, setSaving] = useState(false);
  const waiting = useRef<string | null>(null);
  const finish = (result: { erro?: string; aviso?: string }) => {
    waiting.current = null;
    setSaving(false);
    toast(result.erro ?? result.aviso ?? "Versão escolhida.", { icon: result.erro ? "ban" : "check" });
    if (!result.erro) onDone();
  };
  useEffect(() => {
    live.start();
    const off = live.on("result", (result) => {
      if (waiting.current && result.id === waiting.current) finish(result);
    });
    return () => {
      off();
      waiting.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const choose = async (id: string): Promise<void> => {
    setSaving(true);
    const reply = await fetchJson("/api/eu/viagem", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ acao: "versao", item: id }) });
    const asked = (reply.body as { pedido?: { id: string } } | null)?.pedido?.id;
    if (!asked) return finish({ erro: (reply.body as { erro?: string } | null)?.erro ?? "Não deu para escolher agora." });
    waiting.current = asked;
    const since = Date.now();
    const poll = async (): Promise<void> => {
      if (waiting.current !== asked) return;
      const state = (await fetchJson(URL)).body as Versions | null;
      if (waiting.current !== asked) return;
      if (state?.resultado?.id === asked) return finish(state.resultado);
      if (Date.now() - since > 45_000) return finish({ erro: "O bot não respondeu. Ele pode estar reiniciando: tente de novo em instantes." });
      window.setTimeout(poll, 2000);
    };
    window.setTimeout(poll, 2000);
  };
  return { saving, choose };
}

export default function Versoes() {
  useTitle("Versões");
  const { data, reload } = useQuery<Versions>(URL);
  const [open, setOpen] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("so");
  const [sure, setSure] = useState(false);
  const { saving, choose } = useChoice(() => {
    setSure(false);
    forget("/api/eu");
    reload();
  });
  if (!data)
    return (
      <Page>
        <HeaderSkeleton />
        <div className="grid gap-4 sm:grid-cols-2">
          <Skeleton variant="rect" className="aspect-3/2 w-full" />
          <Skeleton variant="rect" className="aspect-3/2 w-full" />
        </div>
      </Page>
    );
  const version = data.versoes.find((entry) => entry.id === (open ?? data.sua)) ?? data.versoes[0]!;
  const others = data.versoes.filter((entry) => entry !== version);
  const tabs: { id: Tab; label: string }[] = [
    { id: "so", label: "Só aqui" },
    { id: "faltam", label: "Não aparecem" },
    ...(version.premios.length ? [{ id: "premios" as const, label: "Prêmios" }] : []),
    ...(version.trocas.length ? [{ id: "trocas" as const, label: "Trocas" }] : []),
  ];
  const shown = tabs.some((entry) => entry.id === tab) ? tab : "so";
  const mine = data.versoes.find((entry) => entry.id === data.sua);
  return (
    <Page>
      <PageHeader title={"Versões de " + data.regiao} aside={<CatalogTabs active="versoes" />}>{mine ? "Você joga Pokémon " + mine.nome + ". O mapa e as missões do site seguem a sua versão." : "A mesma aventura, com Pokémon diferentes. Escolha uma para ver o que muda."}</PageHeader>
      <div className={"grid grid-cols-2 gap-2 sm:gap-4 " + (data.versoes.length > 2 ? "sm:grid-cols-3" : "")}>
        {data.versoes.map((entry) => (
          <button key={entry.id} type="button" aria-pressed={entry === version} aria-label={"Pokémon " + entry.nome} onClick={() => (setOpen(entry.id), setSure(false))} className={"win relative min-w-0 overflow-hidden p-0! transition-[filter,translate] " + (entry === version ? "-translate-y-0.5 ring-4 ring-red" : "brightness-60 hover:brightness-90")}>
            <img src={art(entry.id)} alt="" width={240} height={160} className="px block aspect-3/2 h-auto w-full" />
            {entry.id === data.sua ? (
              <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-md bg-red px-2 py-1 text-label font-bold text-white">
                <Icon name="check" className="size-4!" />A sua
              </span>
            ) : null}
          </button>
        ))}
      </div>
      <Window className="mt-4">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <Heading className="mb-0!">{"Pokémon " + version.nome}</Heading>
          <Tabs label="O que muda" items={tabs} value={shown} onChange={setTab} className="max-w-full" />
        </div>
        {version.historia ? <Story story={version.historia} /> : null}
        <Details version={version} others={others} tab={shown} />
        {mine ? null : !data.jogo ? (
          <div className="mt-5 border-t-2 border-line pt-4">
            <ButtonLink href="/tutorial" variant="red" icon="sparkles">
              Começar a jogar
            </ButtonLink>
          </div>
        ) : sure ? (
          <div className="mt-5 border-t-2 border-line pt-4">
            <p className="mb-3 text-read">
              <b>{"Jogar Pokémon " + version.nome + "?"}</b>
              {" Você continua de onde parou, com a mesma equipe, itens e insígnias. A versão vale para o seu save de " + data.regiao + " até o fim e não dá para trocar depois."}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button variant="red" icon={saving ? undefined : "check"} disabled={saving} aria-busy={saving} onClick={() => void choose(version.id)}>
                {saving ? <Spinner size={18} /> : null}
                {"Sim, jogar " + version.nome}
              </Button>
              <Button variant="ink" disabled={saving} onClick={() => setSure(false)}>
                Voltar
              </Button>
            </div>
          </div>
        ) : (
          <div className="mt-5 border-t-2 border-line pt-4">
            <Button variant="red" onClick={() => setSure(true)}>
              {"Quero o " + version.nome}
            </Button>
          </div>
        )}
      </Window>
      <Window className="mt-4">
        <Heading>Como funciona</Heading>
        <dl className="grid gap-x-8 gap-y-4 text-read md:grid-cols-2 [&_dd]:text-ink-2 [&_dt]:font-bold">
          <div>
            <dt>O que muda</dt>
            <dd>{"Os Pokémon do mato, da água e das cavernas" + (version.historia ? ", a história (a equipe vilã, o lendário, o Líder de Sootopolis e o Campeão), quem vaga pelas rotas depois da Liga, três trocas com personagens e alguns itens das rotas." : ", os prêmios do Game Corner, três trocas com personagens e a forma do Deoxys.")}</dd>
          </div>
          <div>
            <dt>O que é igual</dt>
            <dd>{version.historia ? "O mapa, as lojas e os prêmios do Game Corner. A Battle Frontier e o Match Call, que eram só do Emerald, valem nas três." : "A história, o mapa, os Ginásios, a Liga e os itens."}</dd>
          </div>
          <div>
            <dt>E o que falta na sua?</dt>
            <dd>Troque com quem joga outra versão, pegue os selvagens do chat e aproveite os Surtos.</dd>
          </div>
          <div>
            <dt>Dá para jogar com os amigos?</dt>
            <dd>Dá. Batalhas, trocas, eventos e raids juntam todas as versões.</dd>
          </div>
        </dl>
      </Window>
    </Page>
  );
}
