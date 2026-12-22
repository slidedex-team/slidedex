import type { Container } from "../../core/container.js";
import { movePc } from "../campaign/pcMoves.js";
import { pcBoxName, pcStorage, setPcBox } from "../campaign/service.js";
import { daycareIds, type CampaignState } from "../campaign/state.js";
import { activeRoomOf } from "../minigames/MinigameService.js";
import { PC_WALLPAPERS } from "../pc-render/index.js";
import { pcRef, type PcSpot } from "../trainers/pcSlots.js";
import { PC_BOX_SIZE } from "../trainers/storage.js";
import { sitePc, type SitePc } from "./pc.js";
import type { SiteRequest } from "./SiteRequests.js";

/** O PC mudou entre a pessoa abrir a página e o pedido chegar (no Discord, em outra aba ou num pedido anterior). */
export const PC_CHANGED = "O seu PC mudou desde que a página abriu (no Discord ou em outra aba). Confira como ele está agora e tente de novo.";

export type SitePcWriteResult = { aviso: string; pc: SitePc } | { erro: string; pc?: SitePc };

const NOT_STARTED = (prefix: string) => "Você ainda não começou o jogo. Use " + prefix + "jogar no Discord.";

/** O que está acontecendo no jogo e não deixa mexer no PC pelo site (o mesmo momento do jogo não pode mudar por dois lados). */
async function blocker(container: Container, userId: string, state: CampaignState, party: boolean): Promise<string | undefined> {
  if (state.battle || (await container.battles.get(userId))) return "Você está numa batalha agora. Termine ela no Discord antes de mexer no PC.";
  const now = Date.now();
  const trades = (await container.rooms?.list<{ expiresAt?: number; sides?: { userId?: string }[] }>("trade", now).catch(() => [])) ?? [];
  if (trades.some((trade) => (trade.expiresAt ?? now + 1) > now && trade.sides?.some((side) => side.userId === userId))) return "Você está numa troca agora. Termine ou cancele ela no Discord antes de mexer no PC.";
  if (activeRoomOf(userId)) return "Você está numa sala de minijogo. Saia dela no Discord antes de mexer no PC.";
  if (state.script?.pause?.kind === "pc") return "O PC está aberto no Discord. Feche ele lá (Até mais!) antes de mexer pelo site.";
  if (state.script || state.frames?.length || state.travel) return "Termine o que está acontecendo no jogo do Discord antes de mexer no PC.";
  if (party && state.journey?.until !== undefined) return "Você está viajando: a equipe só muda quando a viagem parar.";
  return undefined;
}

/**
 * Uma escrita da página Pokémon Box (mover, nome da caixa, papel de parede). Quem chama já está na vez do jogador
 * (withCampaignLock), então nada do jogo muda no meio. O bot confere tudo de novo e só responde com o PC salvo:
 * - a versão que a pessoa viu tem que ser a de agora (pcVersion), senão a resposta é o PC de agora com o aviso;
 * - nada em andamento no Discord (batalha, troca, minijogo, script ou o próprio PC aberto);
 * - o Pokémon que ela pegou não pode estar na Day-Care, e as regras do jogo valem (movePc).
 */
export async function sitePcWrite(container: Container, request: SiteRequest, ownerName: string): Promise<SitePcWriteResult> {
  const { userId } = request;
  const row = await container.campaigns.get(userId);
  if (!row) return { erro: NOT_STARTED(container.config.discord.prefix) };
  const { state } = row;
  const party = request.acao === "pcmover" && [request.de, request.para].some((spot) => spot && "party" in spot);
  const busy = await blocker(container, userId, state, party);
  if (busy) return { erro: busy };
  if (request.acao === "pcmover" && daycareIds(state).some((id) => pcRef(userId, id) === request.ref)) return { erro: "Esse Pokémon está na Day-Care. Busque ele lá no Discord antes de mexer nele.", ...(await fresh(container, userId, ownerName)) };
  const { party: team, layout, version } = await pcStorage(container, userId, state);
  if (request.versao !== version) {
    if (layout.changed) await container.campaigns.save(userId, state);
    return { erro: PC_CHANGED, ...(await fresh(container, userId, ownerName)) };
  }
  let notice: string;
  if (request.acao === "pcmover") {
    const from = request.de as PcSpot;
    const held = "party" in from ? team[from.party] : layout.slots[from.box * PC_BOX_SIZE + from.slot];
    if (!held || pcRef(userId, held.id) !== request.ref) return { erro: PC_CHANGED, ...(await fresh(container, userId, ownerName)) };
    const moved = await movePc(container, userId, state, from, request.para!);
    if ("error" in moved) return { erro: plain(moved.error) };
    notice = plain(moved.notice);
  } else if (request.acao === "pcnome") {
    setPcBox(state, request.caixa!, { name: request.nome ?? "" });
    notice = "A caixa " + (request.caixa! + 1) + " agora se chama " + pcBoxName(state, request.caixa!) + ".";
  } else if (request.acao === "pcpapel") {
    setPcBox(state, request.caixa!, { wallpaper: request.papel! });
    notice = "Papel de parede de " + pcBoxName(state, request.caixa!) + ": " + PC_WALLPAPERS[request.papel!] + ".";
  } else return { erro: "Pedido do PC desconhecido." };
  await container.campaigns.save(userId, state);
  const pc = await sitePc(container, userId, ownerName);
  return pc ? { aviso: notice, pc } : { erro: NOT_STARTED(container.config.discord.prefix) };
}

/** O PC de agora, para a página se acertar depois de uma recusa. */
async function fresh(container: Container, userId: string, ownerName: string): Promise<{ pc?: SitePc }> {
  const pc = await sitePc(container, userId, ownerName);
  return pc ? { pc } : {};
}

/** O texto do Discord sem o emoji do começo e sem o negrito. */
const plain = (text: string) => text.replace(/^\p{Extended_Pictographic}\uFE0F?\s*/u, "").replace(/\*\*/g, "");
