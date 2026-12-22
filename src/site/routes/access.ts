import type { Access } from "../access.js";
import { avatarUrl, type SiteUser } from "../auth.js";
import type { SiteContext } from "../context.js";
import { closedPath, loginUrl } from "../gate.js";
import { json, redirect, type Reply, type Route, type SiteRequest } from "../http.js";
import { DESCRIPTIONS, type PageSpec } from "./pages.js";

/** O que as telas da waitlist e do ban recebem: só o que é da própria conta. */
const view = (user: SiteUser, acesso: Access, convite?: string) => ({ nome: user.name, avatar: avatarUrl(user), acesso, ...(convite ? { convite } : {}) });

/**
 * O teste fechado: a waitlist (/waitlist), a tela de quem foi banido (/banido) e o /api/waitlist (GET: como está a conta;
 * POST: entrar na waitlist). Aberto para qualquer conta que entrou com o Discord; quem já está liberado vai para o site.
 */
export function accessRoutes(ctx: SiteContext, render: (request: SiteRequest, spec: PageSpec) => Promise<Reply>): Route {
  return async (request, parts) => {
    const [section, slug, extra] = parts;
    // o bot manda a lista inteira e leva de volta quem entrou na waitlist por aqui
    if (section === "api" && slug === "bot" && extra === "acesso" && parts.length === 3 && request.method === "POST") {
      if (!ctx.fromBot(request)) return json({ erro: "sem permissão" }, 401);
      if (!ctx.list) return json({ ok: true, novos: [] });
      const novos = ctx.list.put(request.body);
      return novos ? json({ ok: true, novos }) : json({ erro: "Lista de acesso inválida" }, 400);
    }
    const page = parts.length === 1 && (section === "waitlist" || section === "banido");
    const api = section === "api" && slug === "waitlist" && parts.length === 2;
    if (!page && !api) return undefined;
    const user = ctx.user(request);
    if (page) {
      if (!user) return redirect(loginUrl(undefined, undefined));
      const acesso: Access = ctx.list?.of(user.id) ?? { situacao: "liberado" };
      if (acesso.situacao === "liberado") return redirect("/");
      if (closedPath(acesso) !== "/" + section) return redirect(closedPath(acesso));
      return render(request, { title: section === "banido" ? "Acesso suspenso" : "Waitlist", description: DESCRIPTIONS.waitlist, open: { "/api/waitlist": { status: 200, body: view(user, acesso) } } });
    }
    if (!user) return json({ erro: "Entre com o Discord para entrar na waitlist.", entrar: "/entrar" }, 401);
    if (!ctx.list) return json(view(user, { situacao: "liberado" }));
    if (request.method !== "POST") return json(view(user, ctx.list.of(user.id), ctx.list.inviteFor(user.id)));
    const result = ctx.list.join(user, (request.body as { motivo?: unknown } | null)?.motivo);
    return "erro" in result ? json({ erro: result.erro }, 503) : json(view(user, result));
  };
}
