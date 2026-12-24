import { useState } from "react";
import { boot } from "../boot.js";
import { ButtonLink } from "../components/Button.js";
import { Mark } from "../components/Header.js";
import { Icon } from "../components/Icon.js";
import { Skeleton, Spinner } from "../components/Skeleton.js";
import { pokemonImg } from "../components/Sprites.js";
import { useTitle } from "../hooks/usePage.js";
import { useTheme } from "../hooks/useTheme.js";
import { useLocation } from "../router.js";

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

/** Os iniciais de Kanto em volta da Poké Ball (as imagens fixas do jogo são as únicas abertas sem login). */
const STARTERS = ["bulbasaur", "charmander", "squirtle"];

function Starter({ slug }: { slug: string }) {
  const [ready, setReady] = useState(false);
  return (
    <span className="relative grid size-24 place-items-center md:size-32">
      {ready ? null : <Skeleton variant="circle" className="absolute inset-3" />}
      <img className={"px relative size-full transition-opacity duration-300 " + (ready ? "opacity-100" : "opacity-0")} src={pokemonImg(slug)} alt="" width={96} height={96} onLoad={() => setReady(true)} />
    </span>
  );
}

/**
 * Entrar: o site é só de quem está no servidor do bot no Discord. Sem o cabeçalho do site (não dá para navegar sem
 * entrar): o logo, o tema, o que é o SlideDex, o botão do Discord e, se algo deu errado, o motivo e o que fazer. Depois
 * de entrar, a pessoa volta para a página que tentou abrir (?volta=).
 */
export default function Entrar() {
  useTitle("Entrar");
  const { search } = useLocation();
  const { theme, toggle } = useTheme();
  const [going, setGoing] = useState(false);
  const error = LOGIN_ERRORS[search.get("erro") ?? ""];
  const open = boot.dados?.["/entrar"]?.body as { configurado?: boolean; teste?: boolean } | undefined;
  const enabled = open?.configurado !== false;
  /** O teste fechado: qualquer conta entra, e quem não foi convocado cai na waitlist. */
  const beta = Boolean(open?.teste);
  const back = search.get("volta");
  const go = (other = false) => {
    const params = new URLSearchParams();
    if (back) params.set("volta", back);
    if (other) params.set("outra", "1");
    const query = params.toString();
    return "/entrar/ir" + (query ? "?" + query : "");
  };
  return (
    <div className="grid min-h-dvh grid-cols-1 md:grid-cols-[minmax(0,1fr)_minmax(400px,520px)]">
      <div className="relative flex h-[34dvh] min-h-56 items-end justify-center overflow-hidden border-b-4 border-top-dark bg-grass md:h-auto md:items-center md:border-r-4 md:border-b-0">
        <div className="absolute inset-0 opacity-25 [background-image:radial-gradient(circle_at_center,#fff_0_2px,transparent_3px)] [background-size:28px_28px]" aria-hidden="true" />
        <div className="relative mb-4 flex items-end gap-1 md:mb-0 md:gap-4" aria-hidden="true">
          {STARTERS.map((slug) => (
            <Starter key={slug} slug={slug} />
          ))}
        </div>
      </div>
      <div className="flex flex-col gap-8 bg-bg px-5 pt-6 pb-[calc(24px+env(safe-area-inset-bottom))] md:px-12 md:pt-10 md:pb-10">
        <div className="flex items-center justify-between gap-3">
          <div className="rounded-lg border-2 border-top-dark bg-top px-3 py-2 shadow-[inset_0_-3px_0_var(--top-hi)]">
            <Mark link={false} />
          </div>
          <button type="button" className="grid size-11 place-items-center rounded-md text-ink-2 hover:bg-bg-2" aria-label={theme === "dark" ? "Usar o modo claro" : "Usar o modo escuro"} aria-pressed={theme === "dark"} onClick={toggle}>
            <Icon name={theme === "dark" ? "sun" : "moon"} />
          </button>
        </div>
        <div className="my-auto flex max-w-md flex-col gap-5">
          <h1>{beta ? "Kanto está em teste fechado." : "Kanto é do nosso servidor."}</h1>
          <p className="text-read text-ink-2">Pokémon FireRed dentro do Discord, com a galera toda no mesmo mapa.</p>
          {error ? (
            <div role="alert" className="win grid grid-cols-[auto_minmax(0,1fr)] gap-3 p-4 [&>.i]:mt-0.5 [&>.i]:text-red">
              <Icon name={error.icon as "lock"} />
              <div>
                <p className="text-read font-extrabold">{error.title}</p>
                <span className="text-read text-ink-2">{error.text}</span>
              </div>
            </div>
          ) : null}
          {enabled ? (
            <a className="btn btn-discord btn-game" href={go(Boolean(error?.other))} aria-busy={going} onClick={() => setGoing(true)}>
              {going ? (
                <Spinner size={22} label="Abrindo o Discord" />
              ) : (
                <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d={DISCORD_PATH} />
                </svg>
              )}
              <span>{going ? "Abrindo o Discord…" : error ? error.again : "Entrar com o Discord"}</span>
            </a>
          ) : (
            <p className="rounded-lg bg-amber-soft px-4 py-3 font-semibold text-amber-ink">O login com o Discord ainda não foi configurado neste site.</p>
          )}
          <ButtonLink href="/tutorial" data-reload="" icon="gamepad-2">
            Aprender a jogar
          </ButtonLink>
          <p className="flex items-start gap-2 text-read text-ink-2 [&>.i]:mt-0.5 [&>.i]:shrink-0">
            <Icon name="users" />
            <span>{beta ? "Ainda não foi convocado? Entre e peça a sua vaga." : "Use a conta que está no nosso servidor."}</span>
          </p>
        </div>
        <details className="max-w-md text-read text-ink-2">
          <summary className="cursor-pointer hover:text-ink">Privacidade</summary>
          <p className="mt-2">O Discord passa o seu nome, o seu avatar e a sua lista de servidores. {beta ? "Só ficam guardados os servidores em que o SlideDex está." : "A lista serve para conferir se você está no nosso."}</p>
        </details>
      </div>
    </div>
  );
}
