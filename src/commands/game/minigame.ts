import { MessageFlags, type Client } from "discord.js";
import type { Container } from "../../core/container.js";
import { defineButton } from "../../core/interactions/types.js";
import type { MinigameKind } from "../../modules/campaign/state.js";
import { applyResults, closeRoom, choose, createRoom, EDIT_MS, forgetRoom, getRoom, joinMenu, leave, persistRoom, press, restoreRooms, roomCard, startIfReady, tickRoom, type MinigameRoom } from "../../modules/minigames/MinigameService.js";
import { errorNotice, notice, type V2Payload } from "../../modules/ui/v2.js";

const ephemeral = (payload: V2Payload) => ({ ...payload, flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral }) as const;
/** O relógio das salas: anda o jogo e edita a mensagem no canal quando muda. */
const TICK_MS = 100;
const loops = new Map<string, ReturnType<typeof setInterval>>();

async function editRoom(client: Client, container: Container, room: MinigameRoom): Promise<void> {
  if (!room.messageId) return;
  room.dirty = false;
  room.urgent = false;
  room.lastEdit = Date.now();
  const channel = client.channels.cache.get(room.channelId) ?? (await client.channels.fetch(room.channelId).catch(() => null));
  if (!channel?.isTextBased()) return;
  await channel.messages.edit(room.messageId, roomCard(container, room)).catch((error: unknown) => container.logger?.warn("Falha ao atualizar o minijogo", error));
}

function startLoop(client: Client, container: Container, room: MinigameRoom): void {
  if (loops.has(room.id)) return;
  let busy = false;
  const loop = setInterval(() => {
    if (busy) return;
    busy = true;
    void (async () => {
      const now = Date.now();
      if (tickRoom(room, now)) await applyResults(container, room);
      if (room.status === "countdown") room.dirty = true;
      const due = room.urgent ? now - room.lastEdit >= 300 : now - room.lastEdit >= EDIT_MS;
      if (room.dirty && due) await editRoom(client, container, room);
      if ((room.status === "over" && room.results) || room.status === "closed") {
        if (room.dirty) await editRoom(client, container, room);
        clearInterval(loop);
        loops.delete(room.id);
        forgetRoom(room, container);
      }
    })()
      .catch((error: unknown) => container.logger?.warn("Erro no relógio do minijogo", error))
      .finally(() => {
        busy = false;
      });
  }, TICK_MS);
  loops.set(room.id, loop);
}

/** O líder chamou os outros pelo menu do script: a sala é criada e a mensagem dela fica no canal. */
export async function openMinigameRoom(
  container: Container,
  input: { kind: MinigameKind; guildId: string; channelId: string; players: { userId: string; name: string }[] },
  send: (payload: V2Payload) => Promise<{ id: string } | undefined>,
  client: Client,
  onCreated?: () => void,
): Promise<string | undefined> {
  const created = await createRoom(container, input);
  if ("error" in created) return created.error;
  onCreated?.();
  const sent = await send(roomCard(container, created.room));
  if (!sent) {
    closeRoom(created.room, "A sala não abriu.");
    forgetRoom(created.room, container);
    return "Não deu para abrir a sala no canal.";
  }
  created.room.messageId = sent.id;
  persistRoom(container, created.room);
  startLoop(client, container, created.room);
  return undefined;
}

/** Na volta do bot: as salas guardadas no banco voltam, com a mensagem do canal atualizada e o relógio andando. */
export async function resumeMinigameRooms(client: Client, container: Container): Promise<number> {
  const restored = await restoreRooms(container);
  for (const room of restored) startLoop(client, container, room);
  return restored.length;
}

export const minigameButton = defineButton({
  prefix: "mg",
  async execute(interaction, [id, verb, ...args], container) {
    const room = id ? getRoom(id) : undefined;
    if (!room || room.status === "closed" || room.status === "over") {
      await interaction.reply(ephemeral(errorNotice("Esse jogo já acabou."))).catch(() => undefined);
      return;
    }
    const userId = interaction.user.id;
    if (!room.players.some((player) => player.userId === userId)) {
      await interaction.reply(ephemeral(errorNotice("Você não está nesse jogo."))).catch(() => undefined);
      return;
    }
    switch (verb) {
      case "join": {
        if (room.status !== "lobby") return void (await interaction.deferUpdate());
        const menu = await joinMenu(container, room, userId);
        await interaction.reply(ephemeral(typeof menu === "string" ? errorNotice(menu) : menu));
        return;
      }
      case "pick": {
        if (!interaction.isStringSelectMenu()) return;
        const error = await choose(container, room, userId, interaction.values[0] ?? "");
        await interaction.update({ ...(error ? errorNotice(error) : notice("✅ Pronto! O jogo começa quando todos entrarem.")), attachments: [] });
        await startIfReady(container, room);
        return;
      }
      case "leave":
        leave(room, userId);
        await interaction.deferUpdate();
        return;
      default:
        // Esmagar, Pular e as cabeças do Dodrio: o clique só conta; a mensagem é editada pelo relógio
        press(room, userId, verb ?? "", args);
        await interaction.deferUpdate().catch(() => undefined);
    }
  },
});
