import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { DiscordMessage, DiscordScreen } from "../components/DiscordScreen.js";
import { Icon } from "../components/Icon.js";
import { Skeleton } from "../components/Skeleton.js";
import { useMe } from "../hooks/useMe.js";
import { useQuery } from "../hooks/useQuery.js";
import { Link, setSearch, useLocation } from "../router.js";
import { nextClick, walkTo, type City, type Control, type Gender, type Lessons, type Recorded } from "../tutorial.js";

type LessonId = keyof Lessons;
interface Step {
  id: LessonId;
  nome: string;
  icon: string;
  /** o que a pessoa manda na conversa para começar */
  comando?: string;
  /** o que fazer em cada passo da gravação */
  passos: ReactNode[];
  fim: string;
}

const LESSONS: Step[] = [
  { id: "cadastro", nome: "Crie o seu treinador", icon: "user-round", comando: ".cadastro", passos: ["Escolha menino ou menina.", "Confira o relógio, aperte Pronto e depois Sim."], fim: "Treinador criado!" },
  { id: "andar", nome: "Ande pela casa", icon: "footprints", comando: ".jogar", passos: ["As setas andam. Chegue até a escada.", "Agora abra o menu e fale com a sua mãe.", "Saia pela porta da frente."], fim: "Você está na rua, em Pallet Town!" },
  { id: "batalha", nome: "Batalhe e capture", icon: "swords", comando: ".jogar", passos: ["Você está no mato. Aperte Procurar.", "Apareceu! Aperte Lutar e escolha um golpe.", "Agora abra a Mochila, escolha Poké Balls e use uma."], fim: "Capturado!" },
  { id: "curar", nome: "Cure a equipe", icon: "heart-pulse", comando: ".jogar", passos: ["A equipe está machucada. Abra o menu e fale com a enfermeira.", "Deixe ela cuidar dos seus Pokémon."], fim: "Todo mundo curado!" },
  { id: "viajar", nome: "Viaje pelo mapa", icon: "map", passos: ["Clique num lugar do mapa.", "Escolha Viajar até aqui.", "Veja o caminho e aperte Partir.", "Andando…"], fim: "Chegou!" },
  { id: "comandos", nome: "Teste os comandos", icon: "sparkles", passos: ["Escolha um comando e veja o que o bot responde."], fim: "" },
];

const DONE_KEY = "sd-aulas";
const GENDER_KEY = "sd-aulas-boneco";
const remember = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {}
};
const recall = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

/** O quadro da conversa: o nome do canal em cima e, embaixo, a caixa de escrever. */
function Chat({ channel, children, input }: { channel: string; children: ReactNode; input: ReactNode }) {
  return (
    <div className="dc">
      <p className="dc-top">
        <span aria-hidden="true">#</span> {channel}
      </p>
      <div className="dc-list">{children}</div>
      {input}
    </div>
  );
}

function Composer({ value, onSend, hot, onChange }: { value: string; onSend: () => void; hot: boolean; onChange?: (value: string) => void }) {
  return (
    <form
      className="dc-input"
      onSubmit={(event) => {
        event.preventDefault();
        onSend();
      }}
    >
      <input value={value} readOnly={!onChange} onChange={(event) => onChange?.(event.target.value)} aria-label="Mensagem" placeholder="Conversar" autoComplete="off" />
      <button type="submit" className={"dc-btn dc-blue" + (hot ? " dc-hot" : "")}>
        Mandar
      </button>
    </form>
  );
}

/** Uma aula gravada: a pessoa manda o comando e clica nas telas do bot; o clique que falta fica piscando. */
function RecordedLesson({ step, lesson, gender, onGender, onStart, onStep, onDone, goTo }: { step: Step; lesson: Record<Gender, Recorded>; gender: Gender; onGender: (gender: Gender) => void; onStart: () => void; onStep: (step: number) => void; onDone: () => void; goTo: (id: LessonId) => void }) {
  const [screen, setScreen] = useState<string | null>(null);
  const [goal, setGoal] = useState(0);
  const [miss, setMiss] = useState(false);
  const { telas, metas, inicio } = lesson[gender];
  const node = screen ? telas[screen] : undefined;
  const target = screen && goal < metas.length ? nextClick(telas, screen, metas[goal]!) : undefined;
  const start = () => {
    setScreen(inicio);
    onStep(1);
    onStart();
  };
  const open = (id: string, from: Recorded) => {
    let next = goal;
    while (next < from.metas.length && from.metas[next]!.includes(id)) next++;
    setScreen(id);
    setMiss(false);
    if (next === goal) return;
    setGoal(next);
    onStep(next + 1);
    if (next === from.metas.length) onDone();
  };
  const click = (key: string, control: Control) => {
    if (control.t === "button" && control.url) return goTo("viajar");
    const own = lesson[gender];
    if (own.telas[screen!]?.vai[key]) return open(own.telas[screen!]!.vai[key]!, own);
    // menino ou menina: a mesma tela, gravada dos dois jeitos
    const other: Gender = gender === "male" ? "female" : "male";
    const there = lesson[other].telas[screen!]?.vai[key];
    if (there) {
      onGender(other);
      return open(there, lesson[other]);
    }
    setMiss(true);
  };
  // as próximas telas já ficam baixadas: o clique troca a imagem na hora
  useEffect(() => {
    for (const id of new Set(Object.values(node?.vai ?? {}))) for (const block of telas[id]?.blocos ?? []) if (block.t === "image" && block.file) new Image().src = "/img/tutorial/" + block.file;
  }, [node, telas]);
  return (
    <Chat channel={step.id === "cadastro" ? "comandos" : "Jogo de Você"} input={<Composer value={node ? "" : step.comando!} hot={!node} onSend={() => !node && start()} />}>
      {node ? (
        <>
          <p className="dc-you">
            Você <b>{step.comando}</b>
          </p>
          <DiscordMessage>
            <DiscordScreen screen={node} target={target} onClick={click} />
          </DiscordMessage>
          {miss ? (
            <p className="dc-miss" role="status">
              Esse funciona no Discord. Aqui, siga o que está piscando.
            </p>
          ) : null}
        </>
      ) : null}
    </Chat>
  );
}

const TILE = 32;
const STEP_MS = 130;
const DIRECTIONS = { down: 0, up: 1, left: 2, right: 3 };

/** A aula do mapa do site: clicar num ponto, ver o caminho e o boneco andar até lá. */
function TravelLesson({ city, onStep, onDone }: { city: City; onStep: (step: number) => void; onDone: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 640, h: 420 });
  const [picked, setPicked] = useState<{ x: number; y: number } | null>(null);
  const [plan, setPlan] = useState(false);
  const [walked, setWalked] = useState<number | null>(null);
  useEffect(() => {
    const node = box.current!;
    const watch = new ResizeObserver(() => setSize({ w: node.clientWidth, h: node.clientHeight }));
    watch.observe(node);
    return () => watch.disconnect();
  }, []);
  const path = useMemo(() => (picked ? walkTo(city, picked.x, picked.y) : undefined), [city, picked]);
  const done = walked !== null && path !== undefined && walked >= path.length;
  useEffect(() => {
    if (walked === null || !path || walked >= path.length) return;
    const timer = setTimeout(() => {
      setWalked(walked + 1);
      if (walked + 1 === path.length) {
        onStep(5);
        onDone();
      }
    }, STEP_MS);
    return () => clearTimeout(timer);
  }, [walked, path]);
  const at = walked ? path![walked - 1]! : city.inicio;
  const before = walked && walked > 1 ? path![walked - 2]! : city.inicio;
  const facing = !walked ? "down" : at.x > before.x ? "right" : at.x < before.x ? "left" : at.y < before.y ? "up" : "down";
  const frame = walked && !done ? 1 + (walked % 2) : 0;
  const width = city.largura * TILE, height = city.altura * TILE;
  const shift = (middle: number, view: number, full: number) => Math.round(Math.min(0, Math.max(view - full, view / 2 - middle)));
  const dx = shift(at.x * TILE + TILE / 2, size.w, width), dy = shift(at.y * TILE + TILE / 2, size.h, height);
  const place = picked ? (city.portas.find((door) => door.x === picked.x && door.y === picked.y)?.nome ?? "este ponto") : "";
  const again = () => {
    setPicked(null);
    setPlan(false);
    setWalked(null);
    onStep(1);
  };
  return (
    <div
      ref={box}
      className="tm"
      onClick={(event) => {
        if (walked !== null || (event.target as Element).closest("button, .tm-card")) return;
        const frame = box.current!.getBoundingClientRect();
        setPicked({ x: Math.floor((event.clientX - frame.left - box.current!.clientLeft - dx) / TILE), y: Math.floor((event.clientY - frame.top - box.current!.clientTop - dy) / TILE) });
        setPlan(false);
        onStep(2);
      }}
    >
      <div className={"tm-world" + (walked !== null ? " walking" : "")} style={{ width, height, transform: "translate(" + dx + "px," + dy + "px)" }}>
        <img src={"/img/tutorial/" + city.chao} alt="Viridian City" width={width} height={height} draggable={false} />
        {plan && path ? path.map((point, index) => (index >= (walked ?? 0) ? <i key={index} className="tm-dot" style={{ left: point.x * TILE, top: point.y * TILE }} /> : null)) : null}
        <span
          className={"tm-hero" + (walked !== null ? " walking" : "")}
          style={{ transform: "translate(" + at.x * TILE + "px," + (at.y - 1) * TILE + "px)", backgroundImage: "url(/img/tutorial/" + city.boneco + ")", backgroundPosition: -frame * TILE + "px " + -DIRECTIONS[facing as keyof typeof DIRECTIONS] * 64 + "px" }}
        />
        <img src={"/img/tutorial/" + city.cima} alt="" width={width} height={height} draggable={false} className="tm-roofs" />
        {city.portas.map((door) => (
          <span key={door.x + "," + door.y} className="tm-tag" style={{ left: door.x * TILE + TILE / 2, top: (door.y + 1) * TILE }}>
            {door.nome}
          </span>
        ))}
        {picked ? <span className="tm-pin" style={{ left: picked.x * TILE, top: picked.y * TILE }} /> : null}
      </div>
      {picked && !plan ? (
        <div className="tm-card win-pop">
          <p>{path ? (place === "este ponto" ? "Ponto no mapa" : place) : "Não dá para chegar aí andando. Escolha outro lugar."}</p>
          {path?.length ? (
            <button
              type="button"
              className="btn btn-red dc-hot"
              onClick={() => {
                setPlan(true);
                onStep(3);
              }}
            >
              <Icon name="footprints" />
              Viajar até aqui
            </button>
          ) : path ? (
            <p className="text-ink-2">Você já está aqui.</p>
          ) : null}
        </div>
      ) : null}
      {plan && path && walked === null ? (
        <div className="tm-card win-pop">
          <p>
            Viagem até {place} <span className="text-ink-2">{path.length === 1 ? "1 passo" : path.length + " passos"}</span>
          </p>
          <button
            type="button"
            className="btn btn-red dc-hot"
            onClick={() => {
              setWalked(0);
              onStep(4);
            }}
          >
            <Icon name="footprints" />
            Partir
          </button>
        </div>
      ) : null}
      {done ? (
        <div className="tm-card win-pop">
          <p>Chegou! Se algo acontece no caminho, o bot avisa no Discord.</p>
          <button type="button" className="btn btn-ghost" onClick={again}>
            <Icon name="refresh-cw" />
            Outro lugar
          </button>
        </div>
      ) : null}
    </div>
  );
}

/** A aula dos comandos: cada um mostra a tela que o bot manda. */
function CommandsLesson({ screens, onDone, goTo }: { screens: Lessons["comandos"][Gender]; onDone: () => void; goTo: (id: LessonId) => void }) {
  const names = Object.keys(screens);
  const [sent, setSent] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [miss, setMiss] = useState(false);
  const run = (line: string) => {
    const command = line.trim().toLowerCase().split(/\s+/)[0] ?? "";
    if (!command) return;
    setText("");
    setMiss(false);
    setSent(command);
    if (screens[command]) onDone();
  };
  return (
    <Chat channel="Jogo de Você" input={<Composer value={text} onChange={setText} hot={false} onSend={() => run(text)} />}>
      <div className="dc-chips">
        {names.map((name) => (
          <button key={name} type="button" className="dc-btn" aria-pressed={sent === name} onClick={() => run(name)}>
            {name}
          </button>
        ))}
      </div>
      {sent ? (
        <>
          <p className="dc-you">
            Você <b>{sent}</b>
          </p>
          <DiscordMessage>
            {screens[sent] ? <DiscordScreen screen={screens[sent]!} onClick={(_, control) => (control.t === "button" && control.url ? goTo("viajar") : setMiss(true))} /> : <p className="dc-text">Aqui dá para testar {names.join(", ")}.</p>}
          </DiscordMessage>
          {miss ? (
            <p className="dc-miss" role="status">
              Esse funciona no Discord. Aqui, escolha outro comando.
            </p>
          ) : null}
        </>
      ) : null}
    </Chat>
  );
}

/** O tutorial: seis aulas com as telas de verdade do bot, para clicar como no Discord. */
export default function Tutorial() {
  const { data, error } = useQuery<Lessons>("/img/tutorial/aulas.json");
  const me = useMe();
  const { search } = useLocation();
  const asked = LESSONS.findIndex((step) => step.id === search.get("aula"));
  const index = Math.max(0, asked);
  const step = LESSONS[index]!;
  const [done, setDone] = useState<string[]>(() => (recall(DONE_KEY) ?? "").split(",").filter(Boolean));
  const [picked, setPicked] = useState<Gender | null>(() => recall(GENDER_KEY) as Gender | null);
  const [round, setRound] = useState(0);
  const [at, setAt] = useState(0);
  const stageBox = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLOListElement>(null);
  // no celular as aulas ficam numa faixa: a atual vem para a vista
  useEffect(() => {
    const row = list.current, current = row?.querySelector<HTMLElement>("[aria-current]");
    if (row && current) row.scrollLeft = current.offsetLeft - row.offsetLeft - 16;
  }, [index]);
  const gender: Gender = picked ?? (me?.jogo?.menina ? "female" : "male");
  /** A aula sobe para o topo da janela: a imagem e os botões do bot cabem juntos na tela. */
  const show = () => requestAnimationFrame(() => stageBox.current?.scrollIntoView({ block: "start", behavior: "smooth" }));
  const open = (id: LessonId) => {
    const params = new URLSearchParams(search);
    params.set("aula", id);
    setSearch(params);
    setRound((value) => value + 1);
    setAt(0);
    show();
  };
  const finish = () => {
    if (done.includes(step.id)) return;
    const next = [...done, step.id];
    setDone(next);
    remember(DONE_KEY, next.join(","));
  };
  const chooseGender = (value: Gender) => {
    setPicked(value);
    remember(GENDER_KEY, value);
  };
  const free = step.id === "viajar" || step.id === "comandos";
  const total = step.passos.length;
  const stage = free ? Math.max(1, at) : at;
  const ended = stage > total;
  const next = LESSONS[index + 1];
  return (
    <section aria-label="Tutorial" className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[300px_minmax(0,1fr)] lg:gap-6">
      <ol ref={list} className="lessons">
        {LESSONS.map((lesson, position) => (
          <li key={lesson.id}>
            <button type="button" aria-current={position === index ? "step" : undefined} onClick={() => open(lesson.id)}>
              <span className={"lesson-n" + (done.includes(lesson.id) ? " ok" : "")}>{done.includes(lesson.id) ? <Icon name="check" /> : position + 1}</span>
              <span>{lesson.nome}</span>
            </button>
          </li>
        ))}
      </ol>
      <div ref={stageBox} className="lesson-stage min-w-0">
        <div className={"lesson-say" + (ended ? " ok" : "")} role="status">
          <Icon name={ended ? "check" : step.icon} />
          <p className="min-w-0 flex-1">
            {ended ? step.fim : stage === 0 ? "Mande " + step.comando + " na conversa." : step.passos[stage - 1]}
            {!ended && total > 1 && stage > 0 ? <small>{stage + " de " + total}</small> : null}
          </p>
          {ended && next ? (
            <button type="button" className="btn btn-red btn-game dc-hot" onClick={() => open(next.id)}>
              Próxima
              <Icon name="arrow-right" />
            </button>
          ) : stage > (free ? 1 : 0) ? (
            <button type="button" className="btn btn-ghost" aria-label="Recomeçar a aula" data-tip="Recomeçar a aula" onClick={() => open(step.id)}>
              <Icon name="refresh-cw" />
            </button>
          ) : null}
        </div>
        {error ? (
          <p className="text-ink-2">{error}</p>
        ) : !data ? (
          <Skeleton variant="card" className="h-120" />
        ) : step.id === "viajar" ? (
          <TravelLesson key={round} city={data.viajar[gender]} onStep={setAt} onDone={finish} />
        ) : step.id === "comandos" ? (
          <CommandsLesson key={round} screens={data.comandos[gender]} onDone={finish} goTo={open} />
        ) : (
          <RecordedLesson key={step.id + round} step={step} lesson={data[step.id]} gender={gender} onGender={chooseGender} onStart={show} onStep={setAt} onDone={finish} goTo={open} />
        )}
        {step.id === "viajar" ? (
          <p className="mt-3 text-read text-ink-2">
            Com o seu jogo aberto no Discord, faça igual no <Link className="link" to="/mapa?eu=1">mapa de verdade</Link>.
          </p>
        ) : null}
      </div>
    </section>
  );
}
