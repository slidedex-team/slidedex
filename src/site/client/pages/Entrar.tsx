import { ButtonLink } from "../components/Button.js";
import { Mark } from "../components/Header.js";
import { Icon } from "../components/Icon.js";
import { MiniMap } from "../components/MiniMap.js";
import { Avatar } from "../components/Sprites.js";
import { usePlayers } from "../hooks/useLive.js";
import { useMe } from "../hooks/useMe.js";
import { useTitle } from "../hooks/usePage.js";
import { useQuery } from "../hooks/useQuery.js";
import { Link, useLocation } from "../router.js";
import type { MapMeta } from "../types.js";

/** O logo do Discord (só no botão de entrar). */
const DISCORD_PATH =
  "M20.317 4.37a19.79 19.79 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.74 19.74 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 0 0-.041-.106 13.1 13.1 0 0 1-1.872-.892.077.077 0 0 1-.008-.128c.126-.094.252-.192.372-.292a.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.3 12.3 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.84 19.84 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z";

/** O que deu errado no login, com o que fazer. */
const LOGIN_ERRORS: Record<string, { title: string; text: string; again: string; other?: boolean }> = {
  servidor: { title: "Essa conta não está no servidor", text: "O SlideDex é só para quem está no servidor do bot. Entre com a conta certa ou peça um convite para a galera.", again: "Usar outra conta", other: true },
  falhou: { title: "O Discord não confirmou o login", text: "Tente de novo em alguns instantes.", again: "Tentar de novo" },
  incompleto: { title: "O login não foi concluído", text: "A janela do Discord fechou antes de terminar. Tente entrar de novo.", again: "Tentar de novo" },
};

/** Entrar: metade o mapa ao vivo (seguindo quem jogou por último), metade o botão do Discord e quantas pessoas estão jogando. */
export default function Entrar() {
  useTitle("Entrar");
  const { search } = useLocation();
  const me = useMe();
  const { data: meta } = useQuery<MapMeta>("/api/mapa/meta");
  const online = usePlayers()
    .filter((player) => player.online)
    .sort((a, b) => b.atualizado - a.atualizado);
  const target = online[0];
  const error = LOGIN_ERRORS[search.get("erro") ?? ""];
  const enabled = me?.configurado !== false;
  return (
    <div className="grid min-h-dvh grid-cols-1 md:grid-cols-[minmax(0,1.1fr)_minmax(380px,1fr)]">
      <div className="relative h-[38dvh] overflow-hidden border-b-4 border-top-dark bg-grass md:h-auto md:border-r-4 md:border-b-0">
        <MiniMap meta={meta} focus={target ? { view: target.view, x: target.x + 8, y: target.y + 8 } : null} follow={target?.id ?? null} names={false} className="[&_.pl]:pointer-events-none" />
      </div>
      <div className="flex flex-col gap-8 bg-bg px-5 pt-6 pb-[calc(24px+env(safe-area-inset-bottom))] md:px-12 md:pt-10 md:pb-10">
        <div className="self-start rounded-lg border-2 border-top-dark bg-top px-3 py-2 shadow-[inset_0_-3px_0_var(--top-hi)]">
          <Mark />
        </div>
        <div className="my-auto flex max-w-md flex-col gap-5">
          <h1>Kanto está rolando.</h1>
          <p className="text-[16.5px] text-ink-2">O mapa ao vivo do nosso servidor: quem está jogando, onde e o que acabou de acontecer.</p>
          {enabled ? (
            <a className="btn btn-discord btn-game" href="/entrar/ir">
              <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d={DISCORD_PATH} />
              </svg>
              <span>Entrar com Discord</span>
            </a>
          ) : (
            <p className="rounded-lg bg-amber-soft px-4 py-3 font-semibold text-amber-ink">O login com o Discord ainda não foi configurado neste site.</p>
          )}
          {error ? (
            <div role="alert" className="win grid grid-cols-[auto_minmax(0,1fr)] gap-3 p-4 [&>.i]:mt-0.5 [&>.i]:text-red">
              <Icon name="lock" />
              <div>
                <p className="font-round text-[16px] font-extrabold">{error.title}</p>
                <span className="text-[14px] text-ink-2">{error.text}</span>
                <div className="mt-3 flex flex-wrap gap-2">
                  <ButtonLink href={"/entrar/ir" + (error.other ? "?outra=1" : "")} variant="ink" size="xs">
                    {error.again}
                  </ButtonLink>
                  <ButtonLink href="/pokedex" size="xs">
                    Ver a Pokédex
                  </ButtonLink>
                </div>
              </div>
            </div>
          ) : null}
          {online.length ? (
            <p className="flex items-center gap-3 font-round font-bold">
              <span className="flex -space-x-2 [&_.av]:ring-2 [&_.av]:ring-bg">
                {online.slice(0, 5).map((player) => (
                  <Avatar key={player.id} player={player} size={32} />
                ))}
              </span>
              <span>{online.length === 1 ? "1 jogando agora" : online.length + " jogando agora"}</span>
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap justify-between gap-3 text-[13px] text-ink-2">
          <span className="max-w-sm">Pedimos seu nome, seu avatar e a lista dos seus servidores, só para conferir se você está no nosso.</span>
          <Link to="/pokedex" className="link">
            Ver a Pokédex sem entrar
          </Link>
        </div>
      </div>
    </div>
  );
}
