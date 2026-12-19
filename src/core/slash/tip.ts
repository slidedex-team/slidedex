import { MessageFlags, MessageFlagsBitField, TextDisplayBuilder, type Message } from "discord.js";
import type { Command } from "../commands/types.js";
import { dayKey } from "../../modules/chat/rules.js";

/** Components V2 aceita até 40 componentes por mensagem (contando os de dentro). */
const MAX_COMPONENTS = 40;
/** E até 4000 caracteres de texto somando todos os textos da mensagem (COMPONENT_DISPLAYABLE_TEXT_SIZE_EXCEEDED). */
export const MAX_DISPLAY_TEXT = 4000;

const shownOn = new Map<string, string>();

export function tipText(slashName: string): string {
  return "-# 💡 Dica: use /" + slashName + ", a resposta fica só para você.";
}

/** A dica do comando de barra ainda não apareceu hoje para essa pessoa? (só comandos com resposta pessoal) */
export function tipDue(command: Command, userId: string, now = Date.now()): boolean {
  if (!command.slash || command.slash.visibility === "public" || typeof command.slash.visibility === "function") return false;
  return shownOn.get(userId) !== dayKey(now);
}

export function markTipShown(userId: string, now = Date.now()): void {
  shownOn.set(userId, dayKey(now));
}

/** Para os testes. */
export function resetTips(): void {
  shownOn.clear();
}

type Countable = { components?: Countable[]; accessory?: unknown; items?: unknown[] };

function json(raw: unknown): { content?: string; components?: unknown[]; accessory?: unknown } {
  return (raw && typeof raw === "object" && "toJSON" in raw ? (raw as { toJSON(): unknown }).toJSON() : raw) as { content?: string; components?: unknown[]; accessory?: unknown };
}

/** Quantos caracteres de texto a mensagem mostra (os Text Display, também dentro de containers e seções). */
export function displayTextSize(list: unknown[]): number {
  let total = 0;
  for (const raw of list) {
    const component = json(raw);
    total += (component?.content?.length ?? 0) + displayTextSize(component?.components ?? []) + (component?.accessory ? displayTextSize([component.accessory]) : 0);
  }
  return total;
}

function countComponents(list: unknown[]): number {
  let total = 0;
  for (const raw of list) {
    const component = (raw && typeof raw === "object" && "toJSON" in raw ? (raw as { toJSON(): unknown }).toJSON() : raw) as Countable;
    total += 1 + (component.accessory ? 1 : 0) + (component.items?.length ?? 0) + countComponents(component.components ?? []);
  }
  return total;
}

/** A resposta com a dica no fim (só cartão Components V2 com espaço sobrando), ou undefined se não cabe. */
export function withTip<T>(payload: T, slashName: string): T | undefined {
  if (!payload || typeof payload !== "object") return undefined;
  const body = payload as { flags?: unknown; components?: unknown[] };
  if (!body.components?.length || !(MessageFlagsBitField.resolve((body.flags ?? 0) as number) & MessageFlags.IsComponentsV2)) return undefined;
  if (countComponents(body.components) + 1 > MAX_COMPONENTS) return undefined;
  if (displayTextSize(body.components) + tipText(slashName).length > MAX_DISPLAY_TEXT) return undefined;
  return { ...payload, components: [...body.components, new TextDisplayBuilder().setContent(tipText(slashName))] };
}

/**
 * Na primeira resposta de um comando com ponto que tem comando de barra pessoal, uma vez por pessoa por dia, a dica
 * discreta no pé do cartão: "use /equipe, a resposta fica só para você".
 */
export function offerSlashTip(message: Message, command: Command, now = Date.now()): void {
  const slashName = command.slash?.data.name;
  if (!slashName || !tipDue(command, message.author.id, now)) return;
  const reply = message.reply.bind(message);
  let first = true;
  message.reply = ((options: Parameters<typeof reply>[0]) => {
    if (!first) return reply(options);
    first = false;
    const tipped = withTip(options, slashName);
    if (!tipped) return reply(options);
    markTipShown(message.author.id, now);
    return reply(tipped);
  }) as typeof message.reply;
}
