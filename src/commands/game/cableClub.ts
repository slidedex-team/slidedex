import { TextDisplayBuilder, type Client, type ModalSubmitInteraction, type UserSelectMenuInteraction } from "discord.js";
import type { Container } from "../../core/container.js";
import type { ComponentInteraction } from "../../core/interactions/types.js";
import { plainName } from "../../core/literalNames.js";
import { allSeated, battleOrder, groupOf, isLinkRoom, LINKUP, linkModeOf, MODE_LABELS, matchLink, SEAT_FAILED, seatedOf, waitingOf, type LinkMode, type LinkPause } from "../../modules/campaign/cableClub.js";
import { mapEntry, settle } from "../../modules/campaign/engine.js";
import { answerScript, halfPartyOf, startScript, warpForCableClubActivity } from "../../modules/campaign/script.js";
import { isPresent } from "../../modules/campaign/meet.js";
import { openSession, saveSession, withCampaignLock, type Session } from "../../modules/campaign/service.js";
import { deliverScreen } from "../../modules/playerThreads/notify.js";
import { bringToThread } from "../../modules/playerThreads/threads.js";
import type { CampaignState } from "../../modules/campaign/state.js";
import { ephemeral, errorNotice } from "../../modules/ui/v2.js";
import { startSeatedBattle } from "../battle/colosseum.js";
import { openTradeInvite } from "../trade/trade.js";
import { profileCard } from "../trainer/profile.js";
import { emeraldStars } from "../../modules/campaign/emerald/townsfolk.js";
import { trainerCardStars } from "../../modules/trainer-card-render/stars.js";

/**
 * O cabo do Cable Club no Discord (cable_club.c): cada jogador fala com a atendente no jogo dele e o cabo liga quando
 * todos escolheram o mesmo serviço; na sala, a troca ou a batalha começa quando todos sentam. O que muda no jogo dos
 * outros (o cabo ligou, todos sentaram, alguém saiu da sala) é feito no save deles, cada um na sua vez (withCampaignLock).
 */

type Interaction = ComponentInteraction | ModalSubmitInteraction;
/** Mensagens para o canal depois que a tela do jogo foi atualizada (o convite, a troca, a batalha). */
export type CablePost = (interaction: Interaction) => Promise<unknown>;

/** Pelo Direct Corner sem fio (TryBecomeLinkLeader / TryJoinLinkGroup) em vez do cabo (TryTradeLinkup / TryBattleLinkup). */
function isWireless(state: CampaignState): boolean {
  return Boolean(state.script?.stack.some((frame) => /^CableClub_EventScript_Try(BecomeLinkLeader|JoinLinkGroup)$/.test(frame.label)));
}

async function displayName(interaction: Interaction, userId: string): Promise<string> {
  const member = interaction.guild?.members.cache.get(userId) ?? (await interaction.guild?.members.fetch(userId).catch(() => undefined));
  return plainName(member?.displayName ?? (await interaction.client.users.fetch(userId).catch(() => undefined))?.displayName ?? "");
}

async function statesOf(container: Container, ids: string[]): Promise<Map<string, CampaignState>> {
  const states = new Map<string, CampaignState>();
  for (const id of ids) {
    const row = await container.campaigns.get(id).catch(() => undefined);
    if (row) states.set(id, row.state);
  }
  return states;
}

/** O que dizer a quem foi chamado: como ligar o cabo do lado dele. */
function inviteSteps(mode: LinkMode, wireless: boolean): string {
  const service = mode === "trade" ? "**Trade Center**" : "**Colosseum** e **" + MODE_LABELS[mode] + "**";
  return "Vá ao 2º andar de qualquer Centro Pokémon, fale com a atendente da direita e escolha " + service + (wireless ? " (em **Entrar no grupo**)" : "") + ".";
}

/**
 * A tela do jogo de outro jogador numa mensagem nova no tópico de jogo dele (como as paradas da viagem), com o aviso;
 * marca ou manda DM como ele escolheu nas Opções. Sem tópico, vai no canal de quem chamou.
 */
async function postScreen(client: Client, session: Session, where: { guildId: string | null; channelId: string }, line: string): Promise<void> {
  await deliverScreen(client, session, where, { line });
}

/** Abre o jogo de outro jogador para mudar o save dele (na vez dele: withCampaignLock). */
async function withOther(container: Container, client: Client, userId: string, guildId: string | null, task: (session: Session) => Promise<boolean | void>): Promise<void> {
  await withCampaignLock(userId, async () => {
    const user = await client.users.fetch(userId).catch(() => undefined);
    const guild = guildId ? (client.guilds.cache.get(guildId) ?? null) : null;
    const session = await openSession(container, userId, user?.username ?? "Treinador", guildId, guild);
    if ("error" in session) return;
    if ((await task(session)) !== false) await saveSession(session);
  }).catch((error: unknown) => container.logger?.warn("Cable Club: falha no jogo de " + userId, error));
}

/** LINKUP_SUCCESS para quem chamou ou já tinha entrado: entra na sala e recebe a tela nova no canal. */
async function linkUp(session: Session, members: string[], mode: LinkMode): Promise<void> {
  const { host, state, userId } = session;
  const wireless = isWireless(state);
  state.link = { mode, members, id: members.indexOf(userId), ...(wireless ? { wireless: true } : {}) };
  state.frames = [];
  await answerScript(host, LINKUP.success, mapEntry);
  await settle(host);
  // WarpForCableClubActivity: sem fio, o script termina na porta e o jogo leva para a sala
  if (wireless && !state.script) {
    await warpForCableClubActivity(host, mapEntry);
    await settle(host);
  }
}

/** O último a chegar fecha a conexão: entra na sala e leva os outros junto (cada um recebe a tela no canal). */
async function completeLink(session: Session, interaction: Interaction, members: string[], mode: LinkMode): Promise<void> {
  const { container, userId } = session;
  const myName = await displayName(interaction, userId);
  for (const other of members.filter((id) => id !== userId)) {
    void withOther(container, interaction.client, other, interaction.guildId, async (them) => {
      const pause = waitingOf(them.state);
      if (!pause || linkModeOf(pause) !== mode) return false;
      await linkUp(them, members, mode);
      await postScreen(interaction.client, them, { guildId: interaction.guildId, channelId: interaction.channelId! }, "🔌 O cabo ligou com **" + myName + "**: pode entrar na sala.");
      return false;
    });
  }
  await linkUp(session, members, mode);
}

/** Quem chega na atendente entra no grupo de quem chamou; o último fecha a conexão. */
async function joinLink(session: Session, interaction: Interaction, pause: LinkPause, leader: string): Promise<void> {
  const { container, userId } = session;
  const leaderState = (await statesOf(container, [leader])).get(leader);
  const leaderPause = leaderState && waitingOf(leaderState);
  if (!leaderPause) return;
  const members = groupOf(leader, leaderPause);
  const states = await statesOf(container, members.filter((id) => id !== userId));
  const match = matchLink(userId, linkModeOf(pause), leader, [...states].map(([id, state]) => ({ userId: id, state })));
  if (match?.kind !== "join") return;
  if (match.ready) return completeLink(session, interaction, match.members, linkModeOf(pause));
  pause.joined = leader;
}

/**
 * A cada tela do jogo: quem saiu da sala leva os outros junto; na atendente, o cabo liga sozinho quando alguém chamou
 * este jogador com o mesmo serviço; sentado, a troca ou a batalha começa quando todos sentaram.
 */
export async function cableTick(session: Session, interaction: Interaction): Promise<CablePost[]> {
  const { container, state, userId } = session;
  const posts: CablePost[] = [];
  const left = state.strVars.SLIDEDEX_CABLE_LEFT;
  if (left !== undefined) {
    delete state.strVars.SLIDEDEX_CABLE_LEFT;
    for (const other of left.split(",").filter(Boolean)) void exitWith(container, interaction.client, other, userId, interaction.guildId);
  }
  const pause = state.script?.pause;
  if (!state.frames.length && pause?.kind === "link") await linkTick(session, interaction, pause);
  else if (!state.frames.length && pause?.kind === "seat") posts.push(...(await seatTick(session, interaction)));
  else if (!state.frames.length && pause?.kind === "linkcard") posts.push(await linkCard(session, interaction));
  // quem mais está na sala: a cadeira ocupada não entra no menu e dá para falar com ele (sentado, está ocupado)
  if (state.link && isLinkRoom(state.map)) {
    const others = await statesOf(container, state.link.members.filter((id) => id !== userId));
    const here = [...others].filter(([, other]) => other.map === state.map && other.link?.members.join() === state.link!.members.join());
    state.link.taken = await Promise.all(
      here.map(async ([id, other]) => ({
        x: other.player.x,
        y: other.player.y,
        userId: id,
        name: await displayName(interaction, id),
        ...(other.script?.pause?.kind === "seat" ? { busy: true } : {}),
        stars: other.region
          ? trainerCardStars({ versionGroup: "emerald", hallOfFame: other.flags.includes("FLAG_SYS_GAME_CLEAR"), pokedexComplete: false, ...emeraldStars(other) })
          : trainerCardStars({ versionGroup: "firered-leafgreen", hallOfFame: Boolean(other.hallOfFame?.length), pokedexComplete: false, nationalDexComplete: false, ...(other.minigames?.dodrio ? { berriesPicked: other.minigames.dodrio.berriesPicked } : {}), ...(other.minigames?.pokemonJump ? { jumpsInRow: other.minigames.pokemonJump.jumpsInRow } : {}) }),
      })),
    );
  }
  return posts;
}

async function linkTick(session: Session, interaction: Interaction, pause: LinkPause): Promise<void> {
  const { container, state, userId, host } = session;
  const mode = linkModeOf(pause);
  if (pause.waiting?.length) {
    // quem chamou: todos já entraram (a notícia do último pode não ter chegado)
    const states = await statesOf(container, pause.waiting);
    if (pause.waiting.every((id) => waitingOf(states.get(id) ?? ({} as CampaignState))?.joined === userId)) await completeLink(session, interaction, [userId, ...pause.waiting], mode);
    return;
  }
  if (pause.joined) {
    const leader = (await statesOf(container, [pause.joined])).get(pause.joined);
    if (leader && waitingOf(leader)?.waiting?.includes(userId)) return;
    if (leader?.link?.members.includes(userId)) return linkUp(session, leader.link.members, leader.link.mode);
    // quem chamou desistiu: LINKUP_SOMEONE_NOT_READY (sem fio, volta para a escolha de líder)
    state.frames = [];
    await answerScript(host, isWireless(state) ? LINKUP.failed : 2, mapEntry);
    await settle(host);
    return;
  }
  // só liga com quem está jogando agora (quem chamou e foi embora não puxa ninguém para a sala)
  const invites = [];
  for (const row of await container.campaigns.linkInvites(userId).catch(() => [])) if (isPresent((await container.trainers.find(row.userId))?.lastActiveAt)) invites.push(row);
  const match = matchLink(userId, mode, undefined, invites.map((row) => ({ userId: row.userId, state: row.state })));
  if (match?.kind === "join") await joinLink(session, interaction, pause, match.leader);
}

async function seatTick(session: Session, interaction: Interaction): Promise<CablePost[]> {
  const { container, state, userId, host } = session;
  const link = state.link;
  if (!link) return [];
  const states = await statesOf(container, link.members.filter((id) => id !== userId));
  states.set(userId, state);
  const seated = seatedOf(link, states);
  if (!allSeated(link, seated)) return [];
  const order = battleOrder(seated);
  const players = await Promise.all(order.map(async (id) => ({ userId: id, name: await displayName(interaction, id) })));
  const posts: CablePost[] = [];
  if (link.mode === "trade") {
    // Task_StartWiredTrade: a tela de troca abre para os dois
    const opened = await openTradeInvite(container, container.config.discord.prefix, players[0]!, players[1]!, { seated: true });
    if ("error" in opened) {
      posts.push((i) => i.followUp(ephemeral(errorNotice("⚠️ " + opened.error))));
      await standUp(session);
      return posts;
    }
    posts.push(async (i) => {
      await bringToThread(i.channel, order);
      return i.followUp({
        components: [new TextDisplayBuilder().setContent(players.map((player) => "<@" + player.userId + ">").join(" ") + ": os dois sentaram no Trade Center."), ...opened.payload.components],
        files: opened.payload.files,
        flags: opened.payload.flags,
        allowedMentions: { users: order },
      }).catch(async (error: unknown) => {
        await opened.close();
        throw error;
      });
    });
  } else {
    // Task_StartWiredCableClubBattle: a multi leva os 3 que cada um escolheu na cadeira
    const picks = Object.fromEntries(order.map((id) => [id, halfPartyOf(states.get(id)!)]));
    const where = { guildId: interaction.guildId ?? "", channelId: interaction.channelId! };
    posts.push(async (i) => {
      await bringToThread(i.channel, order);
      const error = await startSeatedBattle(i as ComponentInteraction, container, { ...where, players, format: link.mode as "single" | "double" | "multi", picks });
      if (error) await i.followUp(ephemeral(errorNotice("⚠️ " + error)));
    });
  }
  for (const other of order.filter((id) => id !== userId)) {
    void withOther(container, interaction.client, other, interaction.guildId, async (them) => {
      if (them.state.script?.pause?.kind !== "seat") return false;
      delete them.state.link?.seat;
      them.state.frames = [];
      await answerScript(them.host, 1, mapEntry);
    });
  }
  delete link.seat;
  state.frames = [];
  await answerScript(host, 1, mapEntry);
  return posts;
}

/** Script_ShowLinkTrainerCard: o cartão do outro jogador (o mesmo do .perfil) só para quem olhou, e o script segue. */
async function linkCard(session: Session, interaction: Interaction): Promise<CablePost> {
  const { container, state, userId, host } = session;
  const other = state.strVars.SLIDEDEX_LINK_CARD;
  delete state.strVars.SLIDEDEX_LINK_CARD;
  state.frames = [];
  await answerScript(host, 0, mapEntry);
  const trainer = other ? await container.trainers.find(other) : undefined;
  if (!trainer) return async () => undefined;
  const name = await displayName(interaction, trainer.userId);
  return async (i) => i.followUp(ephemeral(await profileCard(container, trainer, name, i.guildId, "front", userId, true)));
}

async function standUp(session: Session): Promise<void> {
  delete session.state.link?.seat;
  session.state.frames = [];
  await answerScript(session.host, SEAT_FAILED, mapEntry);
}

/** B na cadeira: levanta (CABLE_SEAT_FAILED) e o jogador fica de pé no lugar. */
export async function seatLeave(session: Session): Promise<void> {
  if (session.state.script?.pause?.kind === "seat") await standUp(session);
}

/** KeyInterCB_WaitForPlayersToExit: alguém encerrou a conexão e os outros da sala saem com ele (DoLinkRoomExit). */
async function exitWith(container: Container, client: Client, userId: string, leaver: string, guildId: string | null): Promise<void> {
  await withOther(container, client, userId, guildId, async (them) => {
    const { state, host } = them;
    if (!state.link?.members.includes(leaver) || !isLinkRoom(state.map)) return false;
    state.script = undefined;
    state.frames = [];
    await startScript(host, "CableClub_EventScript_DoLinkRoomExit", mapEntry);
    await settle(host);
  });
}

/**
 * O menu de treinadores do cabo: quem foi escolhido e já está esperando por este jogador liga na hora (ou, se escolheu
 * outro serviço, LINKUP_DIFF_SELECTIONS); senão, este jogador fica esperando e o aviso vai para o canal.
 */
export async function cableSelect(session: Session, interaction: UserSelectMenuInteraction, pause: LinkPause): Promise<{ notice?: string; posts: CablePost[] }> {
  const { container, state, userId, host } = session;
  const picked = [...interaction.users.values()];
  const partner = pause.mode === "battle" ? pause.partner : undefined;
  if (!picked.length) return { posts: [] };
  if (picked.some((user) => user.bot || user.id === userId || user.id === partner)) return { notice: "⚠️ Escolha outros treinadores (nem você, nem bots, nem quem já está no seu time).", posts: [] };
  for (const user of picked) {
    if (!(await container.campaigns.get(user.id).catch(() => undefined))) return { notice: "⚠️ **" + (await displayName(interaction, user.id)) + "** ainda não começou o jogo.", posts: [] };
  }
  if (pause.mode === "battle" && pause.format === "multi" && !partner) {
    pause.partner = picked[0]!.id;
    return { posts: [] };
  }
  // a multi: o parceiro fica com o id 2 (os ids 0 e 2 lutam juntos), os adversários com 1 e 3
  const waiting = partner ? [picked[0]!.id, partner, picked[1]!.id] : [picked[0]!.id];
  const mode = linkModeOf(pause);
  const invites = (await container.campaigns.linkInvites(userId).catch(() => [])).filter((row) => waiting.includes(row.userId));
  const match = matchLink(userId, mode, undefined, invites.map((row) => ({ userId: row.userId, state: row.state })));
  if (match?.kind === "join") {
    await joinLink(session, interaction, pause, match.leader);
    return { posts: [] };
  }
  if (match?.kind === "diff") {
    // CableClub_Text_PlayersMadeDifferentSelections
    state.frames = [];
    await answerScript(host, LINKUP.diffSelections, mapEntry);
    await settle(host);
    return { posts: [] };
  }
  pause.waiting = waiting;
  const myName = await displayName(interaction, userId);
  const wireless = isWireless(state);
  return {
    posts: [
      async (i) => {
        await bringToThread(i.channel, waiting);
        return i.followUp({
          content: "🔌 " + waiting.map((id) => "<@" + id + ">").join(" ") + ", **" + myName + "** está esperando no Cable Club (" + MODE_LABELS[mode] + "). " + inviteSteps(mode, wireless),
          allowedMentions: { users: waiting },
        });
      },
    ],
  };
}
