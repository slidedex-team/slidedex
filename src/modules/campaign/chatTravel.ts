import type { Message } from "discord.js";
import type { Container } from "../../core/container.js";
import { chatBoost, type ChatPace } from "./chatBoost.js";
import { hurryJourney, isJourneyMoving } from "./journeyService.js";

const paces = new Map<string, ChatPace>();

/** Mensagem comum (não comando) num servidor: se quem mandou está viajando, a conversa adianta a viagem. */
export async function chatTravel(container: Container, message: Message<true>): Promise<number> {
  const userId = message.author.id;
  if (!isJourneyMoving(userId)) {
    paces.delete(userId);
    return 0;
  }
  const other = (user: { id: string; bot: boolean } | null | undefined) => Boolean(user && !user.bot && user.id !== userId);
  const dialog = other(message.mentions.repliedUser) || message.mentions.users.some((user) => other(user));
  const { ms, pace } = chatBoost(paces.get(userId), { content: message.content, at: message.createdTimestamp, dialog });
  if (pace) paces.set(userId, pace);
  return ms ? hurryJourney(container, userId, ms) : 0;
}
