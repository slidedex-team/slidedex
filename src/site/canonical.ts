/**
 * O endereço oficial do site (SITE_URL). Quem abre uma página pelo endereço antigo da Square vai para o oficial: o login
 * do Discord volta sempre para o SITE_URL, e o cookie do login só vale no endereço onde foi criado. A API e as imagens
 * continuam respondendo em qualquer endereço (o bot sincroniza por ela).
 */
export function canonicalRedirect(siteUrl: string | undefined, host: string | undefined, method: string, url: string): string | undefined {
  if (!siteUrl || !host || (method !== "GET" && method !== "HEAD")) return undefined;
  let official: URL;
  try {
    official = new URL(siteUrl);
  } catch {
    return undefined;
  }
  const asked = host.toLowerCase().split(":")[0];
  if (asked === official.hostname.toLowerCase() || !asked?.endsWith(".squareweb.app")) return undefined;
  if (url.startsWith("/api/") || url === "/api") return undefined;
  return official.origin + url;
}
