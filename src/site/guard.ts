import type { IncomingMessage } from "node:http";
import { isIPv6 } from "node:net";

/**
 * A porta do servidor: o que cada pedido precisa passar antes de chegar às rotas. O endereço que dá para ler, o pedido
 * que vem do próprio site e o ritmo de cada um (por conta ou, sem conta, por IP).
 */

/** O endereço pedido (undefined: não dá para ler, e o pedido é recusado sem derrubar o site). */
export function requestUrl(request: Pick<IncomingMessage, "url">): URL | undefined {
  const target = request.url ?? "/";
  if (!target.startsWith("/") || target.length > 4000) return undefined;
  try {
    return new URL("http://localhost" + target);
  } catch {
    return undefined;
  }
}

const hostOf = (url: string | undefined) => {
  try {
    return url ? new URL(url).host.toLowerCase() : undefined;
  } catch {
    return undefined;
  }
};

/** O pedido que muda algo veio de uma página deste site (sem Origin não é um navegador: o bot manda assim). */
export function sameOrigin(headers: IncomingMessage["headers"], siteUrl: string | undefined): boolean {
  if (headers["sec-fetch-site"] === "cross-site") return false;
  if (!headers.origin) return true;
  const from = hostOf(headers.origin);
  return from !== undefined && (from === headers.host?.toLowerCase() || from === hostOf(siteUrl));
}

/** De onde veio: o IP que a Cloudflare viu ou o da conexão. No IPv6 vale a rede (/64), que é de uma casa só. */
export function clientIp(request: Pick<IncomingMessage, "headers" | "socket">): string {
  const ip = request.headers["cf-connecting-ip"]?.toString() ?? request.socket.remoteAddress ?? "?";
  if (!isIPv6(ip) || ip.startsWith("::ffff:")) return ip;
  const [head = "", tail] = ip.split("::");
  const start = head.split(":").filter(Boolean);
  const end = tail === undefined ? [] : tail.split(":").filter(Boolean);
  const groups = tail === undefined ? start : [...start, ...Array<string>(Math.max(0, 8 - start.length - end.length)).fill("0"), ...end];
  return groups.slice(0, 4).join(":") + "::/64";
}

/** Um balde de fichas para cada chave: `burst` de uma vez e, depois, `perSecond` por segundo. */
export class Pace {
  private readonly buckets = new Map<string, { left: number; at: number }>();

  constructor(
    private readonly burst: number,
    private readonly perSecond: number,
    private readonly keep = 20_000,
  ) {}

  /** Gasta uma ficha. 0: pode passar; senão, em quantos segundos tentar de novo. */
  take(key: string, now = Date.now()): number {
    const known = this.buckets.get(key);
    const left = Math.min(this.burst, (known?.left ?? this.burst) + ((now - (known?.at ?? now)) / 1000) * this.perSecond);
    const ok = left >= 1;
    this.buckets.delete(key);
    this.buckets.set(key, { left: ok ? left - 1 : left, at: now });
    if (this.buckets.size > this.keep) this.buckets.delete(this.buckets.keys().next().value!);
    return ok ? 0 : Math.max(1, Math.ceil((1 - left) / this.perSecond));
  }
}

/**
 * Os limites do site. Uma página do mapa pede centenas de blocos de uma vez e muita gente de celular divide o mesmo IP:
 * eles seguram um robô, não uma pessoa. O bot (com o token) não passa por aqui.
 */
export const createLimits = () => ({
  /** Qualquer pedido de quem entrou. */
  account: new Pace(1500, 60),
  /** Qualquer pedido sem conta, por IP (uma operadora inteira pode sair por um só). */
  ip: new Pace(4000, 200),
  /** Entrar com o Discord, por IP: cada volta faz três pedidos ao Discord. */
  login: new Pace(60, 1),
  /** O que muda algo (viagem, visual, Box, waitlist), por conta, pelo POST ou pelo ao vivo. */
  change: new Pace(30, 2),
});

export type Limits = ReturnType<typeof createLimits>;
