/**
 * Os emojis em pixel: o bot não manda emoji do sistema (o do Windows, do celular). Cada emoji que aparece nos textos vira
 * o app emoji do bot com o mesmo desenho em pixel, no estilo do GBA: os do jogo quando o FireRed tem um igual (o Town
 * Map, a Repel, o Pokémon Center, o PSN) e, para o resto, o desenho em pixel feito a partir dele (npm run emojis:setup,
 * grupo pixel). A troca é feita uma vez só, na saída para o Discord (installPixelEmojis): o texto, os botões e os menus.
 * Onde o Discord não mostra app emoji (título de janela, texto cinza de menu, nome de tópico), o emoji sai.
 */

/** Um emoji: o símbolo (com o seletor de variação e as junções ZWJ). Os do jogo (♂, ♀) também entram. */
export const EMOJI_SEQUENCE = /\p{Extended_Pictographic}\uFE0F?(?:\u200D\p{Extended_Pictographic}\uFE0F?)*/gu;

/** Símbolos que são texto e ficam como estão (marcas, pontuação e os símbolos do texto do jogo, como o ✕ de "não tem efeito" junto do ◎ e do △). */
const KEEP_AS_TEXT = new Set(["©", "®", "™", "‼", "⁉", "〰", "〽", "✕", "✚"]);

/** Emojis que usam o mesmo desenho. */
const ALIASES: Record<string, string> = {
  "✖": "❌",
  "✔": "✅",
  "❔": "❓",
};

/** Os que o jogo já tem como app emoji (item, prédio, status): o desenho do FireRed no lugar do desenho em pixel. */
export const GAME_EMOJIS: Record<string, string> = {
  "🗺": "i_town_map",
  "📺": "i_teachy_tv",
  "🫙": "i_powder_jar",
  "💿": "i_tm_case",
  "🫐": "i_oran_berry",
  "🍓": "i_razz_berry",
  "🎣": "i_old_rod",
  "🪙": "i_coin_case",
  "🧸": "i_poke_doll",
  "🪨": "i_hard_stone",
  "🦴": "i_thick_club",
  "🧴": "i_repel",
  "🎯": "i_safari_ball",
  "🏥": "place_pokecenter",
  "🏪": "place_mart",
  "🏟": "place_gym",
  "🏠": "place_house",
  "🔬": "place_lab",
  "✉": "i_orange_mail",
  "🍬": "i_pokeblock_case",
  "🐦": "p_85",
  "☠": "s_psn",
  "😵": "s_fnt",
};

/** Se o símbolo vira emoji em pixel (as marcas como © ficam como texto). */
export const isPixelEmoji = (sequence: string): boolean => !KEEP_AS_TEXT.has(sequence.replace(/️/g, ""));

/** O emoji sem o seletor de variação (o FE0F), como ele é guardado nas tabelas. */
export const bareEmoji = (sequence: string): string => sequence.replace(/\uFE0F/g, "");

/** O nome do app emoji em pixel de um emoji ("e_26a0" para o ⚠️; os do jogo usam o nome deles). */
export function pixelEmojiName(sequence: string): string {
  const bare = bareEmoji(sequence);
  const base = ALIASES[bare] ?? bare;
  return GAME_EMOJIS[base] ?? "e_" + [...base].map((char) => char.codePointAt(0)!.toString(16)).join("_");
}

/** Os emojis que ganham desenho em pixel (os do jogo já existem): o que o grupo pixel do npm run emojis:setup gera. */
export function needsPixelArt(sequence: string): boolean {
  const bare = bareEmoji(sequence);
  return !KEEP_AS_TEXT.has(bare) && !GAME_EMOJIS[ALIASES[bare] ?? bare];
}

/** Os emojis de um texto, sem repetir. */
export function emojisIn(text: string): string[] {
  return [...new Set([...text.matchAll(EMOJI_SEQUENCE)].map((match) => bareEmoji(match[0])).filter((emoji) => !KEEP_AS_TEXT.has(emoji)))];
}

/** Dá o app emoji ("<:e_26a0:123>") de um emoji, ou nada se o bot ainda não tem esse desenho. */
export type PixelResolver = (sequence: string) => string | undefined;

/** Troca os emojis do texto pelos em pixel (fora de trechos de código, onde app emoji não aparece). */
export function pixelText(text: string, resolve: PixelResolver): string {
  return text
    .split(/(\x60\x60\x60[\s\S]*?\x60\x60\x60|\x60[^\x60\n]*\x60)/)
    .map((part, index) => (index % 2 ? part : part.replace(EMOJI_SEQUENCE, (emoji) => (KEEP_AS_TEXT.has(bareEmoji(emoji)) ? emoji : (resolve(emoji) ?? emoji)))))
    .join("");
}

/** Tira os emojis (onde o Discord não mostra app emoji): "🎮 Jogo" vira "Jogo". Os ♂ e ♀ dos nomes ficam. */
export function stripEmoji(text: string): string {
  const stripped = text.replace(EMOJI_SEQUENCE, (emoji) => (KEEP_AS_TEXT.has(bareEmoji(emoji)) || emoji === "♂" || emoji === "♀" ? emoji : "")).replace(/ {2,}/g, " ").trim();
  return stripped || text;
}

/** O emoji do botão ou da opção de menu: { name: "⚔️" } vira { id, name } do app emoji em pixel. */
function pixelComponentEmoji(emoji: unknown, resolve: PixelResolver): unknown {
  const value = emoji as { id?: string | null; name?: string | null } | null | undefined;
  if (!value || value.id || !value.name) return emoji;
  const match = /^<(a?):(\w+):(\d+)>$/.exec(resolve(value.name) ?? "");
  return match ? { id: match[3], name: match[2], animated: Boolean(match[1]) } : emoji;
}

/** Um rótulo que começa com emoji ("🎒 Mochila"): o emoji vai para o campo de emoji (que aceita app emoji) e sai do texto. */
function splitLabel(label: string): { emoji?: string; label: string } {
  // o emoji no começo ou, sem ele, no fim ("Próxima página ▶"): no botão, ele vai para o lugar do emoji
  const match = /^\s*(\p{Extended_Pictographic}\uFE0F?(?:\u200D\p{Extended_Pictographic}\uFE0F?)*)\s*/u.exec(label);
  const end = match ? undefined : /\s*(\p{Extended_Pictographic}\uFE0F?(?:\u200D\p{Extended_Pictographic}\uFE0F?)*)\s*$/u.exec(label);
  if (end && !KEEP_AS_TEXT.has(bareEmoji(end[1]!)) && end[1] !== "♂" && end[1] !== "♀") return { emoji: end[1], label: stripEmoji(label.slice(0, end.index)) };
  if (!match || KEEP_AS_TEXT.has(bareEmoji(match[1]!)) || match[1] === "♂" || match[1] === "♀") return { label: stripEmoji(label) };
  const rest = stripEmoji(label.slice(match[0].length));
  return { emoji: match[1], label: rest };
}

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => Boolean(value) && typeof value === "object" && !Array.isArray(value);

/** Botão (2) e opção de menu: o emoji em pixel; o rótulo sem emoji. */
function pixelChoice(item: Json, resolve: PixelResolver): Json {
  const next: Json = { ...item };
  if (typeof next.label === "string") {
    const { emoji, label } = splitLabel(next.label);
    if (emoji && !next.emoji && label) {
      next.emoji = { name: emoji };
      next.label = label;
    } else next.label = label || next.label;
  }
  if (next.emoji) next.emoji = pixelComponentEmoji(next.emoji, resolve);
  if (typeof next.description === "string") next.description = stripEmoji(next.description);
  return next;
}

/** Os componentes (os de sempre e os V2): texto com emoji em pixel; rótulos, descrições e textos cinza sem emoji. */
function pixelComponent(component: unknown, resolve: PixelResolver, texts = true): unknown {
  if (!isObject(component)) return component;
  const next: Json = { ...component };
  if (next.type === 10 && typeof next.content === "string" && texts) next.content = pixelText(next.content, resolve);
  if (next.type === 2) Object.assign(next, pixelChoice(next, resolve));
  if (typeof next.placeholder === "string") next.placeholder = stripEmoji(next.placeholder);
  if (next.type === 4 || next.type === 18) {
    if (typeof next.label === "string") next.label = stripEmoji(next.label);
    if (typeof next.description === "string") next.description = stripEmoji(next.description);
  }
  if (Array.isArray(next.options)) next.options = next.options.map((option) => (isObject(option) ? pixelChoice(option, resolve) : option));
  if (Array.isArray(next.components)) next.components = next.components.map((child) => pixelComponent(child, resolve, texts));
  if (next.component) next.component = pixelComponent(next.component, resolve, texts);
  if (next.accessory) next.accessory = pixelComponent(next.accessory, resolve, texts);
  return next;
}

function pixelEmbed(embed: unknown, resolve: PixelResolver): unknown {
  if (!isObject(embed)) return embed;
  const next: Json = { ...embed };
  if (typeof next.title === "string") next.title = stripEmoji(next.title);
  if (typeof next.description === "string") next.description = pixelText(next.description, resolve);
  if (isObject(next.footer) && typeof next.footer.text === "string") next.footer = { ...next.footer, text: stripEmoji(next.footer.text) };
  if (isObject(next.author) && typeof next.author.name === "string") next.author = { ...next.author, name: stripEmoji(next.author.name) };
  if (Array.isArray(next.fields))
    next.fields = next.fields.map((field) => (isObject(field) ? { ...field, ...(typeof field.name === "string" ? { name: stripEmoji(field.name) } : {}), ...(typeof field.value === "string" ? { value: pixelText(field.value, resolve) } : {}) } : field));
  return next;
}

/** Os limites do Discord: com o emoji em pixel (uns 30 caracteres cada) a mensagem não pode passar deles. */
const CONTENT_LIMIT = 2000;
const COMPONENTS_TEXT_LIMIT = 4000;

function textLength(components: unknown): number {
  if (!Array.isArray(components)) return 0;
  let total = 0;
  for (const component of components) {
    if (!isObject(component)) continue;
    if (component.type === 10 && typeof component.content === "string") total += component.content.length;
    total += textLength(component.components);
    if (component.accessory) total += textLength([component.accessory]);
  }
  return total;
}

/** Uma mensagem (ou a resposta de uma interação): o conteúdo, os embeds e os componentes. */
function pixelMessage(message: Json, resolve: PixelResolver): Json {
  const next: Json = { ...message };
  if (typeof next.content === "string") {
    const content = pixelText(next.content, resolve);
    next.content = content.length <= CONTENT_LIMIT ? content : next.content;
  }
  if (Array.isArray(next.embeds)) next.embeds = next.embeds.map((embed) => pixelEmbed(embed, resolve));
  if (Array.isArray(next.components)) {
    const components = next.components.map((component) => pixelComponent(component, resolve));
    // passou do limite de texto: os textos ficam com o emoji de antes (os botões e menus continuam em pixel)
    next.components = textLength(components) <= Math.max(COMPONENTS_TEXT_LIMIT, textLength(next.components)) ? components : next.components.map((component) => pixelComponent(component, resolve, false));
  }
  if (typeof next.title === "string") next.title = stripEmoji(next.title);
  if (Array.isArray(next.choices)) next.choices = next.choices.map((choice) => (isObject(choice) && typeof choice.name === "string" ? { ...choice, name: stripEmoji(choice.name) } : choice));
  return next;
}

/**
 * O corpo de um pedido ao Discord com os emojis trocados: mensagens, respostas de interação (com a janela do modal) e o
 * nome de tópicos e canais. Os comandos de barra e os app emojis não passam por aqui.
 */
export function pixelPayload(body: unknown, route: string, resolve: PixelResolver): unknown {
  if (!isObject(body) || !/^\/(channels|interactions|webhooks)\//.test(route)) return body;
  if (/^\/interactions\/[^/]+\/[^/]+\/callback/.test(route)) return isObject(body.data) ? { ...body, data: pixelMessage(body.data, resolve) } : body;
  const next = pixelMessage(body, resolve);
  if (typeof next.name === "string" && /^\/channels\/\d+(\/messages\/\d+)?(\/threads)?$/.test(route)) next.name = stripEmoji(next.name);
  return next;
}

/** A reação ("/channels/1/messages/2/reactions/%E2%9A%94/@me"): o emoji do sistema vira o app emoji em pixel (nome:id). */
export function pixelRoute(route: string, resolve: PixelResolver): string {
  return route.replace(/(\/reactions\/)([^/]+)/, (whole, start: string, encoded: string) => {
    let emoji: string;
    try {
      emoji = decodeURIComponent(encoded);
    } catch {
      return whole;
    }
    const match = /^<a?:(\w+):(\d+)>$/.exec(resolve(emoji) ?? "");
    return match ? start + encodeURIComponent(match[1] + ":" + match[2]) : whole;
  });
}

/** O pedido do REST do discord.js (só o que importa aqui). */
interface QueuedRequest {
  fullRoute: string;
  body?: unknown;
}

/** Liga a troca na saída do bot: todo pedido que o REST faz passa pelo pixelPayload. */
export function installPixelEmojis(rest: { queueRequest(request: never): Promise<unknown> }, resolve: PixelResolver): void {
  const target = rest as unknown as { queueRequest(request: QueuedRequest): Promise<unknown> };
  const original = target.queueRequest.bind(target);
  target.queueRequest = (request: QueuedRequest) => {
    const fullRoute = pixelRoute(request.fullRoute, resolve);
    return original({ ...request, fullRoute, ...(request.body === undefined ? {} : { body: pixelPayload(request.body, request.fullRoute, resolve) }) });
  };
}
