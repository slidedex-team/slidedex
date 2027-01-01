import { useState } from "react";
import { Tag } from "../../components/Badge.js";
import { Button } from "../../components/Button.js";
import { Select } from "../../components/Fields.js";
import { Icon } from "../../components/Icon.js";
import { Loading, Skeleton } from "../../components/Skeleton.js";
import { Heading, Window } from "../../components/Window.js";
import { ago, fmt } from "../../format.js";
import { useNow } from "../../hooks/usePage.js";
import { Link } from "../../router.js";
import { dayTime, Do, Field, TextInput, TIMES, useDesk } from "./act.js";

interface Pause {
  id: string;
  nome: string;
  para: string;
  pausado?: { ate?: number; motivo?: string };
}
interface Home {
  saude: { ping?: number; db?: number; site?: number; active?: number; errors: number; uptime: number; guilds?: number; open?: boolean; ultimoErro?: { em: number; texto: string }; backup?: number; memoria: number; limite: number };
  pausas: Pause[];
  hoenn: boolean;
  fila: number;
  cadastrados: number;
}
type Use = { nome: string; vezes: number };
type Day = { dia: string; pessoas: number };
interface Usage {
  dias: Day[];
  hoje: number;
  media: number;
  diferentes: number;
  conversa: number;
  comandos: Use[];
  botoes: Use[];
  site: Use[];
  nunca: string[];
}

type Light = "bg-green" | "bg-amber" | "bg-red";
const speed = (ms: number | undefined, slow: number): [Light, string] => (ms === undefined ? ["bg-red", "não respondeu"] : [ms > slow ? "bg-amber" : "bg-green", fmt(ms) + " ms"]);
const uptime = (minutes: number) => (minutes < 60 ? minutes + " min" : minutes < 1440 ? Math.floor(minutes / 60) + " h " + (minutes % 60) + " min" : Math.floor(minutes / 1440) + " d " + (Math.floor(minutes / 60) % 24) + " h");

function Row({ light, label, children }: { light: Light; label: string; children: string }) {
  return (
    <div className="flex min-h-9 items-center gap-2.5 border-b-2 border-line py-1 text-read last:border-0">
      <i className={"size-3 shrink-0 rounded-full " + light} aria-hidden="true" />
      <dt className="text-ink-2">{label}</dt>
      <dd className="ml-auto text-right">{children}</dd>
    </div>
  );
}

function Tile({ icon, value, label, to }: { icon: string; value: string; label: string; to?: string }) {
  const inner = (
    <>
      <span className="grid size-11 shrink-0 place-items-center rounded-md bg-bg-2 text-ink-2">
        <Icon name={icon} />
      </span>
      <span className="min-w-0">
        <b className="block pixel-2 tnum">{value}</b>
        <span className="block text-label text-ink-2">{label}</span>
      </span>
    </>
  );
  const className = "box flex gap-3 bg-raised p-3 max-sm:flex-col sm:items-center";
  return to ? (
    <Link to={to} className={className + " lift"}>
      {inner}
    </Link>
  ) : (
    <div className={className}>{inner}</div>
  );
}

const shortDay = (day: string) => day.split("-").slice(1).reverse().join("/");

/** Quantas pessoas usaram o SlideDex por dia; num período longo, cada barra é a média de uma semana. */
function Days({ days }: { days: Day[] }) {
  const weekly = days.length > 31;
  const bars: { key: string; value: number; label: string; tip: string }[] = [];
  for (let end = days.length; end > 0; end -= weekly ? 7 : 1) {
    const part = days.slice(Math.max(0, end - (weekly ? 7 : 1)), end);
    const value = Math.round(part.reduce((sum, day) => sum + day.pessoas, 0) / part.length);
    const first = part[0]!.dia;
    bars.unshift({ key: first, value, label: weekly ? shortDay(first) : first.slice(8), tip: weekly ? "Semana de " + shortDay(first) + ": média de " + value + " por dia" : shortDay(first) + ": " + value + (value === 1 ? " pessoa" : " pessoas") });
  }
  const top = Math.max(1, ...bars.map((bar) => bar.value));
  // no mês inteiro, os números em todas as barras não cabem no celular
  const dense = bars.length > 16;
  return (
    <div className={"grid h-44 auto-cols-fr grid-flow-col items-end " + (dense ? "gap-0.5 sm:gap-1" : "gap-1 sm:gap-1.5")} role="img" aria-label={"Pessoas por " + (weekly ? "semana" : "dia") + ": " + bars.map((bar) => bar.tip).join("; ")}>
      {bars.map((bar, index) => (
        <div key={bar.key} className="flex h-full min-w-0 flex-col items-center justify-end gap-1" data-tip={bar.tip}>
          {dense ? null : <span className="tnum text-label text-ink-2">{bar.value || ""}</span>}
          <span className={"w-full rounded-t-sm border-2 border-b-0 border-frame " + (index === bars.length - 1 ? "bg-red" : "bg-blue")} style={{ height: Math.max(bar.value ? 6 : 2, (bar.value / top) * 110) + "px" }} />
          <span className="tnum h-5 text-label whitespace-nowrap text-ink-3">{dense ? ((bars.length - 1 - index) % 5 ? "" : bar.label) : weekly && index % 2 ? "" : bar.label}</span>
        </div>
      ))}
    </div>
  );
}

const PERIODS = [
  { id: "7", nome: "7 dias" },
  { id: "14", nome: "14 dias" },
  { id: "30", nome: "30 dias" },
  { id: "90", nome: "90 dias" },
];

const KINDS = [
  { id: "comandos", nome: "Comandos" },
  { id: "botoes", nome: "Botões" },
  { id: "site", nome: "Pelo site" },
] as const;

function Uses({ title, uses }: { title: string; uses: Use[] }) {
  const top = Math.max(1, ...uses.map((use) => use.vezes));
  return (
    <div className="min-w-0">
      <Heading level={3}>{title}</Heading>
      {uses.length ? (
        <ul className="flex flex-col gap-2">
          {uses.slice(0, 8).map((use) => (
            <li key={use.nome} className="text-read">
              <span className="flex justify-between gap-3">
                <span className="truncate">{use.nome}</span>
                <span className="tnum text-ink-2">{fmt(use.vezes)}</span>
              </span>
              <span className="meter block">
                <i className="bg-blue" style={{ width: (use.vezes / top) * 100 + "%" }} />
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-read text-ink-2">Nada contado nesse período.</p>
      )}
    </div>
  );
}

/** O .adm uso: quem usou (ao lado da Saúde) e o que mais usaram (embaixo, na largura toda). */
function UsageWindows() {
  const [period, setPeriod] = useState("14");
  const { data, problem } = useDesk<Usage>("uso?dias=" + period);
  const [last, setLast] = useState<Usage>();
  if (data && data !== last) setLast(data);
  const view = data ?? last;
  if (problem) return problem;
  if (!view) return <Skeleton variant="card" className="h-96" />;
  return (
    <>
      <Window aria-busy={!data}>
        <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
          <Heading className="mb-0!">Pessoas por dia</Heading>
          <Select label="Período" value={period} onChange={setPeriod} options={PERIODS} />
        </div>
        <Days days={view.dias} />
        <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-1 border-t-2 border-line pt-3 text-read">
          {([["Hoje", view.hoje], ["Média por dia", view.media], ["Pessoas diferentes", view.diferentes], ["Mensagens", view.conversa]] as const).map(([label, value]) => (
            <div key={label} className="flex flex-wrap justify-between gap-x-3">
              <dt className="text-ink-2">{label}</dt>
              <dd className="tnum">{fmt(value)}</dd>
            </div>
          ))}
        </dl>
      </Window>
      <Window aria-busy={!data} className="lg:col-span-2">
        <Heading>{"Mais usados em " + period + " dias"}</Heading>
        <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
          {KINDS.map(({ id, nome }) => (
            <Uses key={id} title={nome} uses={view[id]} />
          ))}
        </div>
        {view.nunca.length ? <p className="mt-4 text-label break-words text-ink-3">{"Ninguém usou: " + view.nunca.join(", ") + "."}</p> : null}
      </Window>
    </>
  );
}

function PauseCard({ pause, onDone }: { pause: Pause; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [time, setTime] = useState("1h");
  const [reason, setReason] = useState("");
  const done = () => {
    setOpen(false);
    onDone();
  };
  return (
    <li className={"box flex flex-col gap-2 p-3 " + (pause.pausado ? "bg-amber-soft" : "bg-raised")}>
      <div className="flex items-center gap-2">
        <b className="text-read">{pause.nome}</b>
        {pause.pausado ? (
          <Tag color="amber" icon="pause">
            {pause.pausado.ate ? "até " + dayTime(pause.pausado.ate) : "sem prazo"}
          </Tag>
        ) : null}
      </div>
      <p className="flex-1 text-label text-ink-2">{pause.pausado?.motivo ? "Motivo: " + pause.pausado.motivo : "Para " + pause.para + "."}</p>
      {pause.pausado ? (
        <Do order={{ fazer: "voltar", parte: pause.id }} onDone={done} icon="rotate-ccw">
          Voltar
        </Do>
      ) : open ? (
        <>
          <Field label="Por quanto tempo">
            <Select label="Por quanto tempo" value={time} onChange={setTime} options={TIMES} />
          </Field>
          <Field label="Motivo (quem joga vê)">
            <TextInput label="Motivo" value={reason} onChange={setReason} max={200} placeholder="Opcional" />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Button size="s" onClick={() => setOpen(false)}>
              Deixar
            </Button>
            <Do order={{ fazer: "pausar", parte: pause.id, tempo: time, motivo: reason }} onDone={done} variant="red">
              Pausar
            </Do>
          </div>
        </>
      ) : (
        <Button size="s" icon="pause" onClick={() => setOpen(true)}>
          Pausar
        </Button>
      )}
    </li>
  );
}

export function InicioTab() {
  const { data, problem, reload } = useDesk<Home>("inicio");
  const now = useNow();
  if (problem) return problem;
  if (!data)
    return (
      <Loading label="Falando com o bot">
        <div className="mb-4 grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          {[0, 1, 2, 3].map((index) => (
            <Skeleton key={index} variant="card" className="h-[76px]" />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Skeleton variant="card" className="h-80" />
          <Skeleton variant="card" className="h-80" />
        </div>
      </Loading>
    );
  const { saude, pausas } = data;
  return (
    <>
      <div className="mb-4 grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <Tile icon="gamepad-2" value={saude.active === undefined ? "?" : fmt(saude.active)} label="Jogando agora (15 min)" to="/admin?aba=jogadores" />
        <Tile icon="users" value={fmt(data.cadastrados)} label="Com cadastro" to="/admin?aba=jogadores" />
        <Tile icon="hourglass" value={fmt(data.fila)} label="Na waitlist" to="/admin?aba=acesso" />
        <Tile icon={saude.open ? "door-open" : "lock"} value={saude.open ? "Abertas" : "Fechadas"} label={"Portas do jogo. Hoenn " + (data.hoenn ? "liberada" : "trancada")} to="/admin?aba=acesso" />
      </div>
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
        <Window>
          <div className="flex items-start justify-between gap-3">
            <Heading>Saúde</Heading>
            <Button size="xs" icon="refresh-cw" onClick={reload}>
              Medir
            </Button>
          </div>
          <dl>
            <Row light="bg-green" label="Bot">
              {"ligado há " + uptime(saude.uptime) + (saude.guilds === undefined ? "" : ", " + saude.guilds + (saude.guilds === 1 ? " servidor" : " servidores"))}
            </Row>
            <Row light={speed(saude.ping, 400)[0]} label="Discord">
              {speed(saude.ping, 400)[1]}
            </Row>
            <Row light={speed(saude.db, 500)[0]} label="Banco">
              {speed(saude.db, 500)[1]}
            </Row>
            <Row light={speed(saude.site, 2000)[0]} label="Site">
              {speed(saude.site, 2000)[1]}
            </Row>
            <Row light={saude.memoria > saude.limite * 0.9 ? "bg-red" : saude.memoria > saude.limite * 0.75 ? "bg-amber" : "bg-green"} label="Memória">
              {fmt(Math.round(saude.memoria)) + " de " + fmt(saude.limite) + " MB"}
            </Row>
            <Row light={saude.errors ? "bg-amber" : "bg-green"} label="Erros na última hora">
              {fmt(saude.errors)}
            </Row>
          </dl>
          {saude.ultimoErro ? <p className="mt-2 rounded-md bg-bg-2 p-2.5 text-label break-words text-ink-2">{ago(saude.ultimoErro.em, now) + ": " + saude.ultimoErro.texto}</p> : null}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <span className="text-label text-ink-2">{saude.backup ? "Último backup " + ago(saude.backup, now) + "." : "Nenhum backup guardado."}</span>
            <Do order={{ fazer: "backup" }} onDone={reload} icon="copy">
              Fazer backup
            </Do>
          </div>
        </Window>
        <UsageWindows />
      </div>
      <Window className="mt-4">
        <Heading>Pausar uma parte</Heading>
        <p className="mb-4 text-read text-ink-2">Para arrumar algo sem fechar o jogo inteiro. Quem tenta usar vê o motivo e até quando.</p>
        <ul className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {pausas.map((pause) => (
            <PauseCard key={pause.id} pause={pause} onDone={reload} />
          ))}
        </ul>
      </Window>
    </>
  );
}
