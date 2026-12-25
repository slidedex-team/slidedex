import type { Container } from "../../core/container.js";
import { idsOf } from "../access/commands.js";
import { parseDuration } from "../moderation/moderation.js";
import { giftLines, sendGift, type GiftContent } from "./gifts.js";

const MAX_PEOPLE = 25;
const MAX_ITEMS = 10;
const TITLE_MAX = 60;
const titleOf = (reason: string) => reason.replace(/[*_`~|<>@#[\]\\\s]+/g, " ").trim().slice(0, TITLE_MAX);

/** "3200, poke ball 5, rare candy": um número sozinho é dinheiro; o resto é item, com a quantidade no fim. */
function parseContent(container: Pick<Container, "gameData">, text: string): { content: Omit<GiftContent, "title"> } | { error: string } {
  let money = 0;
  const items = new Map<string, number>();
  for (const part of text.split(",").map((entry) => entry.trim()).filter(Boolean)) {
    if (/^₽?\s*\d[\d.]*$/.test(part)) {
      money += Number(part.replace(/[^\d]/g, ""));
      continue;
    }
    const [, name = part, amount] = /^(.*\S)\s+[x×]?(\d+)$/i.exec(part) ?? [];
    const item = container.gameData.item(name);
    if (!item) return { error: "Não achei o item **" + name.replace(/[*_`~|<>@]/g, "").slice(0, 40) + "**." };
    items.set(item.name, (items.get(item.name) ?? 0) + (amount ? Number(amount) : 1));
  }
  if (!money && !items.size) return { error: "Diga o que vem no presente." };
  if (money > 999_999) return { error: "O dinheiro de um presente vai até ₽999.999." };
  if (items.size > MAX_ITEMS || [...items.values()].some((quantity) => quantity < 1 || quantity > 999)) return { error: "Um presente leva até " + MAX_ITEMS + " itens diferentes, de 1 a 999 de cada." };
  return { content: { ...(money ? { money } : {}), items: [...items].map(([name, quantity]) => ({ name, quantity })) } };
}

/** Quem recebe um presente para muita gente: todos os cadastrados ou só quem jogou há pouco ("ativos 24h"). */
async function crowd(container: Container, words: string[], now: number): Promise<{ ids: string[]; who: string; rest: string[] } | undefined> {
  const [word, ...rest] = words;
  if (word?.toLowerCase() === "todos") return { ids: await container.trainers.ids(), who: "todos os treinadores cadastrados", rest };
  if (word?.toLowerCase() !== "ativos") return undefined;
  const span = parseDuration(rest[0]);
  const hours = span ?? 24 * 3_600_000;
  return { ids: await container.trainers.activeSince(now - hours), who: "quem jogou desde <t:" + Math.floor((now - hours) / 1000) + ":f>", rest: span ? rest.slice(1) : rest };
}

/** .adm presente todos: mostra antes, pede a confirmação, e o mesmo motivo nunca chega duas vezes à mesma pessoa. */
async function crowdGift(container: Container, group: { ids: string[]; who: string; rest: string[] }, words: string[], prefix: string): Promise<{ ok: boolean; text: string }> {
  const sure = group.rest[0]?.toLowerCase() === "confirmar";
  const [what = "", ...reason] = (sure ? group.rest.slice(1) : group.rest).join(" ").split("|");
  const title = titleOf(reason.join(" "));
  if (!what.trim() || !title) return { ok: false, text: "Diga os itens e o motivo. Ex.: `" + prefix + "adm presente todos 1000, poke ball 5 | Desculpa pela queda do dia 10`" };
  const parsed = parseContent(container, what);
  if ("error" in parsed) return { ok: false, text: parsed.error };
  const gift = { title, ...parsed.content };
  if (!group.ids.length) return { ok: false, text: "Ninguém se encaixa: " + group.who + "." };
  if (!sure) {
    const at = words.length - group.rest.length;
    return { ok: true, text: ["### 🎁 " + title, ...giftLines(container, gift), "Vai para **" + group.ids.length + (group.ids.length === 1 ? " pessoa" : " pessoas") + "**: " + group.who + ".", "Para enviar: `" + prefix + "adm presente " + [...words.slice(0, at), "confirmar", ...group.rest].join(" ").replace(/`/g, "") + "`"].join("\n") };
  }
  let sent = 0;
  for (const id of group.ids) if (await sendGift(container.rooms!, id, gift, "todos:" + title.toLowerCase())) sent++;
  const had = group.ids.length - sent;
  return { ok: true, text: ["### 🎁 " + title, ...giftLines(container, gift), "Está no PC de **" + sent + (sent === 1 ? " pessoa" : " pessoas") + "**." + (had ? " Outras " + had + " já tinham recebido um presente com este motivo." : "")].join("\n") };
}

export const giftUsage = (prefix: string): string => "`" + prefix + "adm presente <id ou @> [outros] <dinheiro e itens> | <motivo>` põe um presente no PC da pessoa, mesmo que ela ainda não jogue. Ex.: `" + prefix + "adm presente @jogador 1000, poke ball 10, rare candy 2 | Sorteio de Natal`";

/** .adm presente: o prêmio de um sorteio vai para o PC de cada um, e a pessoa retira quando quiser. */
export async function giftCommand(container: Container, words: string[], prefix: string, now = Date.now()): Promise<{ ok: boolean; text: string }> {
  if (!container.rooms) return { ok: false, text: "Os presentes não estão ligados neste bot." };
  const group = await crowd(container, words, now);
  if (group) return crowdGift(container, group, words, prefix);
  const first = words.findIndex((word) => idsOf([word]).wrong.length);
  const { ids } = idsOf(first < 0 ? words : words.slice(0, first));
  const [what = "", ...reason] = (first < 0 ? "" : words.slice(first).join(" ")).split("|");
  if (!ids.length || !what.trim()) return { ok: false, text: giftUsage(prefix) };
  if (ids.length > MAX_PEOPLE) return { ok: false, text: "Mande para no máximo " + MAX_PEOPLE + " pessoas de cada vez." };
  const parsed = parseContent(container, what);
  if ("error" in parsed) return { ok: false, text: parsed.error + "\n" + giftUsage(prefix) };
  const title = titleOf(reason.join(" ")) || "Presente do SlideDex";
  const gift = { title, ...parsed.content };
  for (const id of ids) await sendGift(container.rooms, id, gift);
  return { ok: true, text: ["### 🎁 " + title, ...giftLines(container, gift), "Está no PC de " + ids.map((id) => "<@" + id + ">").join(", ") + ". Para retirar, é só abrir o PC no jogo."].join("\n") };
}
