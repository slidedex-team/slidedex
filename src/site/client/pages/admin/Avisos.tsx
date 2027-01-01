import { useEffect, useState, type ReactNode } from "react";
import { Button } from "../../components/Button.js";
import { Select } from "../../components/Fields.js";
import { Icon } from "../../components/Icon.js";
import { Skeleton } from "../../components/Skeleton.js";
import { ItemIcon } from "../../components/Sprites.js";
import { Tabs } from "../../components/Tabs.js";
import { Heading, Window } from "../../components/Window.js";
import { ago, fmt } from "../../format.js";
import { useNow } from "../../hooks/usePage.js";
import { useQuery } from "../../hooks/useQuery.js";
import { Do, Field, PersonPicker, Picker, TextInput, useDesk, useItems, type Person } from "./act.js";
import { Teaser } from "./Servidor.js";

interface News {
  servidores: number;
  sem: number;
  limite: number;
  ultimo?: { texto: string; em: number; canais: number };
}

/** O negrito, o itálico e o código do Discord dentro de uma linha. */
function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/).map((part, index) => (part.startsWith("**") && part.length > 4 ? <b key={index}>{part.slice(2, -2)}</b> : part.startsWith("*") && part.length > 2 ? <em key={index}>{part.slice(1, -1)}</em> : part.startsWith("`") && part.length > 2 ? <code key={index} className="rounded bg-black/30 px-1">{part.slice(1, -1)}</code> : part));
}

/** Como o aviso aparece no Discord: a caixa do bot com o título fixo e o texto. */
function Preview({ text }: { text: string }) {
  return (
    <div className="no-shade rounded-lg bg-[#313338] p-3 text-read break-words text-[#dbdee1]" aria-label="Como fica no Discord">
      <div className="rounded-md border-l-4 border-l-[#d83820] bg-[#2b2d31] p-3">
        <p className="mb-1.5 flex items-center gap-2 font-bold text-white">
          <img className="px" src="/img/emoji/e_1f4e2.png" alt="" width={24} height={24} />
          Aviso do SlideDex
        </p>
        {text.trim() ? (
          text.trim().split("\n").map((line, index) => {
            const title = /^#{1,3} /.exec(line);
            if (title) return <p key={index} className="mt-1 font-bold text-white">{inline(line.slice(title[0].length))}</p>;
            if (line.startsWith("-# ")) return <p key={index} className="text-label text-[#949ba4]">{inline(line.slice(3))}</p>;
            if (/^[-*] /.test(line)) return <p key={index} className="pl-3">{"• "}{inline(line.slice(2))}</p>;
            return <p key={index} className="min-h-[1em]">{inline(line)}</p>;
          })
        ) : (
          <p className="text-[#949ba4]">O seu texto aparece aqui.</p>
        )}
      </div>
    </div>
  );
}

function Notice() {
  const { data, problem, reload } = useDesk<News>("avisos");
  const [text, setText] = useState("");
  const [fixing, setFixing] = useState(false);
  const now = useNow();
  if (problem) return problem;
  if (!data) return <Skeleton variant="card" className="h-96" />;
  const servers = (count: number) => count + (count === 1 ? " servidor" : " servidores");
  const last = data.ultimo;
  const done = () => {
    setText("");
    setFixing(false);
    reload();
  };
  return (
    <Window>
      <Heading>{fixing ? "Corrigir o último aviso" : "Avisar os servidores"}</Heading>
      <p className="mb-3 text-read text-ink-2">
        {data.servidores ? "Sai no canal de avisos de " + servers(data.servidores) + ", sem marcar ninguém." : "Nenhum servidor escolheu um canal de avisos."}
        {data.sem ? " " + servers(data.sem) + (data.sem === 1 ? " não escolheu" : " não escolheram") + " um canal (aba Servidor)." : ""}
      </p>
      <label className="input mb-1 py-2">
        <textarea rows={6} value={text} maxLength={data.limite} aria-label="Texto do aviso" placeholder="Escreva o aviso" onChange={(event) => setText(event.target.value)} />
      </label>
      <p className="tnum mb-3 text-right text-label text-ink-3">{fmt(text.length) + " de " + fmt(data.limite)}</p>
      <Preview text={text} />
      <div className="mt-4 flex flex-wrap gap-2">
        {fixing ? (
          <>
            <Do order={{ fazer: "corrigir", texto: text }} disabled={!text.trim()} onDone={done} variant="red" size="m" icon="check">
              Salvar a correção
            </Do>
            <Button onClick={() => (setFixing(false), setText(""))}>Deixar como está</Button>
          </>
        ) : (
          <Do order={{ fazer: "anunciar", texto: text }} disabled={!text.trim() || !data.servidores} onDone={done} variant="red" size="m" icon="newspaper">
            Mandar o aviso
          </Do>
        )}
      </div>
      {last && !fixing ? (
        <div className="mt-6 border-t-2 border-line pt-4">
          <Heading level={3}>Último aviso</Heading>
          <p className="mb-2 text-label text-ink-3">{ago(last.em, now) + ", em " + last.canais + (last.canais === 1 ? " canal" : " canais")}</p>
          <p className="max-h-32 overflow-y-auto rounded-md bg-bg-2 p-3 text-read whitespace-pre-line">{last.texto}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="s" onClick={() => (setFixing(true), setText(last.texto))}>
              Corrigir
            </Button>
            <Do order={{ fazer: "apagar" }} onDone={reload}>
              Apagar
            </Do>
          </div>
        </div>
      ) : null}
    </Window>
  );
}

const RECENT = [
  { id: "1h", nome: "Na última hora" },
  { id: "6h", nome: "Nas últimas 6 horas" },
  { id: "1d", nome: "Nas últimas 24 horas" },
  { id: "3d", nome: "Nos últimos 3 dias" },
  { id: "7d", nome: "Nos últimos 7 dias" },
  { id: "30d", nome: "Nos últimos 30 dias" },
];

function Gift({ para }: { para: string }) {
  const items = useItems();
  const [who, setWho] = useState<"ids" | "ativos" | "todos">("ids");
  const [people, setPeople] = useState<{ id: string; nome: string }[]>(para ? [{ id: para, nome: "Conta " + para.slice(-4) }] : []);
  const [money, setMoney] = useState("");
  const [picked, setPicked] = useState<{ slug: string; nome: string; quantidade: string }[]>([]);
  const [reason, setReason] = useState("");
  const [time, setTime] = useState("1d");
  const owner = useQuery<{ jogadores: Person[] }>(para ? "/api/adm/jogadores?q=" + para : null).data?.jogadores[0];
  useEffect(() => {
    if (owner) setPeople((list) => list.map((person) => (person.id === owner.id ? { id: owner.id, nome: owner.nome } : person)));
  }, [owner]);
  const ready = reason.trim() && (Number(money) > 0 || picked.length) && (who !== "ids" || people.length);
  const clear = () => {
    setMoney("");
    setPicked([]);
    setReason("");
    setPeople([]);
  };
  return (
    <Window>
      <Heading>Mandar presente</Heading>
      <p className="mb-3 text-read text-ink-2">Chega no PC da pessoa, em Retirar presente.</p>
      <div className="flex flex-col gap-3">
        <Tabs label="Para quem" value={who} onChange={setWho} items={[{ id: "ids", label: "Escolher" }, { id: "ativos", label: "Quem jogou" }, { id: "todos", label: "Todo mundo" }]} />
        {who === "ids" ? (
          <Field label={"Para quem (até 25)"}>
            <PersonPicker onPick={(option) => setPeople((list) => (list.some((person) => person.id === option.id) || list.length >= 25 ? list : [...list, { id: option.id, nome: option.nome }]))} />
            {people.length ? (
              <span className="mt-1 flex flex-wrap gap-1.5">
                {people.map((person) => (
                  <button key={person.id} type="button" className="chip" aria-label={"Tirar " + person.nome} onClick={() => setPeople((list) => list.filter((entry) => entry.id !== person.id))}>
                    {person.nome}
                    <Icon name="x" />
                  </button>
                ))}
              </span>
            ) : null}
          </Field>
        ) : null}
        {who === "ativos" ? (
          <Field label="Quem jogou">
            <Select label="Quem jogou" value={time} onChange={setTime} options={RECENT} />
          </Field>
        ) : null}
        <Field label="Dinheiro">
          <TextInput label="Dinheiro" type="number" min={0} max={999_999} value={money} onChange={setMoney} placeholder="0" />
        </Field>
        <Field label="Itens (até 10)">
          <Picker options={items} onPick={(option) => setPicked((list) => (list.some((item) => item.slug === option.id) || list.length >= 10 ? list : [...list, { slug: option.id, nome: option.nome, quantidade: "1" }]))} placeholder="Procurar um item" />
          {picked.map((item) => (
            <span key={item.slug} className="mt-1 grid grid-cols-[32px_minmax(0,1fr)_6rem_44px] items-center gap-2 text-read">
              <ItemIcon slug={item.slug} size={32} />
              <span className="truncate">{item.nome}</span>
              <TextInput label={"Quantos " + item.nome} type="number" min={1} max={999} value={item.quantidade} onChange={(value) => setPicked((list) => list.map((entry) => (entry.slug === item.slug ? { ...entry, quantidade: value } : entry)))} />
              <button type="button" className="icon-btn" aria-label={"Tirar " + item.nome} onClick={() => setPicked((list) => list.filter((entry) => entry.slug !== item.slug))}>
                <Icon name="x" />
              </button>
            </span>
          ))}
        </Field>
        <Field label="Motivo (a pessoa vê)">
          <TextInput label="Motivo" value={reason} onChange={setReason} max={60} placeholder="Sorteio de Natal" />
        </Field>
        <div className="box flex items-start gap-3 bg-bg-2 p-3" aria-label="Como chega no PC">
          <img className="px" src="/img/emoji/e_1f381.png" alt="" width={48} height={48} />
          <span className="min-w-0 text-read">
            <b className="block truncate">{reason.trim() || "Motivo do presente"}</b>
            <span className="block text-ink-2">{[...(Number(money) > 0 ? ["₽" + fmt(Number(money))] : []), ...picked.map((item) => (item.quantidade || "?") + "× " + item.nome)].join(", ") || "Escolha o que vai dentro."}</span>
          </span>
        </div>
        <Do order={{ fazer: "presente", quem: who, ...(who === "ids" ? { ids: people.map((person) => person.id) } : who === "ativos" ? { tempo: time } : {}), dinheiro: money, itens: picked.map((item) => ({ item: item.slug, quantidade: item.quantidade })), motivo: reason }} disabled={!ready} onDone={clear} variant="red" size="m" icon="gift">
          Mandar o presente
        </Do>
      </div>
    </Window>
  );
}

export function AvisosTab({ para }: { para: string }) {
  return (
    <div className={"grid grid-cols-1 items-start gap-4 lg:grid-cols-2 " + (para ? "max-lg:[&>*:last-child]:order-first" : "")}>
      <div className="flex min-w-0 flex-col gap-4">
        <Notice />
        <Teaser />
      </div>
      <Gift key={para} para={para} />
    </div>
  );
}
