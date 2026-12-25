import type { Container } from "../../core/container.js";
import { expireIfIdle, withBattleLock } from "../../modules/battle/BattleService.js";
import { closeRoom, activeRoomOf, persistRoom } from "../../modules/minigames/MinigameService.js";
import { activeTeamBattle } from "../../modules/multibattle/MultiBattleService.js";
import { unstick } from "../../modules/moderation/unstuck.js";
import { isNpcState } from "../../modules/battle/npcBattle.js";
import { dropTradesOf } from "../trade/trade.js";

/** A batalha contra o jogo: contra selvagem acaba como fuga; contra treinador (ou quebrada) some sem derrota. */
async function closeBattle(container: Container, userId: string): Promise<boolean> {
  return withBattleLock(userId, async () => {
    const row = await container.battles.get(userId);
    if (!row) return false;
    try {
      if (!isNpcState(row.state)) await expireIfIdle(container, userId, Infinity);
    } catch (error) {
      container.logger.warn("A batalha de " + userId + " não acabou como fuga e vai ser apagada", error);
    }
    if (await container.battles.get(userId)) await container.battles.delete(userId);
    return true;
  });
}

/**
 * .adm soltar: tira o jogador de tudo o que pode ter travado (batalha, batalha entre jogadores, troca, minijogo, viagem e
 * cena) e leva para o último Centro Pokémon. Nada de dinheiro, item ou Pokémon se perde.
 */
export async function releasePlayer(container: Container, userId: string, guildId: string | null): Promise<{ ok: boolean; text: string }> {
  const who = "<@" + userId + ">";
  if (!(await container.trainers.find(userId))) return { ok: false, text: who + " ainda não começou o jogo." };
  const done: string[] = [];
  if (await closeBattle(container, userId)) done.push("a batalha");
  const match = await activeTeamBattle(container, userId);
  if (match) {
    await withBattleLock("team:" + match.id, () => container.teamBattles.delete(match.id));
    done.push("a batalha entre jogadores (acabou para todos, sem contar no placar)");
  }
  if (await dropTradesOf(container, userId)) done.push("a troca (ninguém perdeu Pokémon)");
  const room = activeRoomOf(userId);
  if (room) {
    closeRoom(room, "A moderação fechou esta sala.");
    persistRoom(container, room);
    done.push("o minijogo (fechou para todos)");
  }
  const moved = await unstick(container, userId, guildId);
  if (moved.ok) done.push("a viagem e a cena, se havia: saiu de **" + moved.from + "** e está em **" + moved.to + "**");
  if (!done.length) return { ok: false, text: moved.ok ? who + " não estava preso em nada." : moved.text };
  return { ok: true, text: "🧭 " + who + " está livre. Encerrei:\n" + done.map((line) => "- " + line).join("\n") + (moved.ok ? "" : "\n-# " + moved.text) };
}
