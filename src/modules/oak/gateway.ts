/** O AI Gateway da Square Cloud (compatível com a API de chat da OpenAI). */
export const GATEWAY_URL = "https://api.squarecloud.app/v2/ai/chat/completions";
export const GATEWAY_MODEL = "cubic";

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface GatewayOptions {
  key: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
  url?: string;
  model?: string;
  temperature?: number;
  maxTokens?: number;
}

/** Um erro do gateway sem nada da chave: só o status e um pedaço da resposta. */
export class GatewayError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "GatewayError";
  }
}

/**
 * Uma resposta do modelo. Vai sem ferramentas (tools vazio e tool_choice none, para o gateway não pesquisar na web);
 * se o gateway recusar esses campos (400), tenta uma vez sem eles. Passou do tempo, aborta.
 */
export async function chatCompletion(messages: ChatMessage[], options: GatewayOptions): Promise<string> {
  const doFetch = options.fetch ?? fetch;
  const base = { model: options.model ?? GATEWAY_MODEL, messages, temperature: options.temperature ?? 0.2, max_tokens: options.maxTokens ?? 300 };
  const signal = AbortSignal.timeout(options.timeoutMs ?? 20_000);
  const send = (body: object) =>
    doFetch(options.url ?? GATEWAY_URL, {
      method: "POST",
      headers: { Authorization: "Bearer " + options.key, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
  let response = await send({ ...base, tools: [], tool_choice: "none" });
  if (response.status === 400) response = await send(base);
  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).replace(/\s+/g, " ").slice(0, 200);
    throw new GatewayError("gateway respondeu " + response.status + (detail ? ": " + detail : ""), response.status);
  }
  const data = (await response.json()) as { choices?: { message?: { content?: unknown } }[] };
  const content = data.choices?.[0]?.message?.content;
  if (typeof content !== "string") throw new GatewayError("resposta sem texto");
  return content;
}
