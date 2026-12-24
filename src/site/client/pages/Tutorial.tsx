import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { guest } from "../boot.js";
import { DiscordScreen } from "../components/DiscordScreen.js";
import { Icon } from "../components/Icon.js";
import { Skeleton } from "../components/Skeleton.js";
import { useMe } from "../hooks/useMe.js";
import { useTitle } from "../hooks/usePage.js";
import { useQuery } from "../hooks/useQuery.js";
import { Link, setSearch, useLocation } from "../router.js";
import { checkTyped, nextClick, walkTo, type City, type Control, type Gender, type Lessons, type Recorded } from "../tutorial.js";

type LessonId = keyof Lessons;
interface Lesson {
  id: LessonId;
  nome: string;
  /** o que fazer em cada passo (o primeiro das aulas gravadas é digitar o comando) */
  passos: string[];
  fim: string;
  comando?: string;
  atalhos?: string[];
  /** antes das metas da gravação, um passo para experimentar: sair da primeira tela, com o clique que for */
  solto?: boolean;
}

const LESSONS: Lesson[] = [
  { id: "cadastro", nome: "Começar", comando: ".cadastro", atalhos: ["iniciar", "start", "comecar", "começar", "registrar"], passos: ["Digite .cadastro e mande.", "Escolha menino ou menina.", "Aperte Pronto e depois Sim."], fim: "Treinador criado!" },
  { id: "andar", nome: "Andar", comando: ".jogar", atalhos: ["play", "jogo", "mapa"], passos: ["Digite .jogar e mande.", "Ande com uma das setas.", "Abra o menu e desça a escada.", "Agora fale com a Mamãe.", "Saia de casa pelo menu."], solto: true, fim: "Você chegou a Pallet Town!" },
  { id: "batalha", nome: "Batalhar", comando: ".jogar", atalhos: ["play", "jogo", "mapa"], passos: ["Digite .jogar e mande.", "Aperte Procurar no mato.", "Aperte Lutar e use um golpe.", "Abra a Mochila e jogue uma Poké Ball."], fim: "Pokémon capturado!" },
  { id: "curar", nome: "Curar", comando: ".jogar", atalhos: ["play", "jogo", "mapa"], passos: ["Digite .jogar e mande.", "Abra o menu e fale com a Enfermeira.", "Aperte Sim e depois Continuar."], fim: "Todo mundo curado!" },
  { id: "viajar", nome: "Viajar", passos: ["Escolha um lugar no mapa do site.", "Escolha Viajar até aqui.", "Veja o caminho e aperte Partir.", "Andando…"], fim: "Chegou!" },
  { id: "comandos", nome: "Comandos", passos: ["Veja a sua equipe: .equipe", "Abra a mochila: .mochila", "Veja o seu cartão: .perfil", "Abra a Pokédex: .pokedex", "Ficou perdido? Mande .agora"], fim: "Você já sabe jogar!" },
];
/** Os comandos da última aula, na ordem dos passos, com os atalhos que o bot aceita. */
const PRACTICE: [string, string[]][] = [
  [".equipe", ["pokemon", "party", "time"]],
  [".mochila", ["bolsa", "bag", "itens", "inventario", "inventário"]],
  [".perfil", ["treinador", "trainer", "card"]],
  [".pokedex", ["dex"]],
  [".agora", ["guia", "dicas", "oquefazer", "proximo", "próximo"]],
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

/** O que cada aula conta para a barra de cima: em que passo está, se acabou e o que deu errado. */
interface Report {
  onStep: (step: number) => void;
  onDone: () => void;
  onWrong: (text: string) => void;
}

const WRONG_CLICK = "Esse não. Aperte o que está piscando.";

/** Um botão errado treme em vermelho por um instante. */
function useWrong(onWrong: (text: string) => void): [string | undefined, (key: string, text?: string) => void] {
  const [bad, setBad] = useState<string>();
  useEffect(() => {
    if (!bad) return;
    const timer = setTimeout(() => setBad(undefined), 700);
    return () => clearTimeout(timer);
  }, [bad]);
  return [
    bad,
    (key, text = WRONG_CLICK) => {
      setBad(key);
      onWrong(text);
    },
  ];
}

const shake = (node: HTMLElement | null) => {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  node?.animate([0, -7, 6, -4, 3, 0].map((x) => ({ transform: "translateX(" + x + "px)" })), { duration: 320, easing: "ease-out" });
};

/** A caixa de mensagem do Discord que corrige enquanto a pessoa digita: verde no que está certo, vermelho no que não está. */
function Composer({ command, aliases = [], onSend, box }: { command: string; aliases?: string[] | undefined; onSend: () => void; box?: RefObject<HTMLInputElement | null> }) {
  const [text, setText] = useState("");
  const [early, setEarly] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const own = useRef<HTMLInputElement>(null);
  const input = box ?? own;
  const check = checkTyped(text, command, aliases);
  const wrong = check.wrongAt !== undefined;
  // no computador já dá para sair digitando; no celular o teclado só sobe quando a pessoa toca
  useEffect(() => {
    if (matchMedia("(hover: hover) and (pointer: fine)").matches) input.current?.focus({ preventScroll: true });
  }, [command]);
  const change = (value: string) => {
    setText(value);
    setEarly(false);
  };
  const submit = () => {
    if (check.done) {
      setText("");
      return onSend();
    }
    if (!text) {
      change(command);
      return input.current?.focus({ preventScroll: true });
    }
    setEarly(!wrong);
    shake(form.current);
  };
  const state = check.done ? " ok" : wrong || early ? " bad" : "";
  return (
    <form
      ref={form}
      className={"tb" + state}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <div className="tb-row">
        <label className="tb-field">
          <span className="tb-text" aria-hidden="true">
            {[...text].map((letter, index) => (
              <span key={index} className={wrong && index >= check.wrongAt! ? "no" : "yes"}>
                {letter}
              </span>
            ))}
            {wrong || check.done ? null : <span className="ghost">{command.slice(text.length)}</span>}
          </span>
          <input
            ref={input}
            value={text}
            onChange={(event) => change(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Tab" || event.shiftKey || check.done || !text) return;
              event.preventDefault();
              change(command);
            }}
            maxLength={18}
            aria-label={"Digite " + command}
            aria-invalid={wrong}
            aria-describedby="tb-hint"
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="send"
          />
        </label>
        <button type="submit" className={"dc-btn" + (check.done ? " dc-blue dc-hot" : "")}>
          {text ? "Mandar" : "Preencher"}
        </button>
      </div>
      <p id="tb-hint" className="tb-hint" role="status">
        {check.done ? "Certo! Agora mande." : wrong ? check.hint : early ? "Falta terminar: " + command : "Digite o comando. Eu vou corrigindo."}
      </p>
    </form>
  );
}

/** O quadro da conversa do Discord: o canal em cima e o que está acontecendo embaixo. */
function Chat({ channel, children }: { channel: string; children: ReactNode }) {
  return (
    <div className="dc">
      <p className="dc-top">
        <span aria-hidden="true">#</span> {channel}
        <span className="dc-who">
          <span className="ball" aria-hidden="true" /> SlideDex <span className="dc-app">APP</span>
        </span>
      </p>
      <div className="dc-list">{children}</div>
    </div>
  );
}

const goalsOf = (step: Lesson, lesson: Recorded) => (step.solto ? [Object.keys(lesson.telas).filter((id) => id !== lesson.inicio), ...lesson.metas] : lesson.metas);

/** Uma aula gravada: a pessoa digita o comando e clica nas telas do bot; o clique que falta fica piscando. */
function RecordedLesson({ step, lesson, gender, onGender, goTo, onStep, onDone, onWrong }: Report & { step: Lesson; lesson: Record<Gender, Recorded>; gender: Gender; onGender: (gender: Gender) => void; goTo: (id: LessonId) => void }) {
  const [screen, setScreen] = useState<string | null>(null);
  const [goal, setGoal] = useState(0);
  const [bad, markBad] = useWrong(onWrong);
  const { telas, inicio } = lesson[gender];
  const metas = goalsOf(step, lesson[gender]);
  const node = screen ? telas[screen] : undefined;
  const peek = telas[inicio]!.blocos.find((block) => block.t === "image" && block.file) as { file: string } | undefined;
  const target = screen && goal < metas.length ? nextClick(telas, screen, metas[goal]!) : undefined;
  const open = (id: string, from: Recorded) => {
    const goals = goalsOf(step, from);
    let next = goal;
    while (next < goals.length && goals[next]!.includes(id)) next++;
    setScreen(id);
    setGoal(next);
    onStep(next + 1);
    if (next === goals.length && next !== goal) onDone();
  };
  const click = (key: string, control: Control) => {
    if (goal >= metas.length) return;
    const to = lesson[gender].telas[screen!]?.vai[key];
    if (to) return open(to, lesson[gender]);
    // menino ou menina: a mesma tela, gravada dos dois jeitos
    const other: Gender = gender === "male" ? "female" : "male";
    const there = lesson[other].telas[screen!]?.vai[key];
    if (there) {
      onGender(other);
      return open(there, lesson[other]);
    }
    if (control.t === "button" && control.url) return goTo("viajar");
    markBad(key);
  };
  // as próximas telas já ficam baixadas: o clique troca a imagem na hora
  useEffect(() => {
    for (const id of new Set(node ? Object.values(node.vai) : [inicio])) for (const block of telas[id]?.blocos ?? []) if (block.t === "image" && block.file) new Image().src = "/img/tutorial/" + block.file;
  }, [node, telas, inicio]);
  return (
    <Chat channel={step.id === "cadastro" ? "comandos" : "Jogo de Você"}>
      {node ? (
        <DiscordScreen screen={node} telas={telas} target={target} bad={bad} onClick={click} />
      ) : (
        <div className="dc-start">
          {peek ? <img className="dc-peek" src={"/img/tutorial/" + peek.file} alt="" draggable={false} /> : null}
          <Composer
            command={step.comando!}
            aliases={step.atalhos}
            onSend={() => {
              setScreen(inicio);
              onStep(1);
            }}
          />
        </div>
      )}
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
        onStep(4);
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
    onStep(0);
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
        onStep(1);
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
                onStep(2);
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
              onStep(3);
            }}
          >
            <Icon name="footprints" />
            Partir
          </button>
        </div>
      ) : null}
      {done ? (
        <div className="tm-card win-pop">
          <p>No jogo, o bot avisa no Discord quando você chega.</p>
          <button type="button" className="btn btn-ghost" onClick={again}>
            <Icon name="refresh-cw" />
            Outro lugar
          </button>
        </div>
      ) : null}
    </div>
  );
}

/** A última aula: digitar cada comando e ver o que o bot responde. Depois, dá para abrir qualquer um. */
function CommandsLesson({ screens, onStep, onDone, onWrong, goTo }: Report & { screens: Lessons["comandos"][Gender]; goTo: (id: LessonId) => void }) {
  const [at, setAt] = useState(0);
  const [shown, setShown] = useState<string | null>(null);
  const [bad, markBad] = useWrong(onWrong);
  const task = PRACTICE[at];
  const send = () => {
    setShown(task![0]);
    setAt(at + 1);
    onStep(at + 1);
    if (at + 1 === PRACTICE.length) onDone();
  };
  return (
    <Chat channel="Jogo de Você">
      <div className="dc-practice">
        {task ? (
          <Composer command={task[0]} aliases={task[1]} onSend={send} />
        ) : (
          <div className="dc-chips">
            {PRACTICE.map(([name]) => (
              <button key={name} type="button" className="dc-btn" aria-pressed={shown === name} onClick={() => setShown(name)}>
                {name}
              </button>
            ))}
          </div>
        )}
        {shown && screens[shown] ? (
          <DiscordScreen
            key={shown}
            screen={screens[shown]!}
            bad={bad}
            onClick={(key, control) => {
              if (control.t === "button" && control.url) goTo("viajar");
              else markBad(key, task ? "Agora digite " + task[0] + "." : "Esse abre no Discord. Aqui, escolha um comando.");
            }}
          />
        ) : null}
      </div>
    </Chat>
  );
}

/** O tutorial: seis aulas com as telas de verdade do bot, numa tela fixa (nada rola), para digitar e clicar como no Discord. */
export default function Tutorial() {
  useTitle("Como jogar");
  const { data, error } = useQuery<Lessons>("/img/tutorial/aulas.json");
  const me = useMe();
  const { search } = useLocation();
  const [done, setDone] = useState<string[]>(() => (recall(DONE_KEY) ?? "").split(",").filter(Boolean));
  // sem aula no endereço, continua da primeira que falta
  const [first] = useState(() => LESSONS.find((lesson) => !done.includes(lesson.id))?.id ?? LESSONS[0]!.id);
  const asked = search.get("aula") ?? first;
  const index = Math.max(0, LESSONS.findIndex((lesson) => lesson.id === asked));
  const step = LESSONS[index]!;
  const [picked, setPicked] = useState<Gender | null>(() => recall(GENDER_KEY) as Gender | null);
  const [round, setRound] = useState(0);
  const [at, setAt] = useState(0);
  const [wrong, setWrong] = useState<{ text: string } | null>(null);
  const say = useRef<HTMLDivElement>(null);
  const forward = useRef<HTMLButtonElement>(null);
  const gender: Gender = picked ?? (me?.jogo?.menina ? "female" : "male");
  const ended = at >= step.passos.length;
  const next = LESSONS[index + 1];
  const open = (id: LessonId) => {
    const params = new URLSearchParams(search);
    params.set("aula", id);
    setSearch(params);
    setRound((value) => value + 1);
    setAt(0);
    setWrong(null);
  };
  const report: Report = {
    onStep: (value) => {
      setAt(value);
      setWrong(null);
    },
    onDone: () => {
      if (done.includes(step.id)) return;
      const all = [...done, step.id];
      setDone(all);
      remember(DONE_KEY, all.join(","));
    },
    onWrong: (text) => {
      setWrong({ text });
      shake(say.current);
    },
  };
  useEffect(() => {
    if (!wrong) return;
    const timer = setTimeout(() => setWrong(null), 2600);
    return () => clearTimeout(timer);
  }, [wrong]);
  // no fim da aula o Enter já passa para a próxima
  useLayoutEffect(() => {
    if (ended) forward.current?.focus({ preventScroll: true });
  }, [ended]);
  const chooseGender = (value: Gender) => {
    setPicked(value);
    remember(GENDER_KEY, value);
  };
  const key = step.id + round;
  return (
    <section aria-label="Tutorial" className={"tut" + (guest ? " guest" : "")}>
      <div className="tut-top">
        <Link to={guest ? "/entrar" : "/"} data-reload={guest ? "" : undefined} className="tut-x" aria-label="Sair do tutorial">
          <Icon name="x" />
        </Link>
        <ol className="lessons">
          {LESSONS.map((lesson, position) => (
            <li key={lesson.id}>
              <button type="button" aria-label={"Aula " + (position + 1) + ": " + lesson.nome} aria-current={position === index ? "step" : undefined} onClick={() => open(lesson.id)}>
                <span className={"lesson-n" + (done.includes(lesson.id) ? " ok" : "")}>{done.includes(lesson.id) && position !== index ? <Icon name="check" /> : position + 1}</span>
                <span className="lesson-name">{lesson.nome}</span>
              </button>
            </li>
          ))}
        </ol>
      </div>
      <div ref={say} className={"lesson-say" + (ended ? " ok" : wrong ? " bad" : "")} role="status">
        <p>{ended ? step.fim : (wrong?.text ?? step.passos[at])}</p>
        {!ended ? (
          <>
            <span className="lesson-dots" aria-label={"Passo " + (at + 1) + " de " + step.passos.length}>
              {step.passos.map((_, position) => (
                <i key={position} className={position < at ? "past" : position === at ? "now" : ""} />
              ))}
            </span>
            <button type="button" className="lesson-again" aria-label="Recomeçar a aula" data-tip="Recomeçar a aula" disabled={!at} onClick={() => open(step.id)}>
              <Icon name="refresh-cw" />
            </button>
          </>
        ) : next ? (
          <button ref={forward} type="button" className="btn btn-red dc-hot" onClick={() => open(next.id)}>
            Próxima
            <Icon name="arrow-right" />
          </button>
        ) : (
          <Link to={guest ? "/entrar" : "/comandos"} data-reload={guest ? "" : undefined} className="btn btn-red">
            {guest ? "Quero jogar" : "Mais dicas"}
          </Link>
        )}
      </div>
      <div className="tut-stage">
        {error ? (
          <p className="m-auto text-ink-2">{error}</p>
        ) : !data ? (
          <Skeleton variant="card" className="h-full" />
        ) : step.id === "viajar" ? (
          <TravelLesson key={key} city={data.viajar[gender]} onStep={report.onStep} onDone={report.onDone} />
        ) : step.id === "comandos" ? (
          <CommandsLesson key={key} screens={data.comandos[gender]} goTo={open} {...report} />
        ) : (
          <RecordedLesson key={key} step={step} lesson={data[step.id]} gender={gender} onGender={chooseGender} goTo={open} {...report} />
        )}
      </div>
    </section>
  );
}
