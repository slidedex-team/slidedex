import type { Container } from "../../core/container.js";
import { inRegion, regionOf } from "../../db/saves.js";
import { REGIONS, type RegionId } from "../../domain/games.js";
import { withCampaignLock } from "../campaign/lock.js";
import { activeRoomOf } from "../minigames/MinigameService.js";
import { activeTeamBattle } from "../multibattle/MultiBattleService.js";
import { needsKanto } from "../registration/flow.js";

/** Hoenn é para o dono e os autorizados do teste fechado (.adm autorizados); com o bot aberto para todos, só o dono entra. */
export async function canPlay(container: Container, userId: string, region: RegionId): Promise<boolean> {
  if (region === "kanto" || container.permissions.isOwner(userId)) return true;
  const { access } = container;
  if (!access || (await access.isOpen().catch(() => true))) return false;
  return access.allowed(userId).catch(() => false);
}

/** O que prende a pessoa no save de agora: nada pode ficar pela metade num save enquanto ela joga o outro. */
export async function holding(container: Container, userId: string): Promise<string | undefined> {
  if (await container.battles.get(userId)) return "uma batalha";
  if (await activeTeamBattle(container, userId)) return "uma batalha com outro jogador";
  if (activeRoomOf(userId)) return "um minijogo";
  const trades = (await container.rooms?.list<{ sides: { userId: string }[] }>("trade")) ?? [];
  if (trades.some((trade) => trade.sides.some((side) => side.userId === userId))) return "uma troca";
  const state = (await container.campaigns.get(userId))?.state;
  if (!state) return undefined;
  if (state.battle || state.battleResult) return "uma batalha";
  if (state.journey) return "uma viagem";
  if (state.link) return "uma sala do Cable Club";
  if (state.script || state.travel || state.frames.length) return "uma cena do jogo";
  return undefined;
}

/** Troca o save ativo da pessoa, se ela estiver livre. */
export async function switchRegion(container: Container, userId: string, region: RegionId): Promise<{ error: string } | { region: RegionId; started: boolean }> {
  return withCampaignLock(userId, async () => {
    const { saves } = container;
    if (!saves || !(await canPlay(container, userId, region))) return { error: "**" + REGIONS[region].label + "** ainda não abriu." };
    const current = regionOf(userId);
    if (region !== "kanto" && (await inRegion("kanto", () => container.trainers.find(userId)))?.clockOffset == null) return { error: needsKanto(container.config.discord.prefix) };
    if (current !== region) {
      const held = await holding(container, userId);
      if (held) return { error: "Você está no meio de " + held + " em " + REGIONS[current].label + ". Termine antes de trocar de região." };
      await saves.activate(userId, region);
    }
    return { region, started: Boolean(await container.trainers.find(userId)) };
  });
}
