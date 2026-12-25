import { authorizeUrl, cookie, exchangeCode, newState, sessionCookie, SESSION_COOKIE, STATE_COOKIE } from "../auth.js";
import type { SiteContext } from "../context.js";
import { closedPath, loginUrl, safeReturn } from "../gate.js";
import { redirect, type Reply, type Route, type SiteRequest } from "../http.js";
import { DESCRIPTIONS, type PageSpec } from "./pages.js";

/** Para onde voltar depois do Discord (a página que a pessoa tentou abrir), guardado na ida. */
const RETURN_COOKIE = "sd_volta";

/**
 * Entrar e sair: a tela de entrar, a ida ao Discord (escopos identify e guilds) e a volta, que só cria a sessão para
 * quem está num dos servidores do site (DISCORD_GUILD_ID, ou os servidores em que o bot vê jogadores).
 */
export function authRoutes(ctx: SiteContext, render: (request: SiteRequest, spec: PageSpec) => Promise<Reply>): Route {
  const { auth } = ctx;
  const back = (request: SiteRequest) => safeReturn(decodeURIComponent(request.cookies[RETURN_COOKIE] ?? "")) ?? "/";
  const fail = (erro: string) => redirect(loginUrl(erro, undefined), [cookie(STATE_COOKIE, "", 0)]);

  return async (request, parts) => {
    const [section, slug] = parts;
    if (section === "sair" && parts.length === 1) return redirect("/entrar", [cookie(SESSION_COOKIE, "", 0)]);
    if (section !== "entrar") return undefined;
    if (parts.length === 1) {
      const access = ctx.access(request);
      const wanted = safeReturn(request.search.get("volta"));
      if (auth && "user" in access && !("erro" in access)) return redirect(wanted ?? "/");
      if (auth && "erro" in access && access.erro === "lista") return redirect(closedPath(access.acesso));
      // a sessão que não vale mais (vencida, de antes da conferência ou de quem saiu do servidor) sai, com o motivo
      if (auth && "erro" in access && access.erro !== "entrar" && !request.search.get("erro")) return redirect(loginUrl(access.erro, wanted), [cookie(SESSION_COOKIE, "", 0)]);
      return render(request, { title: "Entrar", description: DESCRIPTIONS.entrar, status: auth ? 200 : 503, open: { "/entrar": { status: 200, body: { configurado: Boolean(auth), ...(ctx.list ? { teste: true } : {}) } } } });
    }
    if (slug === "ir" && parts.length === 2) {
      if (!auth) return redirect("/entrar");
      const state = newState();
      const wanted = safeReturn(request.search.get("volta"));
      const cookies = [cookie(STATE_COOKIE, state, 600), ...(wanted ? [cookie(RETURN_COOKIE, encodeURIComponent(wanted), 600)] : [])];
      return redirect(authorizeUrl(auth, state, request.search.get("outra") === "1" ? "consent" : "none"), cookies);
    }
    if (slug === "discord" && parts.length === 2) {
      if (!auth) return redirect("/");
      const code = request.search.get("code");
      const state = request.search.get("state");
      const error = request.search.get("error");
      // o escopo guilds é novo: quem já tinha autorizado só o identify precisa ver a tela do Discord uma vez
      if (error === "consent_required" || error === "interaction_required") {
        const retry = newState();
        return redirect(authorizeUrl(auth, retry, "consent"), [cookie(STATE_COOKIE, retry, 600)]);
      }
      // a pessoa desistiu na tela do Discord
      if (error === "access_denied") return fail("cancelado");
      if (!code || !state || state !== request.cookies[STATE_COOKIE]) return fail("incompleto");
      try {
        const signed = await exchangeCode(auth, code);
        const members = ctx.allowedGuilds();
        // no teste fechado qualquer conta entra: quem não está na lista cai na waitlist (gate.ts)
        const known = ctx.players.get(signed.id) !== undefined;
        if ((!ctx.list || (ctx.list.walkIn(signed.id) && !known)) && members.size && !signed.guilds.some((guild) => members.has(guild))) return fail("servidor");
        // na sessão vão só os servidores do bot (o resto não interessa ao site)
        const shared = new Set([...members, ...ctx.players.all().flatMap((record) => record.guilds ?? [])]);
        const guilds = signed.guilds.filter((guild) => shared.has(guild)).slice(0, 20);
        return redirect(back(request), [sessionCookie(auth, { id: signed.id, name: signed.name, avatar: signed.avatar, ...(guilds.length ? { guilds } : {}) }), cookie(STATE_COOKIE, "", 0), cookie(RETURN_COOKIE, "", 0)]);
      } catch (failure) {
        console.error("[site] login falhou", failure);
        return fail("falhou");
      }
    }
    return undefined;
  };
}
