import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { boot } from "../boot.js";
import { Button, ButtonLink, JoinServer } from "../components/Button.js";
import { Spinner } from "../components/Skeleton.js";
import { ItemIcon } from "../components/Sprites.js";
import { useMediaQuery } from "../hooks/useMediaQuery.js";
import { useNow, useTitle } from "../hooks/usePage.js";
import { fetchJson } from "../hooks/useQuery.js";

/** GET /api/waitlist: como está a conta no teste fechado (src/site/access.ts). */
interface Reply {
  nome: string;
  avatar: string;
  /** O servidor do Discord com o bot (só para quem foi liberado). */
  convite?: string;
  acesso: {
    situacao: "liberado" | "fora" | "fila" | "recusado" | "encerrado" | "banido" | "conferindo";
    numero?: number;
    em?: number;
    ate?: number;
    motivo?: string;
  };
}

const REASON_MAX = 200;
const LETTER_MS = 28;
const when = (at: number) => new Date(at).toLocaleString("pt-BR", { dateStyle: "long", timeStyle: "short" });
const ticket = (number: number) => "Nº " + String(number).padStart(4, "0");

/** A cena do começo do jogo (oak_speech.c): o fundo, a plataforma e o Prof. Oak. dim: a tela escurecida de quem foi banido. */
function Scene({ dim, children }: { dim?: boolean; children: ReactNode }) {
  return (
    <div className={"oak" + (dim ? " oak-dim" : "")}>
      <div className="absolute inset-x-4 top-4 z-10 flex justify-between gap-2">
        {dim ? (
          <span />
        ) : (
          <a href="/tutorial" data-reload="" className="btn btn-s btn-ghost">
            Como jogar
          </a>
        )}
        <a href="/sair" className="btn btn-s btn-ghost">
          Sair
        </a>
      </div>
      <div className="oak-stage" aria-hidden="true">
        <div className="oak-platform" />
        <div className="oak-prof" />
      </div>
      <div className="oak-panel">{children}</div>
    </div>
  );
}

/**
 * A caixa de texto do jogo: as letras aparecem uma a uma; um toque completa a página e o outro vai para a próxima.
 * ended: já abre na última página (voltando para a pergunta). onEnd: o texto todo terminou.
 */
function Speech({ pages, onEnd, skip, ended = false }: { pages: string[]; onEnd?: () => void; skip?: string; ended?: boolean }) {
  const still = useMediaQuery("(prefers-reduced-motion: reduce)");
  const [page, setPage] = useState(ended ? pages.length - 1 : 0);
  const [shown, setShown] = useState(ended ? Infinity : 0);
  const letters = Array.from(pages[page] ?? "");
  const done = still || shown >= letters.length;
  const last = page === pages.length - 1;
  useEffect(() => {
    if (done) return;
    const timer = window.setTimeout(() => setShown(shown + 1), LETTER_MS);
    return () => clearTimeout(timer);
  }, [done, shown]);
  useEffect(() => {
    if (done && last) onEnd?.();
  }, [done, last, onEnd]);
  const go = (next: number, letter: number) => {
    setPage(next);
    setShown(letter);
  };
  return (
    <div className="relative">
      <button type="button" className="oak-box win text-read" onClick={() => (done ? last || go(page + 1, 0) : setShown(Infinity))} aria-label={pages[page] + (last ? "" : " Continuar")}>
        <span aria-hidden="true">{done ? pages[page] : letters.slice(0, shown).join("")}</span>
        {done && !last ? (
          <span className="oak-next" aria-hidden="true">
            ▼
          </span>
        ) : null}
      </button>
      {skip && !last ? (
        <Button size="s" className="mt-3" onClick={() => go(pages.length - 1, Infinity)}>
          {skip}
        </Button>
      ) : null}
    </div>
  );
}

/** O menu de escolha do jogo: a seta na opção (setas do teclado e Enter, toque ou mouse). */
function Choice({ options }: { options: { label: string; onPick: () => void }[] }) {
  const box = useRef<HTMLDivElement>(null);
  const focus = (index: number) => (box.current?.children[(index + options.length) % options.length] as HTMLElement | undefined)?.focus({ preventScroll: true });
  useEffect(() => focus(0), []);
  return (
    <div ref={box} className="oak-choice win animate-pop" role="group" aria-label="Escolha">
      {options.map((option, index) => (
        <button
          key={option.label}
          type="button"
          className="oak-option text-read"
          onClick={option.onPick}
          onKeyDown={(event) => {
            if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
            event.preventDefault();
            focus(index + (event.key === "ArrowDown" ? 1 : -1));
          }}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** O presente de quem está na waitlist (WAITLIST_GIFT em src/modules/waitlist/waitlist.ts), cada parte com o ícone do jogo. */
function Gift() {
  return (
    <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
      <span className="inline-flex items-center gap-1.5">
        <img className="px" src="/img/emoji/e_1f4b0.png" alt="" width={24} height={24} /> ₽3.200
      </span>
      {[
        { slug: "poke-ball", label: "5× Poké Ball" },
        { slug: "rare-candy", label: "1× Rare Candy" },
      ].map(({ slug, label }) => (
        <span key={slug} className="inline-flex items-center gap-1.5">
          <ItemIcon slug={slug} /> {label}
        </span>
      ))}
    </span>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap justify-between gap-x-4 border-b-2 border-line py-1.5 last:border-b-0">
      <dt className="text-ink-2">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}

/** A ficha da conta: a inscrição na waitlist ou a suspensão. */
function Card({ title, data, children }: { title: string; data: Reply; children: ReactNode }) {
  return (
    <section className="win animate-pop p-4 md:px-6 md:py-5" aria-label={title}>
      <h1 className="pixel-2 mb-3">{title}</h1>
      <div className="flex items-start gap-4">
        <img className="smooth box size-16 shrink-0 max-sm:hidden" src={data.avatar} alt="" width={64} height={64} />
        <dl className="min-w-0 flex-1 text-read">
          <Row label="Nome">{data.nome}</Row>
          {children}
        </dl>
      </div>
    </section>
  );
}

/** Quem ainda não pediu: o Prof. Oak explica o teste fechado e pergunta se a pessoa quer entrar na waitlist. */
function Intro({ data, onJoined }: { data: Reply; onJoined: (reply: Reply) => void }) {
  const [step, setStep] = useState<"fala" | "pergunta" | "motivo" | "nao">("fala");
  const [asked, setAsked] = useState(false);
  const [reason, setReason] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const ask = useCallback(() => {
    setAsked(true);
    setStep("pergunta");
  }, []);
  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (sending) return;
    setSending(true);
    setError("");
    const { status, body } = await fetchJson("/api/waitlist", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ motivo: reason }) });
    setSending(false);
    if (status === 200 && body?.acesso) onJoined(body as Reply);
    else setError(body?.erro ?? "Não deu para enviar agora. Tente de novo em instantes.");
  };
  if (step === "motivo")
    return (
      <form className="win animate-pop p-4 text-read md:px-6 md:py-5" onSubmit={(event) => void send(event)}>
        <label htmlFor="motivo">{"Certo, " + data.nome + "! Quer contar por que gostaria de testar o SlideDex? Pode deixar em branco."}</label>
        <span className="input mt-3">
          <input id="motivo" autoFocus value={reason} maxLength={REASON_MAX} autoComplete="off" onChange={(event) => setReason(event.target.value)} />
        </span>
        <span className="mt-1 block text-right text-label text-ink-2">{reason.length + "/" + REASON_MAX}</span>
        {error ? (
          <p role="alert" className="mt-1 text-red-ink">
            {error}
          </p>
        ) : null}
        <div className="mt-3 flex flex-wrap gap-2">
          <Button type="submit" variant="red" disabled={sending} aria-busy={sending}>
            {sending ? <Spinner size={18} /> : null}
            Entrar na waitlist
          </Button>
          <Button disabled={sending} onClick={() => setStep("pergunta")}>
            Voltar
          </Button>
        </div>
      </form>
    );
  if (step === "nao")
    return (
      <>
        <Speech key="nao" pages={["Sem problema! Quando mudar de ideia, é só voltar aqui e falar comigo."]} />
        <Choice key="menu-nao" options={[{ label: "Mudei de ideia", onPick: () => setStep("pergunta") }]} />
      </>
    );
  return (
    <>
      <Speech
        key="fala"
        skip="Pular"
        ended={asked}
        onEnd={ask}
        pages={[
          "Olá, " + data.nome + "! Que bom conhecer você!",
          "Boas-vindas ao mundo de Pokémon! O meu nome é Oak, mas as pessoas me chamam de Professor Pokémon.",
          "Este é o SlideDex: a aventura de Kanto inteira, jogada no Discord com os seus amigos.",
          "Só que ele ainda está em teste fechado. Por enquanto, só alguns treinadores podem jogar e abrir o site.",
          "Quem quiser ajudar a testar pode entrar na waitlist. De tempos em tempos, alguns inscritos são convocados.",
          "Entrar na waitlist não garante uma vaga: você pode ser convocado ou não.",
          "E tem presente! Quem está na waitlist já começa o jogo com isto aqui. E então? Quer entrar?",
        ]}
      />
      {step === "pergunta" ? (
        <>
          <div className="win animate-pop px-4 py-3 text-read md:px-6">
            <Gift />
          </div>
          <Choice
            key="menu"
            options={[
              { label: "Sim", onPick: () => setStep("motivo") },
              { label: "Não", onPick: () => setStep("nao") },
            ]}
          />
        </>
      ) : null}
    </>
  );
}

function Waiting({ data }: { data: Reply }) {
  const { numero, em } = data.acesso;
  return (
    <>
      <Card title="Ficha de inscrição" data={data}>
        <Row label="Inscrição">{numero ? ticket(numero) : "Anotando…"}</Row>
        {em ? <Row label="Desde">{when(em)}</Row> : null}
        <Row label="Situação">Esperando convocação</Row>
        <Row label="Presente">
          <Gift />
        </Row>
      </Card>
      <ButtonLink href="/tutorial" data-reload="" variant="red" icon="gamepad-2">
        Abrir o tutorial
      </ButtonLink>
      <Speech pages={["Pronto, a sua inscrição está guardada! O número é só a ordem de chegada, não uma promessa de vaga.", "O seu presente já está guardado no PC do jogo. Quando começar a jogar, é só abrir o PC e retirar.", "Se você for convocado, esta página libera a entrada sozinha. O bot também tenta avisar por mensagem direta.", "Enquanto espera, que tal aprender a jogar? O tutorial já está aberto para você."]} />
    </>
  );
}

/** "2d 3h 10min 5s", sem as partes vazias do começo. */
function countdown(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const parts: [number, string][] = [
    [Math.floor(seconds / 86_400), "d"],
    [Math.floor(seconds / 3600) % 24, "h"],
    [Math.floor(seconds / 60) % 60, "min"],
    [seconds % 60, "s"],
  ];
  const first = parts.findIndex(([value]) => value > 0);
  return parts.slice(first < 0 ? 3 : first).map(([value, unit]) => value + unit).join(" ");
}

function Banned({ data }: { data: Reply }) {
  const now = useNow(1000);
  const { ate, motivo } = data.acesso;
  return (
    <>
      <Card title="Acesso suspenso" data={data}>
        <Row label="Situação">Banido do SlideDex</Row>
        <Row label="Até">{ate ? when(ate) : "Sem prazo"}</Row>
        {ate ? <Row label="Faltam">{countdown(ate - now)}</Row> : null}
        {motivo ? <Row label="Motivo">{motivo}</Row> : null}
      </Card>
      <Speech pages={[data.nome + "! Há hora e lugar para tudo, mas não agora.", "O bot e o site estão fechados para você" + (ate ? " até o fim da suspensão" : "") + ". O seu progresso continua guardado."]} />
    </>
  );
}

/** Convocado com a página aberta: a despedida do Prof. Oak no começo do jogo. */
function Called({ data }: { data: Reply }) {
  return (
    <>
      <div className="win animate-pop flex flex-col items-center gap-3 p-5 text-center">
        <h1 className="pixel-2">O SlideDex abriu para você!</h1>
        <ButtonLink href="/" data-reload="" variant="red" game>
          Entrar em Kanto
        </ButtonLink>
        <JoinServer convite={data.convite} />
        <p className="text-read text-ink-2">{data.convite ? "O jogo roda no Discord: entre no servidor e use .cadastro num canal com o bot." : "Para começar a jogar, use .cadastro num canal do Discord com o bot."}</p>
      </div>
      <Speech pages={[data.nome + "!", "A sua própria lenda Pokémon está para começar!", "Um mundo de sonhos e aventuras com Pokémon espera por você! Vamos lá!"]} />
    </>
  );
}

/** Não convocado desta vez, ou quem tinha acesso e perdeu. */
function Closed({ data }: { data: Reply }) {
  const refused = data.acesso.situacao === "recusado";
  return (
    <>
      <Card title={refused ? "Ficha de inscrição" : "Acesso encerrado"} data={data}>
        {data.acesso.numero ? <Row label="Inscrição">{ticket(data.acesso.numero)}</Row> : null}
        <Row label="Situação">{refused ? "Não convocado" : "Fora do teste"}</Row>
      </Card>
      <Speech
        pages={
          refused
            ? ["Desta vez você não foi convocado para o teste.", "Obrigado pelo interesse, " + data.nome + "! Se isso mudar, esta página mostra na hora."]
            : ["O seu acesso ao teste do SlideDex foi encerrado.", "O seu progresso continua guardado. Obrigado por ajudar, " + data.nome + "!"]
        }
      />
    </>
  );
}

/** A waitlist do teste fechado e a tela de quem foi banido: a mesma cena, com o que vale para a conta agora. */
export default function Waitlist() {
  const [data, setData] = useState(boot.dados?.["/api/waitlist"]?.body as Reply | undefined);
  const state = data?.acesso.situacao;
  useTitle(state === "banido" ? "Acesso suspenso" : "Waitlist");
  // a página se atualiza sozinha: mais rápido logo depois da inscrição (o número) e enquanto o site confere a lista
  const every = !state || state === "conferindo" || (state === "fila" && !data?.acesso.numero) ? 3000 : 15_000;
  useEffect(() => {
    if (state === "liberado") return;
    const check = async () => {
      if (document.hidden) return;
      const { status, body } = await fetchJson("/api/waitlist");
      if (status === 200 && body?.acesso) setData(body as Reply);
    };
    if (!state) void check();
    const timer = window.setInterval(() => void check(), every);
    const back = () => void check();
    document.addEventListener("visibilitychange", back);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", back);
    };
  }, [state, every]);
  return (
    <Scene dim={state === "banido"}>
      {!data || state === "conferindo" ? (
        <Speech key="conferindo" pages={["Um momento… Estou procurando o seu nome na minha lista de treinadores."]} />
      ) : state === "fora" ? (
        <Intro key="fora" data={data} onJoined={setData} />
      ) : state === "fila" ? (
        <Waiting key="fila" data={data} />
      ) : state === "banido" ? (
        <Banned key="banido" data={data} />
      ) : state === "liberado" ? (
        <Called key="liberado" data={data} />
      ) : (
        <Closed key={state} data={data} />
      )}
    </Scene>
  );
}
