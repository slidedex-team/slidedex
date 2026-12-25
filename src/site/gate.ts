import type { Access } from "./access.js";
import { cookie, SESSION_COOKIE } from "./auth.js";
import { json, redirect, type Reply, type SiteRequest } from "./http.js";

/**
 * O site só abre para quem entrou com o Discord e está na lista do teste fechado ou, sem ela, num servidor permitido
 * (ctx.access). A waitlist e a tela de banido abrem para qualquer conta que entrou (routes/access.ts confere). Ficam abertos só o
 * tutorial (as telas gravadas do bot, sem nada de ninguém), a tela de entrar e o que ela usa: entrar, a ida e a volta do Discord, sair, a saúde (a Square confere), os arquivos de /static,
 * a fonte do jogo, o trailer e as imagens fixas do jogo que não contam nada da partida de ninguém (Pokémon, itens e os emojis em pixel). O bot passa
 * com o SITE_SYNC_TOKEN (envio do progresso, pedidos de viagem, resultados, acontecimentos e a imagem da viagem).
 */
export function isOpen(parts: string[]): boolean {
  const [section, slug] = parts;
  if (section === "entrar") return parts.length === 1 || ((slug === "ir" || slug === "discord") && parts.length === 2);
  if (section === "waitlist" || section === "banido") return parts.length === 1;
  if (section === "api") return slug === "waitlist" && parts.length === 2;
  if (section === "sair" || section === "saude" || section === "tutorial") return parts.length === 1;
  if (section === "static") return parts.length >= 2;
  if (section === "trailer") return parts.length === 2;
  if (section === "fonte") return slug === "frlg.ttf" && parts.length === 2;
  if (section === "img") return ((slug === "acesso" || slug === "tutorial") && parts.length === 3) || ((slug === "item" || slug === "emoji") && parts.length === 3) || (slug === "pokemon" && parts.length === 4);
  return false;
}

/** Volta segura depois de entrar: só caminhos deste site (nada de //outro.site, \\ ou a própria tela de entrar). */
export function safeReturn(value: string | null | undefined): string | undefined {
  if (!value || value.length > 500 || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\") || /[\u0000-\u001f\\]/.test(value)) return undefined;
  let url: URL;
  try {
    url = new URL(value, "http://site");
  } catch {
    return undefined;
  }
  if (url.host !== "site" || /^\/(entrar|sair|waitlist|banido)(\/|$)/.test(url.pathname) || url.pathname.startsWith("/api/") || url.pathname.startsWith("/img/")) return undefined;
  return url.pathname + url.search;
}

/** O endereço pedido, para voltar depois de entrar. */
export const askedPath = (request: SiteRequest) => request.pathname + (request.search.size ? "?" + request.search.toString() : "");

/** O endereço da tela de entrar com o motivo e a volta. */
export function loginUrl(erro: string | undefined, back: string | undefined): string {
  const params = new URLSearchParams();
  if (erro && erro !== "entrar") params.set("erro", erro);
  if (back && back !== "/") params.set("volta", back);
  const query = params.toString();
  return "/entrar" + (query ? "?" + query : "");
}

/** A tela de quem entrou com o Discord mas não está liberado. */
export const closedPath = (acesso: Access) => (acesso.situacao === "banido" ? "/banido" : "/waitlist");

/** Quem entrou mas não está liberado: as páginas mandam para a tela dele; a API e as imagens dizem 403, sem contar o motivo. */
export function closed(request: SiteRequest, parts: string[], acesso: Access): Reply {
  const tela = closedPath(acesso);
  if (parts[0] === "api" || parts[0] === "img" || request.method !== "GET") return json({ erro: "O SlideDex está em teste fechado e a sua conta não está liberada.", tela }, 403);
  return redirect(tela);
}

/** O que responde quem ainda não pode abrir: as páginas mandam para a tela de entrar; a API e as imagens dizem 401. */
export function denied(request: SiteRequest, parts: string[], erro: "entrar" | "expirou" | "servidor"): Reply {
  // a sessão que não vale mais sai (quem não está no servidor entra com outra conta)
  const clear = erro === "entrar" ? [] : [cookie(SESSION_COOKIE, "", 0)];
  const [section] = parts;
  if (section === "api" || section === "img" || section === "fonte" || request.method !== "GET") {
    const reply = json({ erro: erro === "servidor" ? "Essa conta não está no servidor do SlideDex." : "Entre com o Discord para abrir o SlideDex.", entrar: loginUrl(erro, undefined) }, 401);
    return clear.length ? { ...reply, headers: { "set-cookie": clear } } : reply;
  }
  return redirect(loginUrl(erro, safeReturn(askedPath(request))), clear);
}

/** O que exige login nunca fica guardado na CDN: privado (o navegador da pessoa ainda guarda o que tem versão). */
export function privatize(reply: Reply): Reply {
  const cache = /\b(private|no-store)\b/.test(reply.cache) ? reply.cache : reply.cache.startsWith("public") ? reply.cache.replace(/^public/, "private") : "private, " + reply.cache;
  return { ...reply, cache, headers: { ...reply.headers, vary: "cookie" } };
}
