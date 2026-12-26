import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Button } from "../../components/Button.js";
import { Icon } from "../../components/Icon.js";
import { Spinner } from "../../components/Skeleton.js";
import { toast } from "../../components/Toasts.js";
import { Heading } from "../../components/Window.js";
import { fold } from "../../dom.js";
import { fetchJson, useQuery } from "../../hooks/useQuery.js";

/** O que o painel manda fazer: o bot confere tudo e responde com o que fez, o motivo de não fazer ou a pergunta antes. */
type Order = { fazer: string } & Record<string, unknown>;
interface Question {
  titulo: string;
  linhas: string[];
  codigo: string;
}

const Act = createContext<(order: Order) => Promise<boolean>>(async () => false);
/** Manda fazer; true: o bot fez (a tela lê de novo). */
export const useAct = () => useContext(Act);

/** Faz os pedidos do painel e, quando o bot pergunta antes, abre a caixa de sim e não do jogo. */
export function ActProvider({ children }: { children: ReactNode }) {
  const [question, setQuestion] = useState<(Question & { answer: (yes: boolean) => void }) | null>(null);
  const act = useCallback(async (order: Order) => {
    let codigo: string | undefined;
    for (;;) {
      const { body } = await fetchJson("/api/adm", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...order, ...(codigo ? { codigo } : {}) }) });
      const asked = body?.adm?.confirmar as Question | undefined;
      if (asked) {
        const yes = await new Promise<boolean>((answer) => setQuestion({ ...asked, answer }));
        setQuestion(null);
        if (!yes) return false;
        codigo = asked.codigo;
        continue;
      }
      const ok = Boolean(body?.adm?.feito);
      toast(body?.erro ?? body?.aviso ?? "O bot não respondeu. Tente de novo.", { icon: ok ? "check" : "ban", ms: 6500 });
      return ok;
    }
  }, []);
  return (
    <Act.Provider value={act}>
      {children}
      {question ? <YesNo question={question} onAnswer={question.answer} /> : null}
    </Act.Provider>
  );
}

function YesNo({ question, onAnswer }: { question: Question; onAnswer: (yes: boolean) => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.querySelector<HTMLElement>("[data-no]")?.focus();
    const keys = (event: KeyboardEvent) => {
      if (event.key === "Escape") onAnswer(false);
      if (event.key !== "Tab") return;
      const [no, yes] = [...box.current!.querySelectorAll<HTMLElement>("button")];
      event.preventDefault();
      (document.activeElement === no ? yes : no)?.focus();
    };
    document.addEventListener("keydown", keys);
    return () => {
      document.removeEventListener("keydown", keys);
      before?.focus?.({ preventScroll: true });
    };
  }, [onAnswer]);
  return createPortal(
    <div className="fixed inset-0 z-80 grid animate-fade place-items-center bg-black/45 p-4" onClick={(event) => event.target === event.currentTarget && onAnswer(false)}>
      <div ref={box} role="alertdialog" aria-modal="true" aria-label={question.titulo} className="win-pop w-full max-w-lg animate-pop p-5 md:p-6">
        <h2 className="mb-3">{question.titulo}</h2>
        <ul className="flex flex-col gap-2 text-read text-ink-2">
          {question.linhas.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <div className="mt-5 grid grid-cols-2 gap-2">
          <Button data-no="" onClick={() => onAnswer(false)}>
            Não
          </Button>
          <Button variant="red" onClick={() => onAnswer(true)}>
            Sim
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** Um botão que manda o bot fazer algo: gira enquanto espera e avisa quando terminou. */
export function Do({ order, onDone, icon, children, variant, size = "s", disabled, className }: { order: Order; onDone?: () => void; icon?: string; children: ReactNode; variant?: "red" | "ink" | "ghost"; size?: "m" | "s" | "xs"; disabled?: boolean; className?: string }) {
  const act = useAct();
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    const ok = await act(order);
    setBusy(false);
    if (ok) onDone?.();
  };
  return (
    <Button {...(variant ? { variant } : {})} size={size} disabled={disabled || busy} aria-busy={busy} onClick={() => void run()} {...(className ? { className } : {})}>
      {busy ? <Spinner size={16} /> : icon ? <Icon name={icon} /> : null}
      {children}
    </Button>
  );
}

/** Um campo com o nome em cima. */
export function Field({ label, children, className = "" }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={"flex min-w-0 flex-col gap-1 " + className}>
      <span className="text-label font-bold text-ink-2" aria-hidden="true">
        {label}
      </span>
      {children}
    </div>
  );
}

export function TextInput({ value, onChange, label, placeholder, type = "text", max, min }: { value: string; onChange: (value: string) => void; label: string; placeholder?: string; type?: "text" | "number"; max?: number; min?: number }) {
  return (
    <span className="input">
      <input type={type} value={value} aria-label={label} placeholder={placeholder} autoComplete="off" {...(type === "number" ? { inputMode: "numeric" as const, min, max } : { maxLength: max })} onChange={(event) => onChange(event.target.value)} />
    </span>
  );
}

/** Por quanto tempo vale uma pausa ou um ban. */
export const TIMES = [
  { id: "30m", nome: "30 minutos" },
  { id: "1h", nome: "1 hora" },
  { id: "6h", nome: "6 horas" },
  { id: "1d", nome: "1 dia" },
  { id: "7d", nome: "7 dias" },
  { id: "30d", nome: "30 dias" },
  { id: "", nome: "Sem prazo" },
];

export interface Option {
  id: string;
  nome: string;
  img: string;
  extra?: string;
}

/** O nome igual vem primeiro, depois os que começam assim. */
const rank = (option: Option, needle: string) => (fold(option.nome) === needle ? 0 : fold(option.nome).startsWith(needle) ? 1 : 2);

/** Procurar e escolher um (item, Pokémon ou jogador): os que combinam aparecem embaixo do campo. */
export function Picker({ options, onPick, placeholder, onQuery }: { options: Option[]; onPick: (option: Option) => void; placeholder: string; onQuery?: (query: string) => void }) {
  const [query, setQuery] = useState("");
  const needle = fold(query);
  const found = useMemo(() => (needle ? options.filter((option) => fold(option.nome + " " + (option.extra ?? "")).includes(needle) || option.id === needle).sort((a, b) => rank(a, needle) - rank(b, needle)).slice(0, 8) : []), [options, needle]);
  const change = (value: string) => {
    setQuery(value);
    onQuery?.(value);
  };
  const pick = (option: Option) => {
    onPick(option);
    change("");
  };
  return (
    <div className="relative">
      <span className="input">
        <Icon name="search" />
        <input
          type="text"
          value={query}
          placeholder={placeholder}
          aria-label={placeholder}
          autoComplete="off"
          onChange={(event) => change(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            if (found[0]) pick(found[0]);
          }}
        />
      </span>
      {needle ? (
        <div className="win-pop absolute inset-x-0 top-[calc(100%+4px)] z-30 max-h-80 overflow-y-auto p-2.5">
          {found.length ? (
            found.map((option) => (
              <button key={option.id} type="button" className="flex min-h-11 w-full items-center gap-3 rounded-md px-2 text-left text-read hover:bg-bg-2" onClick={() => pick(option)}>
                <img className="px" src={option.img} alt="" width={32} height={32} />
                <span className="min-w-0 truncate">{option.nome}</span>
                {option.extra ? <span className="ml-auto truncate text-label text-ink-3">{option.extra}</span> : null}
              </button>
            ))
          ) : (
            <p className="px-2 py-2 text-read text-ink-2">Nada com esse nome.</p>
          )}
        </div>
      ) : null}
    </div>
  );
}

/** Uma aba do painel: a leitura do bot, o carregando e o erro com o tentar de novo. */
export function useDesk<T>(url: string) {
  const query = useQuery<T>("/api/adm/" + url);
  const problem = query.error ? (
    <div className="win p-5 md:p-6" role="alert">
      <Heading>O bot não respondeu</Heading>
      <p className="mb-4 text-read text-ink-2">{query.error}</p>
      <Button icon="refresh-cw" onClick={() => void query.reload()}>
        Tentar de novo
      </Button>
    </div>
  ) : null;
  return { data: query.data, problem, reload: () => void query.reload() };
}

export const dayTime = (at: number) => new Date(at).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
export const personPath = (id: string) => "/admin?aba=jogadores&id=" + id;
