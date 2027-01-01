import { useMemo, useState } from "react";
import { Tag } from "../../components/Badge.js";
import { Button } from "../../components/Button.js";
import { EmptyState } from "../../components/EmptyState.js";
import { Select } from "../../components/Fields.js";
import { Icon } from "../../components/Icon.js";
import { Loading, Skeleton } from "../../components/Skeleton.js";
import { itemImg, pokemonImg } from "../../components/Sprites.js";
import { Tabs } from "../../components/Tabs.js";
import { Heading, Window } from "../../components/Window.js";
import { fmt } from "../../format.js";
import { Link, navigate } from "../../router.js";
import { Chosen, Do, Field, Picker, TextInput, useDesk, useItems, useSpecies, type Option } from "./act.js";

type Kind = "card" | "news";
interface Row {
  id: number;
  tipo: Kind;
  estado: "draft" | "active" | "ended";
  situacao: string;
  titulo: string;
  premio?: string;
  receberam?: number;
  retiraram?: number;
}
interface Open extends Row {
  subtitulo: string;
  texto: string;
  dias: string;
  cor: number;
  imagem: string;
  item?: { slug: string; nome: string; quantidade: number };
  pokemon?: { slug: string; nome: string; nivel: number; golpes: string; ot: string; otid: string };
}
interface View {
  lista: Row[];
  cores: string[];
  limites: { dias: number; ot: number };
  aberto?: Open;
}

const path = (id?: string | number) => "/admin?aba=eventos" + (id === undefined ? "" : "&id=" + id);
const kindName = (kind: Kind) => (kind === "card" ? "Wonder Card" : "Wonder News");
const upper = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const counts = ({ tipo, receberam, retiraram }: Row) => (receberam === undefined ? "" : (receberam === 1 ? "1 pessoa recebeu" : fmt(receberam) + " pessoas receberam") + (tipo === "card" ? ", " + (retiraram === 1 ? "1 retirou" : fmt(retiraram ?? 0) + " retiraram") + " o prêmio" : ""));

export function EventosTab({ id }: { id: string }) {
  const fresh = id === "card" || id === "news" ? id : undefined;
  const { data, problem, reload } = useDesk<View>("eventos" + (id && !fresh ? "?id=" + encodeURIComponent(id) : ""));
  if (problem) return problem;
  if (!data)
    return (
      <Loading label="Abrindo o Mystery Gift">
        <Skeleton variant="card" className="h-96" />
      </Loading>
    );
  if (!id) return <List view={data} />;
  return (
    <>
      <p className="mb-4">
        <Link to={path()} className="link">
          <Icon name="arrow-left" />
          Todas as distribuições
        </Link>
      </p>
      {fresh ? <Editor key={fresh} view={data} kind={fresh} onDone={reload} /> : data.aberto?.estado === "draft" ? <Editor key={data.aberto.id} view={data} kind={data.aberto.tipo} open={data.aberto} onDone={reload} /> : data.aberto ? <Published gift={data.aberto} onDone={reload} /> : null}
    </>
  );
}

function List({ view }: { view: View }) {
  return (
    <Window>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-72">
          <Heading>Distribuições</Heading>
          <p className="text-read text-ink-2">Quem joga recebe pelo Mystery Gift do menu, depois de ganhar a Pokédex. O prêmio sai com o entregador, no 2º andar do Centro Pokémon.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="red" size="s" icon="gift" onClick={() => navigate(path("card"))}>
            Novo Wonder Card
          </Button>
          <Button size="s" icon="newspaper" onClick={() => navigate(path("news"))}>
            Nova Wonder News
          </Button>
        </div>
      </div>
      {view.lista.length ? (
        <ul>
          {view.lista.map((gift) => (
            <li key={gift.id} className="border-b-2 border-line last:border-0">
              <Link to={path(gift.id)} className="flex min-h-14 items-center gap-3 py-2.5 text-read hover:underline">
                <span className="grid size-11 shrink-0 place-items-center rounded-md bg-bg-2 text-ink-2">
                  <Icon name={gift.tipo === "card" ? "gift" : "newspaper"} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <b className="truncate">{gift.titulo}</b>
                    <Tag {...(gift.estado === "active" ? { color: "green" as const } : gift.estado === "draft" ? { color: "amber" as const } : {})}>{upper(gift.situacao)}</Tag>
                  </span>
                  <span className="block text-label text-ink-3">{["nº " + gift.id, kindName(gift.tipo), gift.premio, counts(gift)].filter(Boolean).join(" · ")}</span>
                </span>
                <Icon name="chevron-right" />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState title="Nenhuma distribuição ainda">O Wonder Card leva um item ou um Pokémon de evento. A Wonder News é só texto.</EmptyState>
      )}
    </Window>
  );
}

const Picture = ({ gift }: { gift: Open }) => <img className="px w-full rounded-md" src={gift.imagem} alt={kindName(gift.tipo) + ": " + gift.titulo + ". " + gift.texto} />;

function Published({ gift, onDone }: { gift: Open; onDone: () => void }) {
  return (
    <Window className="mx-auto max-w-2xl">
      <Heading>{kindName(gift.tipo) + " nº " + gift.id}</Heading>
      <Picture gift={gift} />
      <p className="mt-4 text-read">
        <b>{upper(gift.situacao) + "."}</b> {counts(gift) + "."}
      </p>
      {gift.premio ? <p className="text-read text-ink-2">{"Prêmio: " + gift.premio}</p> : null}
      {gift.estado === "active" ? (
        <p className="mt-4">
          <Do order={{ fazer: "encerrar", id: gift.id }} onDone={onDone} size="m" icon="lock">
            Encerrar
          </Do>
        </p>
      ) : null}
    </Window>
  );
}

function Editor({ view, kind, open, onDone }: { view: View; kind: Kind; open?: Open; onDone: () => void }) {
  const items = useItems();
  const species = useSpecies();
  const [form, setForm] = useState({
    titulo: open?.titulo ?? "",
    subtitulo: open?.subtitulo ?? "SlideDex",
    texto: open?.texto ?? "",
    dias: open?.dias ?? "",
    cor: String(open?.cor ?? 0),
    quantidade: String(open?.item?.quantidade ?? 1),
    nivel: String(open?.pokemon?.nivel ?? 10),
    golpes: open?.pokemon?.golpes ?? "",
    ot: open?.pokemon?.ot ?? "EVENTO",
    otid: open?.pokemon?.otid ?? "",
  });
  const [what, setWhat] = useState<"item" | "pokemon">(open?.pokemon ? "pokemon" : "item");
  const [item, setItem] = useState<Option | undefined>(open?.item && { id: open.item.slug, nome: open.item.nome, img: itemImg(open.item.slug) });
  const [mon, setMon] = useState<Option | undefined>(open?.pokemon && { id: open.pokemon.slug, nome: open.pokemon.nome, img: pokemonImg(open.pokemon.slug, "icon") });
  const set = (key: keyof typeof form) => (value: string) => setForm((current) => ({ ...current, [key]: value }));
  const premio = kind === "news" ? undefined : what === "item" ? item && { tipo: "item", item: item.id, quantidade: form.quantidade } : mon && { tipo: "pokemon", especie: mon.id, nivel: form.nivel, golpes: form.golpes, ot: form.ot, otid: form.otid };
  const order = { fazer: "rascunho", ...(open ? { id: open.id } : {}), tipo: kind, titulo: form.titulo, subtitulo: form.subtitulo, texto: form.texto, dias: form.dias, cor: form.cor, ...(premio ? { premio } : {}) };
  // publicar usa o que está salvo: com mudança na tela, primeiro salva
  const content = JSON.stringify(order);
  const [saved, setSaved] = useState(open ? content : "");
  const colors = useMemo(() => view.cores.map((nome, index) => ({ id: String(index), nome })), [view.cores]);
  const dirty = content !== saved;
  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
      <Window>
        <Heading>{(open ? "" : "Novo rascunho: ") + kindName(kind) + (open ? " nº " + open.id : "")}</Heading>
        <div className="flex flex-col gap-3">
          <Field label="Título">
            <TextInput label="Título" value={form.titulo} onChange={set("titulo")} max={40} placeholder="Presente de Mew" />
          </Field>
          {kind === "card" ? (
            <Field label="Subtítulo (à direita)">
              <TextInput label="Subtítulo" value={form.subtitulo} onChange={set("subtitulo")} max={40} placeholder="Opcional" />
            </Field>
          ) : null}
          <Field label={kind === "card" ? "Texto (até 4 linhas no cartão)" : "Texto (até 10 linhas)"}>
            <span className="input py-2">
              <textarea rows={kind === "card" ? 4 : 8} value={form.texto} maxLength={kind === "card" ? 160 : 400} aria-label="Texto" onChange={(event) => set("texto")(event.target.value)} />
            </span>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Cor">
              <Select label="Cor" value={form.cor} onChange={set("cor")} options={colors} />
            </Field>
            <Field label="Vale por quantos dias">
              <TextInput label="Dias" type="number" min={1} max={view.limites.dias} value={form.dias} onChange={set("dias")} placeholder="Sem prazo" />
            </Field>
          </div>
          {kind === "card" ? (
            <div className="flex flex-col gap-3 border-t-2 border-line pt-4">
              <Tabs label="Prêmio" value={what} onChange={setWhat} items={[{ id: "item", label: "Prêmio: item" }, { id: "pokemon", label: "Prêmio: Pokémon" }]} />
              {what === "item" ? (
                <>
                  <Field label="Item">{item ? <Chosen option={item} onClear={() => setItem(undefined)} /> : <Picker options={items} onPick={setItem} placeholder="Procurar um item" />}</Field>
                  <Field label="Quantidade">
                    <TextInput label="Quantidade" type="number" min={1} max={99} value={form.quantidade} onChange={set("quantidade")} />
                  </Field>
                </>
              ) : (
                <>
                  <Field label="Pokémon">{mon ? <Chosen option={mon} onClear={() => setMon(undefined)} /> : <Picker options={species} onPick={setMon} placeholder="Nome ou número" />}</Field>
                  <div className="grid grid-cols-3 gap-3">
                    <Field label="Nível">
                      <TextInput label="Nível" type="number" min={1} max={100} value={form.nivel} onChange={set("nivel")} />
                    </Field>
                    <Field label="Treinador">
                      <TextInput label="Treinador original" value={form.ot} onChange={set("ot")} max={view.limites.ot} />
                    </Field>
                    <Field label="ID dele">
                      <TextInput label="ID do treinador original" type="number" min={0} max={65_535} value={form.otid} onChange={set("otid")} placeholder="Nº do cartão" />
                    </Field>
                  </div>
                  <Field label="Golpes (em inglês, com vírgula)">
                    <TextInput label="Golpes" value={form.golpes} onChange={set("golpes")} max={100} placeholder="Vazio: os do nível" />
                  </Field>
                </>
              )}
            </div>
          ) : null}
          <div className="mt-1 flex flex-wrap gap-2">
            <Do
              order={order}
              disabled={!form.titulo.trim() || !form.texto.trim() || !dirty}
              variant={dirty ? "red" : "ghost"}
              size="m"
              icon="check"
              onDone={(reply) => {
                setSaved(content);
                if (open) onDone();
                else navigate(path(reply.id));
              }}
            >
              {open ? "Salvar o rascunho" : "Criar o rascunho"}
            </Do>
          </div>
        </div>
      </Window>
      <Window className="lg:sticky lg:top-24">
        <Heading>Como fica no jogo</Heading>
        {open ? (
          <>
            <Picture gift={open} />
            <p className="mt-3 text-label text-ink-3">{dirty ? "A imagem muda quando você salvar." : kind === "card" && !premio ? "Escolha um prêmio para poder publicar." : "Está salvo. Ninguém recebe antes de você publicar."}</p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Do order={{ fazer: "publicar", id: open.id }} disabled={dirty || (kind === "card" && !premio)} onDone={onDone} variant="red" size="m" icon="sparkles">
                Publicar
              </Do>
              <Do order={{ fazer: "descartar", id: open.id }} onDone={() => navigate(path())} size="m">
                Apagar o rascunho
              </Do>
            </div>
          </>
        ) : (
          <p className="text-read text-ink-2">{"Crie o rascunho para ver " + (kind === "card" ? "o cartão" : "a notícia") + " com a arte do jogo. Ninguém recebe nada até você publicar."}</p>
        )}
      </Window>
    </div>
  );
}
