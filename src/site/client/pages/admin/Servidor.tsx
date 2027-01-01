import { useMemo, useState, type ReactNode } from "react";
import { Tag } from "../../components/Badge.js";
import { Select, Toggle } from "../../components/Fields.js";
import { Loading, Skeleton } from "../../components/Skeleton.js";
import { Heading, Window } from "../../components/Window.js";
import { ago } from "../../format.js";
import { useNow } from "../../hooks/usePage.js";
import { Link, navigate } from "../../router.js";
import { Avatar, Chosen, dayTime, Do, Field, personPath, PersonPicker, Picker, TextInput, TIMES, useDesk, type Option } from "./act.js";

interface Channel {
  id: string;
  nome: string;
  grupo?: string;
  anuncios?: true;
}
interface Who {
  id: string;
  nome: string;
  avatar?: string;
}
export interface ServerView {
  servidores: { id: string; nome: string }[];
  id: string;
  canais: Channel[];
  escolhidos: { tipo: "jogo" | "aparicoes" | "avisos"; canal: string; sumiu?: true; falta: string[] }[];
  erros: { canal: string; fora: boolean };
  oak: boolean;
  teaser: boolean;
  banidos: (Who & { global: boolean; ate?: number; motivo?: string })[];
  totalBanidos: number;
  fechados: { lugar: string; nome: string; global: boolean; para?: Who; ate?: number; motivo?: string }[];
  lugares: { id: string; nome: string }[];
  registro: { em: number; quem: string; texto: string }[];
}

const KIND: Record<ServerView["escolhidos"][number]["tipo"], [string, string]> = {
  jogo: ["Jogo", "Onde nascem os tópicos de jogo. Com ele, o bot só fala nos canais do SlideDex."],
  aparicoes: ["Aparições", "Os avisos das aparições e das raids. Sem ele, saem no canal de avisos."],
  avisos: ["Avisos", "Capturas raras, insígnias e campeões, sem marcar ninguém."],
};

/** Os canais de um servidor para escolher, com a categoria na frente do nome. */
export const channelOptions = (channels: Channel[], none: string) => [{ id: "", nome: none }, ...channels.map((channel) => ({ id: channel.id, nome: (channel.grupo ? channel.grupo + " / " : "") + "#" + channel.nome }))];

const until = (ate?: number) => (ate ? "até " + dayTime(ate) : "sem prazo");

/** Um canal para escolher: o botão de salvar só aparece quando a escolha mudou. */
function ChannelRow({ title, hint, value, options, order, warn, onDone }: { title: string; hint: string; value: string; options: { id: string; nome: string }[]; order: (canal: string) => { fazer: string } & Record<string, unknown>; warn?: string; onDone: () => void }) {
  const [picked, setPicked] = useState(value);
  return (
    <li className="border-b-2 border-line py-3 first:pt-0 last:border-0 last:pb-0">
      <Field label={title}>
        <div className="flex flex-wrap items-center gap-2">
          <Select label={title} className="min-w-0 flex-1 basis-56" value={picked} onChange={setPicked} options={options} />
          {picked !== value ? (
            <Do order={order(picked)} onDone={onDone} variant="red" size="m" icon="check">
              Salvar
            </Do>
          ) : null}
        </div>
      </Field>
      <p className={"mt-1.5 text-label " + (warn ? "font-bold text-red" : "text-ink-3")}>{warn ?? hint}</p>
    </li>
  );
}

function Channels({ view, onDone }: { view: ServerView; onDone: () => void }) {
  // só os de texto comum viram canal de jogo, aparições e avisos
  const plain = channelOptions(view.canais.filter((channel) => !channel.anuncios), "Nenhum");
  return (
    <Window>
      <Heading>Canais</Heading>
      <ul>
        {view.escolhidos.map(({ tipo, canal, sumiu, falta }) => (
          <ChannelRow
            key={tipo + canal}
            title={KIND[tipo][0]}
            hint={KIND[tipo][1]}
            value={canal}
            options={plain}
            order={(picked) => ({ fazer: "canal", servidor: view.id, tipo, canal: picked })}
            {...(sumiu ? { warn: "O canal escolhido foi apagado. Escolha outro." } : falta.length ? { warn: "Falta ao bot nesse canal: " + falta.join(", ") + "." } : {})}
            onDone={onDone}
          />
        ))}
        <ChannelRow key={"erros" + view.erros.canal} title="Erros do bot" hint={view.erros.fora ? "Hoje eles vão para um canal de outro servidor." : "Os avisos e erros do bot, juntos a cada 15 segundos. Vale um canal só."} value={view.erros.canal} options={channelOptions(view.canais, view.erros.fora ? "Em outro servidor" : "Nenhum")} order={(canal) => ({ fazer: "erros", servidor: view.id, canal })} onDone={onDone} />
      </ul>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t-2 border-line pt-4">
        <div className="min-w-0 flex-1 basis-56 text-read">
          <b>Prof. Oak</b>
          <p className="text-label text-ink-2">{view.oak ? "Responde perguntas com o .oak." : "Não responde perguntas neste servidor."}</p>
        </div>
        <Do order={{ fazer: "oak", servidor: view.id, ligar: !view.oak }} onDone={onDone}>
          {view.oak ? "Desligar" : "Ligar"}
        </Do>
      </div>
    </Window>
  );
}

function WhoRow({ who, tags, detail, children }: { who: Who; tags?: ReactNode; detail: string; children: ReactNode }) {
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b-2 border-line py-2.5 text-read last:border-0">
      <Avatar src={who.avatar} />
      <Link to={personPath(who.id)} className="min-w-0 flex-1 basis-40 hover:underline">
        <span className="flex flex-wrap items-center gap-2">
          <b className="truncate">{who.nome}</b>
          {tags}
        </span>
        <span className="block text-label break-words text-ink-3">{detail}</span>
      </Link>
      {children}
    </li>
  );
}

const ALL = <Tag color="amber">Em todos os servidores</Tag>;

function Bans({ view, name, onDone }: { view: ServerView; name: string; onDone: () => void }) {
  const [who, setWho] = useState<Option>();
  const [time, setTime] = useState("1d");
  const [reason, setReason] = useState("");
  const [everywhere, setEverywhere] = useState(false);
  const done = () => {
    setWho(undefined);
    setReason("");
    onDone();
  };
  return (
    <Window>
      <Heading>{"Banidos (" + view.totalBanidos + ")"}</Heading>
      {view.banidos.length ? (
        <ul className="mb-4">
          {view.banidos.map((ban) => (
            <WhoRow key={ban.id + ban.global} who={ban} tags={ban.global ? ALL : null} detail={until(ban.ate) + (ban.motivo ? " · " + ban.motivo : "")}>
              <Do order={{ fazer: "desbanir", id: ban.id, ...(ban.global ? {} : { servidor: view.id }) }} onDone={onDone}>
                Tirar o ban
              </Do>
            </WhoRow>
          ))}
        </ul>
      ) : (
        <p className="mb-4 text-read text-ink-2">Ninguém está banido aqui.</p>
      )}
      <div className="flex flex-col gap-3 border-t-2 border-line pt-4">
        <Field label="Banir alguém">{who ? <Chosen option={who} onClear={() => setWho(undefined)} /> : <PersonPicker onPick={setWho} />}</Field>
        {who ? (
          <>
            <Field label="Por quanto tempo">
              <Select label="Por quanto tempo" value={time} onChange={setTime} options={TIMES} />
            </Field>
            <Field label="Motivo (a pessoa vê)">
              <TextInput label="Motivo" value={reason} onChange={setReason} max={300} placeholder="Opcional" />
            </Field>
            <Toggle checked={everywhere} onChange={setEverywhere}>
              Em todos os servidores e no site
            </Toggle>
            <Do order={{ fazer: "banir", id: who.id, tempo: time, motivo: reason, ...(everywhere ? {} : { servidor: view.id }) }} onDone={done} variant="red" size="m" icon="ban">
              {everywhere ? "Banir de tudo" : "Banir de " + name}
            </Do>
          </>
        ) : null}
      </div>
    </Window>
  );
}

function Places({ view, onDone }: { view: ServerView; onDone: () => void }) {
  const [place, setPlace] = useState<Option>();
  const [who, setWho] = useState<Option>();
  const [time, setTime] = useState("1h");
  const [reason, setReason] = useState("");
  const [everywhere, setEverywhere] = useState(false);
  const options = useMemo(() => view.lugares.map(({ id, nome }) => ({ id, nome })), [view.lugares]);
  const done = () => {
    setPlace(undefined);
    setWho(undefined);
    setReason("");
    setEverywhere(false);
    onDone();
  };
  return (
    <Window>
      <Heading>Lugares fechados</Heading>
      {view.fechados.length ? (
        <ul className="mb-4">
          {view.fechados.map((lock) => (
            <li key={lock.lugar + (lock.para?.id ?? "") + lock.global} className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b-2 border-line py-2.5 text-read last:border-0">
              <span className="min-w-0 flex-1 basis-40">
                <span className="flex flex-wrap items-center gap-2">
                  <b>{lock.nome}</b>
                  {lock.para ? <Tag icon="user-round">{"Só para " + lock.para.nome}</Tag> : lock.global ? ALL : null}
                </span>
                <span className="block text-label break-words text-ink-3">{until(lock.ate) + (lock.motivo ? " · " + lock.motivo : "")}</span>
              </span>
              <Do order={{ fazer: "abrir", servidor: view.id, lugar: lock.lugar, ...(lock.para ? { id: lock.para.id } : {}), ...(lock.global ? { global: true } : {}) }} onDone={onDone} icon="door-open">
                Abrir
              </Do>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mb-4 text-read text-ink-2">Todos os lugares estão abertos.</p>
      )}
      <div className="flex flex-col gap-3 border-t-2 border-line pt-4">
        <Field label="Fechar um lugar">{place ? <Chosen option={place} onClear={() => setPlace(undefined)} /> : <Picker options={options} onPick={setPlace} placeholder="Pokémon Tower, Route 5" />}</Field>
        {place ? (
          <>
            <Field label="Para quem (vazio: todo mundo)">{who ? <Chosen option={who} onClear={() => setWho(undefined)} /> : <PersonPicker onPick={setWho} />}</Field>
            <Field label="Por quanto tempo">
              <Select label="Por quanto tempo" value={time} onChange={setTime} options={TIMES} />
            </Field>
            <Field label="Motivo (quem tentar entrar vê)">
              <TextInput label="Motivo" value={reason} onChange={setReason} max={300} placeholder="Opcional" />
            </Field>
            {who ? null : (
              <Toggle checked={everywhere} onChange={setEverywhere}>
                Em todos os servidores
              </Toggle>
            )}
            <Do order={{ fazer: "fechar", servidor: view.id, lugar: place.id, tempo: time, motivo: reason, ...(who ? { id: who.id } : everywhere ? { global: true } : {}) }} onDone={done} variant="red" size="m" icon="lock">
              {who ? "Barrar " + who.nome : "Fechar"}
            </Do>
          </>
        ) : null}
      </div>
    </Window>
  );
}

function Log({ entries }: { entries: ServerView["registro"] }) {
  const now = useNow();
  return (
    <Window>
      <Heading>Registro da moderação</Heading>
      {entries.length ? (
        <ul className="-mr-2 max-h-96 overflow-y-auto pr-2">
          {entries.map((entry) => (
            <li key={entry.em + entry.texto} className="border-b-2 border-line py-2 text-read last:border-0">
              <span className="block break-words">
                <b>{entry.quem}</b> {entry.texto}
              </span>
              <span className="text-label text-ink-3">{ago(entry.em, now)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-read text-ink-2">Nenhuma ação nos últimos 90 dias.</p>
      )}
    </Window>
  );
}

export function ServidorTab({ id }: { id: string }) {
  const { data, problem, reload } = useDesk<ServerView>("servidor" + (id ? "?id=" + encodeURIComponent(id) : ""));
  if (problem) return problem;
  if (!data)
    return (
      <Loading label="Abrindo o servidor">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Skeleton variant="card" className="h-96" />
          <Skeleton variant="card" className="h-96" />
        </div>
      </Loading>
    );
  const name = data.servidores.find((guild) => guild.id === data.id)?.nome ?? "este servidor";
  return (
    <>
      {data.servidores.length > 1 ? (
        <Field label="Servidor" className="mb-4 max-w-md">
          <Select label="Servidor" value={data.id} onChange={(value) => navigate("/admin?aba=servidor&id=" + value)} options={data.servidores} />
        </Field>
      ) : null}
      <div key={data.id} className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-4 max-lg:contents">
          <Channels view={data} onDone={reload} />
          <div className="max-lg:order-last">
            <Log entries={data.registro} />
          </div>
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <Bans view={data} name={name} onDone={reload} />
          <Places view={data} onDone={reload} />
        </div>
      </div>
    </>
  );
}

/** O anúncio do lançamento num canal (some depois do dia 10). */
export function Teaser() {
  const [guild, setGuild] = useState("");
  const [channel, setChannel] = useState("");
  const { data, problem } = useDesk<ServerView>("servidor" + (guild ? "?id=" + guild : ""));
  const [last, setLast] = useState<ServerView>();
  if (data && data !== last) setLast(data);
  const view = data ?? last;
  if (problem) return problem;
  if (!view) return <Skeleton variant="card" className="h-64" />;
  if (!view.teaser) return null;
  return (
    <Window>
      <Heading>Teaser do lançamento</Heading>
      <p className="mb-3 text-read text-ink-2">O trailer e o botão da waitlist, com o total que atualiza sozinho. Antes de sair, você vê onde vai e quem é mencionado.</p>
      <div className="flex flex-col gap-3">
        <Field label="Servidor">
          <Select label="Servidor do teaser" value={view.id} onChange={(value) => (setGuild(value), setChannel(""))} options={view.servidores} />
        </Field>
        <Field label="Canal">
          <Select label="Canal do teaser" value={channel} onChange={setChannel} options={channelOptions(view.canais, "Escolha o canal")} />
        </Field>
        <Do order={{ fazer: "teaser", servidor: view.id, canal: channel }} disabled={!channel || !data} variant="red" size="m" icon="clapperboard" onDone={() => setChannel("")}>
          Mandar o teaser
        </Do>
      </div>
    </Window>
  );
}
