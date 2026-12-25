import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Login com o Discord (OAuth2 com os escopos identify e guilds: o site confere se a pessoa está no servidor) e a sessão
 * num cookie assinado.
 */
export interface SiteUser {
  id: string;
  name: string;
  avatar: string | null;
  /** Os servidores do bot em que a pessoa está (conferidos no login): o site mostra os nomes de quem divide algum. */
  guilds?: string[];
}

export interface AuthConfig {
  clientId: string;
  clientSecret: string;
  siteUrl: string;
  sessionSecret: string;
}

export const SESSION_COOKIE = "sd_sessao";
export const STATE_COOKIE = "sd_estado";
const SESSION_DAYS = 30;
/** Sessões de antes da conferência do servidor (só identify) não valem mais: a pessoa entra de novo. */
const SESSION_VERSION = 2;

export function authConfig(env: NodeJS.ProcessEnv = process.env): AuthConfig | undefined {
  const clientId = env.DISCORD_CLIENT_ID;
  const clientSecret = env.DISCORD_CLIENT_SECRET;
  if (!clientId || !clientSecret) return undefined;
  const siteUrl = (env.SITE_URL ?? "https://slidedex.squareweb.app").replace(/\/$/, "");
  const sessionSecret = env.SITE_SESSION_SECRET || createHmac("sha256", clientSecret).update("slidedex-site-session").digest("hex");
  return { clientId, clientSecret, siteUrl, sessionSecret };
}

export const redirectUri = (config: AuthConfig) => config.siteUrl + "/entrar/discord";

/** O endereço do Discord para entrar; prompt "consent" mostra a tela de autorização (dá para trocar de conta nela). */
export function authorizeUrl(config: AuthConfig, state: string, prompt: "none" | "consent" = "none"): string {
  const params = new URLSearchParams({ client_id: config.clientId, response_type: "code", redirect_uri: redirectUri(config), scope: "identify guilds", state, prompt });
  return "https://discord.com/oauth2/authorize?" + params.toString();
}

export const newState = () => randomBytes(18).toString("base64url");

/** Quanto o login espera cada resposta do Discord. */
const DISCORD_WAIT_MS = 10_000;

/** Troca o código do Discord pelo usuário (id, nome e avatar) e os ids dos servidores em que ele está. */
export async function exchangeCode(config: AuthConfig, code: string): Promise<SiteUser & { guilds: string[] }> {
  const tokenResponse = await fetch("https://discord.com/api/oauth2/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret, grant_type: "authorization_code", code, redirect_uri: redirectUri(config) }),
    signal: AbortSignal.timeout(DISCORD_WAIT_MS),
  });
  if (!tokenResponse.ok) throw new Error("Discord recusou o código (" + tokenResponse.status + ")");
  const token = (await tokenResponse.json()) as { access_token: string; token_type: string };
  const userResponse = await fetch("https://discord.com/api/users/@me", { headers: { authorization: token.token_type + " " + token.access_token }, signal: AbortSignal.timeout(DISCORD_WAIT_MS) });
  if (!userResponse.ok) throw new Error("Não deu para ler o usuário do Discord (" + userResponse.status + ")");
  const user = (await userResponse.json()) as { id: string; username: string; global_name?: string | null; avatar?: string | null };
  const guildResponse = await fetch("https://discord.com/api/users/@me/guilds", { headers: { authorization: token.token_type + " " + token.access_token }, signal: AbortSignal.timeout(DISCORD_WAIT_MS) });
  if (!guildResponse.ok) throw new Error("Não deu para ler os servidores do Discord (" + guildResponse.status + ")");
  const guilds = ((await guildResponse.json()) as { id?: unknown }[]).flatMap((guild) => (typeof guild.id === "string" ? [guild.id] : []));
  return { id: user.id, name: user.global_name || user.username, avatar: user.avatar ?? null, guilds };
}

function sign(secret: string, payload: string): string {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

export function sessionCookie(config: AuthConfig, user: SiteUser): string {
  const payload = Buffer.from(JSON.stringify({ ...user, v: SESSION_VERSION, exp: Date.now() + SESSION_DAYS * 86_400_000 })).toString("base64url");
  return cookie(SESSION_COOKIE, payload + "." + sign(config.sessionSecret, payload), SESSION_DAYS * 86_400);
}

export function readSession(config: AuthConfig | undefined, cookies: Record<string, string>): SiteUser | undefined {
  const value = cookies[SESSION_COOKIE];
  if (!config || !value) return undefined;
  const [payload, signature] = value.split(".");
  if (!payload || !signature) return undefined;
  const expected = Buffer.from(sign(config.sessionSecret, payload));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return undefined;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as SiteUser & { exp: number; v?: number };
    if (!data.id || data.exp < Date.now() || data.v !== SESSION_VERSION) return undefined;
    const guilds = Array.isArray(data.guilds) ? data.guilds.filter((guild): guild is string => typeof guild === "string").slice(0, 50) : [];
    return { id: data.id, name: data.name, avatar: data.avatar ?? null, ...(guilds.length ? { guilds } : {}) };
  } catch {
    return undefined;
  }
}

export function cookie(name: string, value: string, maxAge: number): string {
  return name + "=" + value + "; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=" + maxAge;
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  for (const part of (header ?? "").split(";")) {
    const index = part.indexOf("=");
    if (index > 0) result[part.slice(0, index).trim()] = part.slice(index + 1).trim();
  }
  return result;
}

/** Os servidores que dão acesso ao site: DISCORD_GUILD_ID (um ou vários, separados por vírgula). */
export function memberGuilds(env: NodeJS.ProcessEnv = process.env): string[] {
  return (env.DISCORD_GUILD_ID ?? "").split(",").map((id) => id.trim()).filter((id) => /^\d{5,25}$/.test(id));
}

export function avatarUrl(user: SiteUser): string {
  if (user.avatar) return "https://cdn.discordapp.com/avatars/" + user.id + "/" + user.avatar + ".png?size=64";
  return "https://cdn.discordapp.com/embed/avatars/" + Number((BigInt(user.id) >> 22n) % 6n) + ".png";
}
