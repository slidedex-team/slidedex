import type { IncomingMessage, ServerResponse } from "node:http";
import { createReadStream } from "node:fs";
import { pipeline } from "node:stream";
import { gzipSync } from "node:zlib";
import { THEME_BOOT_HASH } from "./shell.js";

/** A resposta pronta de uma rota (o corpo já comprimido quando é texto). */
export interface Reply {
  status: number;
  type: string;
  body: Buffer;
  gzip?: Buffer;
  cache: string;
  headers?: Record<string, string | string[]>;
  /** Arquivo grande (o trailer): sai do disco aos pedaços, no lugar do body, e aceita Range. */
  file?: { path: string; size: number };
}

export interface SiteRequest {
  method: string;
  pathname: string;
  search: URLSearchParams;
  cookies: Record<string, string>;
  authorization?: string;
  body?: unknown;
  /** Aborta quando a conexão fecha (a busca pendurada do bot não entrega pedidos para ninguém). */
  signal?: AbortSignal;
}

/** Uma rota: responde se o endereço é dela, senão devolve undefined e a próxima tenta. */
export type Route = (request: SiteRequest, parts: string[]) => Promise<Reply | undefined> | Reply | undefined;

export const HTML_CACHE = "public, max-age=300";
export const ASSET_CACHE = "public, max-age=86400";
export const IMMUTABLE = "public, max-age=31536000, immutable";
export const PRIVATE = "private, no-store";

export function textReply(body: string, type: string, status = 200, cache = HTML_CACHE): Reply {
  const buffer = Buffer.from(body, "utf8");
  return { status, type, body: buffer, gzip: gzipSync(buffer), cache };
}

export const htmlReply = (body: string, status = 200, cache = HTML_CACHE) => textReply(body, "text/html; charset=utf-8", status, cache);
export const json = (data: unknown, status = 200) => textReply(JSON.stringify(data), "application/json; charset=utf-8", status, PRIVATE);
export const png = (body: Buffer, cache = ASSET_CACHE): Reply => ({ status: 200, type: "image/png", body, cache });
export const redirect = (location: string, cookies: string[] = []): Reply => ({ status: 302, type: "text/plain; charset=utf-8", body: Buffer.from(""), cache: "no-store", headers: { location, ...(cookies.length ? { "set-cookie": cookies } : {}) } });

/** O pedaço pedido no Range ("bytes=0-99", "bytes=100-" ou "bytes=-100"); undefined: o arquivo todo; null: fora do arquivo. */
export function byteRange(header: string | undefined, size: number): { start: number; end: number } | undefined | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header ?? "");
  if (!match || (!match[1] && !match[2])) return undefined;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  return start > end ? null : { start, end };
}

function sendFile(request: IncomingMessage, response: ServerResponse, reply: Reply, file: { path: string; size: number }): void {
  const range = byteRange(request.headers.range, file.size);
  const headers = { "content-type": reply.type, "cache-control": reply.cache, "accept-ranges": "bytes", "x-content-type-options": "nosniff" };
  if (range === null) {
    response.writeHead(416, { ...headers, "content-range": "bytes */" + file.size }).end();
    return;
  }
  const { start, end } = range ?? { start: 0, end: file.size - 1 };
  response.writeHead(range ? 206 : 200, { ...headers, "content-length": end - start + 1, ...(range ? { "content-range": "bytes " + start + "-" + end + "/" + file.size } : {}) });
  if (request.method === "HEAD") response.end();
  else pipeline(createReadStream(file.path, { start, end }), response, () => undefined);
}

/** O que o navegador pode fazer com as páginas: só o código deste site roda, e nenhum outro site as abre por dentro. */
export function pagePolicy(siteUrl: string | undefined): string {
  let live = "";
  try {
    live = siteUrl ? " wss://" + new URL(siteUrl).host : "";
  } catch {
    /* sem um endereço oficial, vale o da própria página */
  }
  return [
    "default-src 'self'",
    "script-src 'self' '" + THEME_BOOT_HASH + "'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://cdn.discordapp.com",
    "connect-src 'self'" + live,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

const PAGE_HEADERS = {
  "content-security-policy": pagePolicy(process.env.SITE_URL),
  "x-frame-options": "DENY",
  "cross-origin-opener-policy": "same-origin",
  "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
};

export function send(request: IncomingMessage, response: ServerResponse, reply: Reply): void {
  if (reply.file) return sendFile(request, response, reply, reply.file);
  const gzip = reply.gzip && /\bgzip\b/.test(String(request.headers["accept-encoding"] ?? ""));
  const body = gzip ? reply.gzip! : reply.body;
  const { vary: extra, ...headers } = reply.headers ?? {};
  const vary = [...(reply.gzip ? ["accept-encoding"] : []), ...(extra ? [extra].flat() : [])].join(", ");
  response.writeHead(reply.status, {
    "content-type": reply.type,
    "content-length": body.length,
    "cache-control": reply.cache,
    "x-content-type-options": "nosniff",
    "referrer-policy": "same-origin",
    ...(reply.type.startsWith("text/html") ? PAGE_HEADERS : {}),
    ...(gzip ? { "content-encoding": "gzip" } : {}),
    ...(vary ? { vary } : {}),
    ...headers,
  });
  response.end(request.method === "HEAD" ? undefined : body);
}

/** Pedido que não dá para ler (corpo que não é JSON, ou grande demais: 413): responde o código, sem registrar como erro. */
export class BadRequest extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

/** Quanto cabe num pedido: o bot manda o progresso de muita gente de uma vez; o navegador, só a ação de um botão. */
export const BOT_BODY = 16_000_000;
export const BROWSER_BODY = 16_000;

export async function readBody(request: IncomingMessage, limit = BROWSER_BODY): Promise<unknown> {
  if (Number(request.headers["content-length"]) > limit) throw new BadRequest("Corpo grande demais", 413);
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += (chunk as Buffer).length;
    if (size > limit) throw new BadRequest("Corpo grande demais", 413);
    chunks.push(chunk as Buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  } catch {
    throw new BadRequest("Corpo não é JSON");
  }
}
