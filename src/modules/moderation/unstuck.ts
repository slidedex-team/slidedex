import type { Container } from "../../core/container.js";
import { mapEntry, respawnPoint, settle } from "../campaign/engine.js";
import { cancelJourney } from "../campaign/journeyService.js";
import { SAFARI_FLAG, setFlag, snapshot } from "../campaign/script.js";
import { openSession, saveSession, withCampaignLock } from "../campaign/service.js";
import { mapLabel } from "../campaign/world.js";

/**
 * Destravar: o jogador preso (cena que não anda, lugar fechado, parede) volta para o último Centro Pokémon em que
 * entrou (ou para casa), como depois de desmaiar, mas sem perder dinheiro e sem a cura. A viagem e a cena param.
 */
export async function unstick(container: Container, userId: string, guildId: string | null): Promise<{ ok: true; from: string; to: string } | { ok: false; text: string }> {
  return withCampaignLock(userId, async () => {
    if (!(await container.campaigns.get(userId))) return { ok: false, text: "<@" + userId + "> ainda não começou o jogo." };
    if (await container.battles.get(userId)) return { ok: false, text: "<@" + userId + "> está numa batalha agora. Quando ela acabar, use destravar de novo." };
    const session = await openSession(container, userId, "Treinador", guildId);
    if ("error" in session) return { ok: false, text: session.error };
    const { state, host } = session;
    const from = mapLabel(state.map);
    cancelJourney(session);
    state.script = undefined;
    state.frames = [];
    state.travel = undefined;
    state.battle = undefined;
    state.battleResult = undefined;
    state.surfing = false;
    state.pendingFrameScript = false;
    delete state.session.passage;
    delete state.link;
    setFlag(state, SAFARI_FLAG, false);
    const center = respawnPoint(host.world, state.respawn) ?? { map: "MAP_PALLET_TOWN_PLAYERS_HOUSE_1F", x: 8, y: 5 };
    await mapEntry.enterMap(host, center.map, center.x, center.y, "up");
    await settle(host);
    const to = mapLabel(state.map);
    state.frames.push(snapshot(host, "A moderação do servidor trouxe você de " + from + " para cá."));
    await saveSession(session);
    return { ok: true, from, to };
  });
}
