type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => Boolean(value) && typeof value === "object" && !Array.isArray(value);

const CONTENT_LIMIT = 2000;
const COMPONENTS_TEXT_LIMIT = 4000;

/** Onde o _ não é formatação: código, link e o que o Discord escreve entre < e > (emoji do app, menção, hora). */
const UNTOUCHED = /(\x60\x60\x60[\s\S]*?\x60\x60\x60|\x60[^\x60\n]*\x60|https?:\/\/[^\s)>]+|<[^<>\s]+>)/;

/**
 * O username do Discord aceita _ ("__ash__", "_leaf_"), que na mensagem viraria sublinhado ou itálico e sumiria do nome. O
 * bot só formata com asterisco: todo _ do texto é letra.
 */
export function literalUnderscores(text: string): string {
  if (!text.includes("_")) return text;
  return text
    .split(UNTOUCHED)
    .map((part, index) => (index % 2 ? part : part.replace(/(?<!\\)_/g, "\\_")))
    .join("");
}

/** O apelido do servidor aceita qualquer símbolo ("*~Ana~*", "||oi||"): sem os de formatação, o nome não quebra o negrito em volta. */
export const plainName = (name: string, fallback = "Treinador"): string => name.replace(/[*~|`\\]/g, "").trim() || fallback;

function literalComponent(component: unknown): unknown {
  if (!isObject(component)) return component;
  const next: Json = { ...component };
  if (next.type === 10 && typeof next.content === "string") next.content = literalUnderscores(next.content);
  if (Array.isArray(next.components)) next.components = next.components.map(literalComponent);
  return next;
}

function textLength(component: unknown): number {
  if (!isObject(component)) return 0;
  const own = component.type === 10 && typeof component.content === "string" ? component.content.length : 0;
  return own + (Array.isArray(component.components) ? component.components.reduce((sum: number, child) => sum + textLength(child), 0) : 0);
}

function literalMessage(message: Json): Json {
  const next: Json = { ...message };
  if (typeof next.content === "string") {
    const content = literalUnderscores(next.content);
    if (content.length <= CONTENT_LIMIT) next.content = content;
  }
  if (Array.isArray(next.components)) {
    const components = next.components.map(literalComponent);
    if (textLength({ components }) <= COMPONENTS_TEXT_LIMIT) next.components = components;
  }
  return next;
}

/** O corpo de uma mensagem ou da resposta de uma interação (a janela não tem markdown e fica como está). */
export function literalPayload(body: unknown, route: string): unknown {
  if (!isObject(body) || !/^\/(channels|interactions|webhooks)\//.test(route)) return body;
  if (!/^\/interactions\/[^/]+\/[^/]+\/callback/.test(route)) return literalMessage(body);
  return isObject(body.data) && !("title" in body.data) ? { ...body, data: literalMessage(body.data) } : body;
}

interface QueuedRequest {
  fullRoute: string;
  body?: unknown;
}

/** Liga na saída do bot: nenhum nome de pessoa vira formatação. */
export function installLiteralNames(rest: { queueRequest(request: never): Promise<unknown> }): void {
  const target = rest as unknown as { queueRequest(request: QueuedRequest): Promise<unknown> };
  const original = target.queueRequest.bind(target);
  target.queueRequest = (request: QueuedRequest) => original(request.body === undefined ? request : { ...request, body: literalPayload(request.body, request.fullRoute) });
}
