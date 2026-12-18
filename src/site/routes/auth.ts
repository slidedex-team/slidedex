import { authorizeUrl, cookie, exchangeCode, newState, sessionCookie, SESSION_COOKIE, STATE_COOKIE } from "../auth.js";
import type { SiteContext } from "../context.js";
import { htmlReply, PRIVATE, redirect, type Route } from "../http.js";
import type { MapView } from "../map.js";
import { loginPage } from "../pages.js";

/**
 * Entrar e sair: a tela de entrar, a ida ao Discord (escopos identify e guilds) e a volta, que só cria a sessão para
 * quem está num dos servidores do site (DISCORD_GUILD_ID, ou os servidores em que o bot vê jogadores).
 */
export function authRoutes(ctx: SiteContext, views: MapView[]): Route {
  const { auth } = ctx;
  /** Os servidores que dão acesso; vazio quando ainda não dá para saber (sem DISCORD_GUILD_ID e sem jogadores). */
  const allowed = () => new Set(ctx.memberGuilds.length ? ctx.memberGuilds : ctx.players.all().flatMap((record) => record.guilds ?? []));

  return async (request, parts) => {
    const [section, slug] = parts;
    if (section === "sair" && parts.length === 1) return redirect("/", [cookie(SESSION_COOKIE, "", 0)]);
    if (section !== "entrar") return undefined;
    if (parts.length === 1) {
      if (auth && ctx.user(request)) return redirect("/");
      const error = request.search.get("erro") ?? undefined;
      return htmlReply(loginPage(views, { ...(error ? { error } : {}), enabled: Boolean(auth) }), auth ? 200 : 503, PRIVATE);
    }
    if (slug === "ir" && parts.length === 2) {
      if (!auth) return redirect("/entrar");
      const state = newState();
      return redirect(authorizeUrl(auth, state, request.search.get("outra") === "1" ? "consent" : "none"), [cookie(STATE_COOKIE, state, 600)]);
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
      if (!code || !state || state !== request.cookies[STATE_COOKIE]) return redirect("/entrar?erro=incompleto", [cookie(STATE_COOKIE, "", 0)]);
      try {
        const signed = await exchangeCode(auth, code);
        const members = allowed();
        if (members.size && !signed.guilds.some((guild) => members.has(guild))) return redirect("/entrar?erro=servidor", [cookie(STATE_COOKIE, "", 0)]);
        // na sessão vão só os servidores do bot (o resto não interessa ao site)
        const known = new Set([...members, ...ctx.players.all().flatMap((record) => record.guilds ?? [])]);
        const guilds = signed.guilds.filter((guild) => known.has(guild)).slice(0, 20);
        return redirect("/", [sessionCookie(auth, { id: signed.id, name: signed.name, avatar: signed.avatar, ...(guilds.length ? { guilds } : {}) }), cookie(STATE_COOKIE, "", 0)]);
      } catch (failure) {
        console.error("[site] login falhou", failure);
        return redirect("/entrar?erro=falhou", [cookie(STATE_COOKIE, "", 0)]);
      }
    }
    return undefined;
  };
}
