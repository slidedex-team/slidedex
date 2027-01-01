import { useEffect, useRef, useState } from "react";
import { boot } from "../boot.js";
import { Icon } from "../components/Icon.js";
import { Spinner } from "../components/Skeleton.js";
import { useTitle } from "../hooks/usePage.js";
import { useLocation } from "../router.js";
import { titleMotes, type TitleGame } from "../titleMotes.js";

/** O logo do Discord (só no botão de entrar). */
const DISCORD_PATH =
  "M20.317 4.37a19.79 19.79 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.74 19.74 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 0 0-.041-.106 13.1 13.1 0 0 1-1.872-.892.077.077 0 0 1-.008-.128c.126-.094.252-.192.372-.292a.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.3 12.3 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.84 19.84 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z";

/** O que deu errado no login, com o que fazer. */
const LOGIN_ERRORS: Record<string, { title: string; text: string; again: string; other?: boolean; icon: string }> = {
  servidor: { icon: "lock", title: "Essa conta não está no servidor", text: "O SlideDex é só para quem está no nosso servidor do Discord. Entre com a conta que está lá ou peça um convite para quem já joga.", again: "Usar outra conta", other: true },
  expirou: { icon: "hourglass", title: "Sua sessão expirou", text: "Por segurança, entre de novo com o Discord para continuar de onde parou.", again: "Entrar de novo" },
  cancelado: { icon: "x", title: "O login foi cancelado", text: "A autorização no Discord foi recusada. Sem ela não dá para saber quem você é.", again: "Tentar de novo" },
  falhou: { icon: "ban", title: "O Discord não confirmou o login", text: "Pode ser uma instabilidade do Discord. Tente de novo em alguns instantes.", again: "Tentar de novo" },
  incompleto: { icon: "ban", title: "O login não foi concluído", text: "A janela do Discord fechou antes de terminar. Tente entrar de novo.", again: "Tentar de novo" },
};

/** O Pokémon da capa de cada versão, no tamanho do cartucho. */
const COVER: Record<TitleGame, { mon: string; width: number; height: number }> = {
  firered: { mon: "charizard", width: 111, height: 100 },
  leafgreen: { mon: "venusaur", width: 110, height: 85 },
};
/** Quanto tempo cada versão fica na tela, e quanto dura o escurecer entre as duas (o mesmo do CSS). */
const TURN_MS = 14_000;
const FADE_MS = 500;

/** A tela de título de uma versão por vez, com o Pokémon da capa e o que se move atrás dele. */
function Cover({ game, dark }: { game: TitleGame; dark: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => titleMotes(canvas.current!, game), [game]);
  const { mon, width, height } = COVER[game];
  return (
    <div className="title-cover" data-dark={dark || undefined} aria-hidden="true">
      <canvas ref={canvas} />
      <img key={mon} className="title-mon" src={"/img/acesso/" + mon + ".png"} alt="" width={width} height={height} style={{ width: "calc(var(--u) * " + width + ")" }} />
    </div>
  );
}

/**
 * Entrar: o site é só de quem está no servidor do bot no Discord. É a tela de título do FireRed e do LeafGreen (uma de cada
 * vez), com o logo do SlideDex; o Press Start abre o Discord e, se algo deu errado, a janela do jogo diz o motivo e o que
 * fazer. Sem o cabeçalho do site (não dá para navegar sem entrar). Depois de entrar, a pessoa volta para a página que
 * tentou abrir (?volta=).
 */
export default function Entrar() {
  useTitle("Entrar");
  const { search } = useLocation();
  const [going, setGoing] = useState(false);
  const [game, setGame] = useState<TitleGame>(() => (Math.random() < 0.5 ? "firered" : "leafgreen"));
  const [dark, setDark] = useState(false);
  const enter = useRef<HTMLAnchorElement>(null);
  const error = LOGIN_ERRORS[search.get("erro") ?? ""];
  const open = boot.dados?.["/entrar"]?.body as { configurado?: boolean; teste?: boolean } | undefined;
  const enabled = open?.configurado !== false;
  /** O teste fechado: qualquer conta entra, e quem não foi convocado cai na waitlist. */
  const beta = Boolean(open?.teste);
  const back = search.get("volta");
  const params = new URLSearchParams();
  if (back) params.set("volta", back);
  if (error?.other) params.set("outra", "1");
  const query = params.toString();

  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let swap = 0;
    const turn = setInterval(() => {
      setDark(true);
      swap = window.setTimeout(() => {
        setGame((now) => (now === "firered" ? "leafgreen" : "firered"));
        setDark(false);
      }, FADE_MS);
    }, TURN_MS);
    return () => {
      clearInterval(turn);
      clearTimeout(swap);
    };
  }, []);

  useEffect(() => {
    const start = (event: KeyboardEvent) => {
      if (event.key === "Enter" && !event.repeat && event.target === document.body) enter.current?.click();
    };
    const returned = () => setGoing(false);
    addEventListener("keydown", start);
    addEventListener("pageshow", returned);
    return () => {
      removeEventListener("keydown", start);
      removeEventListener("pageshow", returned);
    };
  }, []);

  return (
    <div className="title" data-game={game} data-going={going || undefined}>
      <div className="title-top" />
      <div className="title-stage">
        <Cover game={game} dark={dark} />
        <div className="title-head">
          <h1 className="title-logo">
            <img src="/img/acesso/logo.png?v=2" alt="SlideDex" width={179} height={36} />
          </h1>
          <p>Pokémon FireRed e LeafGreen dentro do Discord, com a galera toda no mesmo mapa.</p>
        </div>
      </div>
      <div className="title-band">
        {error ? (
          <div role="alert" className="win grid grid-cols-[auto_minmax(0,1fr)] gap-3 p-4 text-left text-ink [&>.i]:mt-0.5 [&>.i]:text-red">
            <Icon name={error.icon as "lock"} />
            <div>
              <p className="text-read">{error.title}</p>
              <span className="text-read text-ink-2">{error.text}</span>
            </div>
          </div>
        ) : null}
        {enabled ? (
          <a ref={enter} className="title-start" href={"/entrar/ir" + (query ? "?" + query : "")} aria-busy={going} onClick={() => setGoing(true)}>
            <img src="/img/acesso/press-start.png" alt="" width={87} height={5} />
            <span className="btn btn-discord btn-game">
              {going ? (
                <Spinner size={22} label="Abrindo o Discord" />
              ) : (
                <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d={DISCORD_PATH} />
                </svg>
              )}
              <span>{going ? "Abrindo o Discord…" : error ? error.again : "Entrar com o Discord"}</span>
            </span>
          </a>
        ) : (
          <p className="rounded-lg bg-amber-soft px-4 py-3 text-amber-ink">O login com o Discord ainda não foi configurado neste site.</p>
        )}
        <p>{beta ? "Kanto está em teste fechado. Ainda não foi convocado? Entre e peça a sua vaga." : "Use a conta que está no nosso servidor."}</p>
        <div className="title-links">
          <a href="/tutorial" data-reload="">
            Como jogar
          </a>
          <details>
            <summary>Privacidade</summary>
            <p>O Discord passa o seu nome, o seu avatar e a sua lista de servidores. {beta ? "Só ficam guardados os servidores em que o SlideDex está." : "A lista serve para conferir se você está no nosso."}</p>
          </details>
        </div>
      </div>
      <p className="title-foot">Feito por fãs. Pokémon é da Nintendo, Game Freak e Creatures.</p>
    </div>
  );
}
