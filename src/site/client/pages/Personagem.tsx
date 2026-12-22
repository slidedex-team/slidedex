import { useEffect, useMemo, useRef, useState } from "react";
import { distinctColors } from "../../../modules/look/palette.js";
import { boot } from "../boot.js";
import { Button, ButtonLink } from "../components/Button.js";
import { EmptyState } from "../components/EmptyState.js";
import { HeaderSkeleton, Loading, Skeleton, Spinner } from "../components/Skeleton.js";
import { Icon } from "../components/Icon.js";
import { Tabs } from "../components/Tabs.js";
import { toast } from "../components/Toasts.js";
import { Heading, Page, PageHeader, Window } from "../components/Window.js";
import { useMe } from "../hooks/useMe.js";
import { useTitle } from "../hooks/usePage.js";
import { fetchJson, forget, useQuery } from "../hooks/useQuery.js";
import * as live from "../live.js";
import { Link } from "../router.js";
import { navBox } from "./Pokemon.js";

/** GET /api/eu/visual: as opções do visual (na ordem do código curto) e o visual de quem entrou. O código do Red tem "r" na frente. */
interface Piece {
  id: string;
  nome: string;
  cores?: Record<string, string>;
}
interface Color {
  id: string;
  nome: string;
  cor: string;
}
interface LookData {
  logado: boolean;
  jogo?: boolean;
  menina: boolean;
  visual: string;
  padrao: string;
  /** o começo do código ("r" no Red) */
  prefixo?: string;
  pecas: { parte: string; nome: string; itens: Piece[] }[];
  cores: { parte: string; nome: string; itens: Color[] }[];
  bot?: boolean;
  /** o visual do outro gênero, aberto só para experimentar (não salva) */
  teste?: boolean;
  pedido?: { id: string } | null;
  resultado?: { id: string; erro?: string; aviso?: string } | null;
}

type Look = { pecas: Record<string, string>; cores: Record<string, string> };

/** Onde cada miniatura olha na foto de 64×64 (tamanho da foto e deslocamento, em px da miniatura de 72). */
const THUMB: Record<string, { backgroundSize: string; backgroundPosition: string }> = {
  roupa: { backgroundSize: "86px 86px", backgroundPosition: "-7px -12px" },
  cabelo: { backgroundSize: "150px 150px", backgroundPosition: "-39px -8px" },
  chapeu: { backgroundSize: "150px 150px", backgroundPosition: "-39px -6px" },
  sapato: { backgroundSize: "140px 140px", backgroundPosition: "-34px -66px" },
};

const version = () => (boot.config.look ? "?v=" + boot.config.look : "");
const whoOf = (code: string) => (code.startsWith("r") ? "red" : "leaf");
const photoOf = (code: string) => "/img/foto/" + whoOf(code) + "-frente-" + code + ".png" + version();
/** O boneco do mapa andando (a tira da caminhada, como no mapa do site). */
const walkOf = (code: string, side: string) => "/img/personagem/" + whoOf(code) + "-" + code + "-" + side + "-andando.png" + version();
const SIDES: [string, string][] = [
  ["down", "de frente"],
  ["up", "de costas"],
  ["left", "para a esquerda"],
  ["right", "para a direita"],
];

function codec(info: LookData) {
  const prefix = info.prefixo ?? "";
  const decode = (full: string): Look => {
    const code = full.slice(prefix.length);
    const pecas: Record<string, string> = {};
    const cores: Record<string, string> = {};
    info.pecas.forEach((part, index) => (pecas[part.parte] = (part.itens[parseInt(code[index] ?? "0", 36)] ?? part.itens[0]!).id));
    info.cores.forEach((part, index) => (cores[part.parte] = (part.itens[parseInt(code[info.pecas.length + index] ?? "0", 36)] ?? part.itens[0]!).id));
    return { pecas, cores };
  };
  const encode = (look: Look) =>
    prefix +
    info.pecas.map((part) => Math.max(0, part.itens.findIndex((item) => item.id === look.pecas[part.parte])).toString(36)).join("") +
    info.cores.map((part) => Math.max(0, part.itens.findIndex((item) => item.id === look.cores[part.parte])).toString(36)).join("");
  return { decode, encode };
}

/** Vestir a peça traz as cores em que ela foi desenhada (dá para trocar depois). */
const wear = (look: Look, part: string, item: Piece): Look => ({ pecas: { ...look.pecas, [part]: item.id }, cores: { ...look.cores, ...(item.cores ?? {}) } });

function Editor({ info, own, onOwn }: { info: LookData; own: string; onOwn: () => void }) {
  const { decode, encode } = useMemo(() => codec(info), [info]);
  const canSave = Boolean(info.logado && info.jogo && !info.teste);
  const [saved, setSaved] = useState(info.visual);
  const [look, setLook] = useState(() => decode(info.visual));
  const [tab, setTab] = useState(info.pecas[0]?.parte ?? "");
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("");
  const waiting = useRef<{ id: string; since: number; code: string } | null>(null);
  const code = encode(look);
  const changed = code !== saved;

  useEffect(() => {
    live.start();
    const off = live.on("result", (result) => {
      if (waiting.current && result.id === waiting.current.id) finish(result, waiting.current.code);
    });
    return () => {
      off();
      waiting.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function finish(result: { erro?: string; aviso?: string }, done: string): void {
    waiting.current = null;
    setSaving(false);
    if (result.erro) {
      setStatus(result.erro);
      toast(result.erro, { icon: "ban" });
      return;
    }
    setSaved(done);
    forget("/api/eu/visual");
    setStatus(result.aviso ?? "Visual salvo.");
    toast(result.aviso ?? "Visual salvo.", { img: photoOf(done) });
  }

  async function submit(): Promise<void> {
    const done = code;
    setSaving(true);
    setStatus("Salvando… o bot está guardando o visual no seu jogo.");
    const reply = await fetchJson("/api/eu/visual", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ visual: done }) });
    const pedido = (reply.body as { pedido?: { id: string } } | null)?.pedido;
    if (!pedido) return finish({ erro: (reply.body as { erro?: string } | null)?.erro ?? "Não deu para salvar agora." }, done);
    const mine = { id: pedido.id, since: Date.now(), code: done };
    waiting.current = mine;
    // a resposta do bot chega pelo ao vivo; sem ele, o site pergunta de tempos em tempos
    const poll = async (): Promise<void> => {
      if (waiting.current !== mine) return;
      const state = (await fetchJson("/api/eu/visual")).body as LookData | null;
      if (waiting.current !== mine) return;
      if (state?.resultado?.id === mine.id) return finish(state.resultado, done);
      if (Date.now() - mine.since > 45_000) return finish({ erro: "O bot não respondeu. Ele pode estar reiniciando: tente de novo em instantes." }, done);
      window.setTimeout(poll, 2000);
    };
    window.setTimeout(poll, 2000);
  }

  /** A cor da fileira em que a peça vestida foi desenhada. */
  const drawn = (color: string) => info.pecas.map((entry) => entry.itens.find((item) => item.id === look.pecas[entry.parte])?.cores?.[color]);
  const part = info.pecas.find((entry) => entry.parte === tab);
  const shownStatus = saving || !canSave ? status : status && !changed ? status : changed ? "Alterações ainda não salvas." : "Este é o visual salvo.";
  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
      <Window aria-label="Prévia" className="flex flex-col gap-3.5 lg:sticky lg:top-[calc(var(--head)+16px)]">
        <div className="box mx-auto grid aspect-square w-full max-w-64 place-items-center bg-bg-2 lg:max-w-none">
          <img className="px size-[min(100%,256px)]" src={photoOf(code)} alt={info.menina ? "Foto de treinadora da Leaf com o visual escolhido" : "Foto de treinador do Red com o visual escolhido"} width={256} height={256} />
        </div>
        <div className="flex justify-center gap-3 rounded-lg bg-bg-2 px-2 py-2.5 sm:gap-4" data-tip="O boneco do mapa">
          {SIDES.map(([side, label]) => (
            <span key={side} className="look-walk" role="img" aria-label={"O boneco do mapa andando " + label} style={{ backgroundImage: 'url("' + walkOf(code, side) + '")' }} />
          ))}
        </div>
        {info.pecas.length ? <p className="text-center text-read text-ink-2">{info.pecas.map((entry) => entry.nome + ": " + (entry.itens.find((item) => item.id === look.pecas[entry.parte])?.nome ?? "")).join(" · ")}</p> : null}
        <div className="flex flex-wrap gap-2 [&>*]:flex-1">
          {info.teste ? (
            <Button variant="ink" icon="chevron-left" onClick={onOwn}>
              {"Voltar para " + own}
            </Button>
          ) : canSave ? (
            <Button variant="red" icon={saving ? undefined : "check"} disabled={!changed || saving} onClick={() => void submit()} aria-busy={saving}>
              {saving ? <Spinner size={18} /> : null}
              {saving ? "Salvando" : "Salvar"}
            </Button>
          ) : info.logado ? (
            <ButtonLink href="/comandos" variant="ink" icon="sparkles">
              Começar a jogar
            </ButtonLink>
          ) : (
            <ButtonLink href="/entrar" variant="ink" icon="log-in">
              Entrar para salvar
            </ButtonLink>
          )}
          {canSave ? (
            <Button icon="rotate-ccw" disabled={!changed || saving} onClick={() => setLook(decode(saved))}>
              Voltar ao meu salvo
            </Button>
          ) : null}
          <Button icon="rotate-ccw" disabled={code === info.padrao || saving} onClick={() => setLook(decode(info.padrao))}>
            Voltar ao padrão
          </Button>
        </div>
        {shownStatus ? (
          <p className="text-center text-read font-semibold text-ink-2" role="status" aria-live="polite">
            {shownStatus}
          </p>
        ) : null}
        {info.teste ? (
          <p className="rounded-lg bg-amber-soft px-3.5 py-2.5 text-read text-amber-ink">
            {"Modo de teste: dá para montar o visual " + (info.menina ? "da Leaf" : "do Red") + " e ver como fica, mas ele não é salvo. No seu jogo vale só o visual " + (own === "Leaf" ? "da Leaf" : "do Red") + ", que é o do seu gênero."}
          </p>
        ) : !canSave ? (
          <p className="rounded-lg bg-amber-soft px-3.5 py-2.5 text-read text-amber-ink">
            {info.logado ? "Você ainda não começou o jogo no Discord. Dá para experimentar o visual aqui; para salvar, use .cadastro no Discord." : "Dá para experimentar à vontade. Para salvar, entre com o Discord."}
          </p>
        ) : info.bot === false ? (
          <p className="rounded-lg bg-amber-soft px-3.5 py-2.5 text-read text-amber-ink">O bot não está respondendo agora: dá para montar o visual, mas ele só salva quando o bot voltar.</p>
        ) : null}
      </Window>
      <div className="grid min-w-0 gap-4">
        {part ? (
        <Window aria-label="Vestimenta">
          <Heading>Vestimenta</Heading>
          <Tabs label="Vestimenta" className="mb-4" value={tab} onChange={setTab} items={info.pecas.map((entry) => ({ id: entry.parte, label: entry.nome }))} />
          <div role="tabpanel" aria-label={part.nome} className="grid grid-cols-[repeat(auto-fill,minmax(88px,1fr))] gap-2">
            {part.itens.map((item) => {
              const chosen = look.pecas[part.parte] === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  data-tip={item.nome}
                  aria-pressed={chosen}
                  onClick={() => setLook(wear(look, part.parte, item))}
                  className="flex flex-col items-center gap-1.5 rounded-lg border-2 border-transparent p-1.5 hover:bg-bg-2 aria-pressed:border-frame aria-pressed:bg-bg-2 aria-pressed:shadow-box"
                >
                  <span className="block size-18 rounded-md bg-bg bg-no-repeat [image-rendering:pixelated]" style={{ backgroundImage: "url(" + photoOf(encode(wear(look, part.parte, item))) + ")", ...THUMB[part.parte] }} />
                  <span className="line-clamp-2 text-center text-label leading-tight font-semibold">{item.nome}</span>
                </button>
              );
            })}
          </div>
        </Window>
        ) : null}
        <Window aria-label="Cores">
          <Heading>Cores</Heading>
          <div className="grid gap-3.5">
            {info.cores.map((entry) => (
              <div key={entry.parte} role="group" aria-label={"Cor: " + entry.nome} className="grid grid-cols-1 gap-2 sm:grid-cols-[8rem_minmax(0,1fr)] sm:items-center">
                <span className="text-read font-bold text-ink-2">{entry.nome}</span>
                <div className="flex flex-wrap gap-2">
                  {distinctColors(entry.itens, [look.cores[entry.parte], ...drawn(entry.parte)]).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      data-tip={item.nome}
                      aria-label={entry.nome + ": " + item.nome}
                      aria-pressed={look.cores[entry.parte] === item.id}
                      onClick={() => setLook({ ...look, cores: { ...look.cores, [entry.parte]: item.id } })}
                      className="look-swatch"
                      style={{ ["--c" as string]: item.cor }}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </Window>
      </div>
    </div>
  );
}

/** A tela Personagem: a foto de frente ao vivo, as peças (só a Leaf), as cores, Salvar, Voltar ao meu salvo e Voltar ao padrão. */
export default function Personagem() {
  useTitle("Personagem");
  const me = useMe();
  const base = useQuery<LookData>("/api/eu/visual");
  const own = base.data?.pecas ? (base.data.menina ? "leaf" : "red") : null;
  const [gender, setGender] = useState<"leaf" | "red" | null>(null);
  const other = gender && own && gender !== own ? gender : null;
  const alt = useQuery<LookData>(other ? "/api/eu/visual?genero=" + other : null);
  const { data, error } = other ? alt : base;
  const shown = other ?? own;
  const profile = me?.perfil ? "/perfil/" + encodeURIComponent(me.perfil) : "/";
  const back = (
    <p className="pt-5 md:pt-8">
      <Link to={profile} className={navBox}>
        <Icon name="chevron-left" />
        <span>{me?.perfil ? "Perfil" : "Início"}</span>
      </Link>
    </p>
  );
  if (error) return <Page>{back}<EmptyState title="Personagem">Não deu para abrir a personalização agora. Tente de novo em instantes.</EmptyState></Page>;
  if (!data?.pecas)
    return (
      <Page>
        {back}
        <HeaderSkeleton title="Personagem" />
        <Loading className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
          <Skeleton variant="card" className="h-[560px]" />
          <div className="grid gap-4">
            <Skeleton variant="card" className="h-[360px]" />
            <Skeleton variant="card" className="h-[280px]" />
          </div>
        </Loading>
      </Page>
    );
  return (
    <Page>
      {back}
      <PageHeader title="Personagem">
        {data.teste ? "Modo de teste: experimente o visual " + (data.menina ? "da Leaf" : "do Red") + " à vontade. Ele não é salvo; no seu jogo vale só o visual do seu gênero." : data.menina ? "Monte a sua treinadora." : "Monte o seu treinador."} A foto aparece no Cartão de Treinador, nas batalhas entre jogadores, no Hall da Fama e no site; o boneco aparece no mapa do jogo e no mapa do site.
      </PageHeader>
      {own ? (
        <Tabs
          label="Gênero"
          className="mb-4"
          value={shown}
          onChange={(id) => setGender(id)}
          items={[
            { id: "leaf" as const, label: "Leaf" + (own === "leaf" && base.data?.jogo ? " (o seu)" : "") },
            { id: "red" as const, label: "Red" + (own === "red" && base.data?.jogo ? " (o seu)" : "") },
          ]}
        />
      ) : null}
      <Editor key={shown ?? "eu"} info={data} own={own === "red" ? "Red" : "Leaf"} onOwn={() => setGender(null)} />
    </Page>
  );
}
