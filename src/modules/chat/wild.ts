import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, type Client, type SendableChannels } from "discord.js";
import type { Container } from "../../core/container.js";
import { atomic } from "../../db/atomic.js";
import { customId, defineButton } from "../../core/interactions/types.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { cryptoRng } from "../../domain/pokemon/rng.js";
import { pauseJourney } from "../campaign/journeyService.js";
import { wildEncounters } from "../campaign/engine.js";
import { hasFlag, SAFARI_FLAG, snapshot } from "../campaign/script.js";
import { buildScreen, openSession, saveSession, withCampaignLock } from "../campaign/service.js";
import { deliverScreen } from "../playerThreads/notify.js";
import { playerThread } from "../playerThreads/threads.js";
import { loadWorld } from "../campaign/world.js";
import { monMention } from "../pokemon/monEmoji.js";
import { spriteFor } from "../pokemon/presentPokemon.js";
import { dexLink, linkButton } from "../ui/siteLink.js";
import { COLORS, ephemeral, errorNotice, gallery, noticeCard, separator, text, v2, type V2Payload } from "../ui/v2.js";
import { FEATURED_WEIGHT, featuredSpecies } from "../missions/rules.js";
import { pickWild, weekKey, WILD_TTL_MS, wildLevel, wildPool, type WildEntry } from "./rules.js";

/** O Pokémon selvagem que apareceu no canal porque o papo estava animado (um por canal, guardado no banco até ir embora). */
interface ChatWild {
  id: string;
  guildId: string;
  channelId: string;
  dex: number;
  min: number;
  expiresAt: number;
  messageId?: string;
  /** O Pokémon da semana. */
  featured?: boolean;
  /** Quem clicou primeiro e está sendo levado para a batalha. */
  claimedBy?: string;
  timer?: ReturnType<typeof setTimeout>;
}

type SavedWild = Omit<ChatWild, "claimedBy" | "timer">;

const saveWild = (container: Container, wild: ChatWild) => {
  const { claimedBy: _claimed, timer: _timer, ...saved } = wild;
  return container.rooms?.save("chat-wild", wild.channelId, saved, wild.expiresAt).catch(() => undefined);
};
const dropWild = (container: Container, wild: ChatWild) => container.rooms?.delete("chat-wild", wild.channelId).catch(() => undefined);

const wilds = new Map<string, ChatWild>();
let pool: WildEntry[] | undefined;
/** Quando saiu o último selvagem do chat em cada servidor (para o intervalo mínimo do .adm canais aparicoes). */
const lastSpawn = new Map<string, number>();

/** O intervalo mínimo entre dois selvagens do chat no servidor já passou (minutes null ou 0: sem intervalo extra). */
export function wildIntervalOk(last: number | undefined, now: number, minutes: number | null | undefined): boolean {
  return !minutes || last === undefined || now - last >= minutes * 60_000;
}

/** Os selvagens do FireRed que o chat sorteia (o Pokémon da semana sai daqui também). */
export function chatWildPool(container: Container): WildEntry[] {
  pool ??= wildPool(Object.values(loadWorld().maps), (constant) => container.gameData.species(constant.replace(/^SPECIES_/, "").toLowerCase().replace(/_/g, "-"))?.dex);
  return pool;
}

export function chatWildIn(channelId: string): boolean {
  const wild = wilds.get(channelId);
  return Boolean(wild && Date.now() < wild.expiresAt);
}

async function wildCard(container: Container, wild: ChatWild): Promise<V2Payload> {
  const species = container.gameData.species(wild.dex)!;
  const preview = createPokemon(container.gameData, { species: wild.dex, level: Math.max(1, wild.min), versionGroup: "firered-leafgreen", otId: 0, shiny: false }, cryptoRng);
  const image = await spriteFor(container, preview, 4);
  const card = new ContainerBuilder()
    .setAccentColor(wild.featured ? COLORS.shiny : COLORS.brand)
    .addTextDisplayComponents(
      text(
        "## 💬 Um " + species.displayName + " selvagem apareceu no chat!" + (wild.featured ? " ⭐" : ""),
        wild.featured ? "**É o Pokémon da semana!** Capturar ele cumpre a missão da semana (`" + container.config.discord.prefix + "missoes`)." : null,
        "O papo aqui está animado e chamou atenção. Quem estiver no mato, numa caverna ou surfando e clicar primeiro em **Batalhar** enfrenta ele no próprio jogo, com a sua equipe: o nível acompanha o seu time (no mínimo Nv. " + wild.min + "), e dá para capturar.",
      ),
    );
  if (image) card.addMediaGalleryComponents(gallery({ url: image.url, description: species.displayName + " selvagem" }));
  card
    .addTextDisplayComponents(text("-# Ele vai embora <t:" + Math.floor(wild.expiresAt / 1000) + ":R>."))
    .addSeparatorComponents(separator())
    .addActionRowComponents(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId(customId("cw", wild.channelId, wild.id)).setLabel("Batalhar").setEmoji("⚔️").setStyle(ButtonStyle.Danger),
        ...dexLink(container, wild.dex).map((link) => linkButton(container, link)),
      ),
    );
  return v2(card, image ? [image.file] : []);
}

/** Um Pokémon selvagem aparece no canal (se o servidor deixa e se não há outro esperando ali). */
export async function spawnChatWild(container: Container, channel: SendableChannels, guildId: string, now = Date.now()): Promise<boolean> {
  if (chatWildIn(channel.id)) return false;
  const settings = await container.guildSettings.get(guildId);
  if (!settings.spawnsEnabled || (settings.spawnChannelIds.length && !settings.spawnChannelIds.includes(channel.id))) return false;
  if (!wildIntervalOk(lastSpawn.get(guildId), now, settings.spawnIntervalMinutes)) return false;
  const pool = chatWildPool(container);
  if (!pool.length) return false;
  // o Pokémon da semana aparece mais
  const featured = featuredSpecies(weekKey(now), pool);
  const picked = pickWild(pool.map((entry) => (entry.dex === featured ? { ...entry, weight: entry.weight * FEATURED_WEIGHT } : entry)), cryptoRng);
  const wild: ChatWild = { id: now.toString(36), guildId, channelId: channel.id, dex: picked.dex, min: picked.min, expiresAt: now + WILD_TTL_MS, ...(picked.dex === featured ? { featured: true } : {}) };
  wilds.set(channel.id, wild);
  const sent = await channel.send(await wildCard(container, wild)).catch((error: unknown) => {
    wilds.delete(channel.id);
    container.logger.warn("Não consegui mostrar o Pokémon selvagem do chat", error);
    return undefined;
  });
  if (!sent) return false;
  lastSpawn.set(guildId, now);
  wild.messageId = sent.id;
  await saveWild(container, wild);
  scheduleLeave(container, wild, (payload) => sent.edit(payload));
  return true;
}

/** Na hora, o selvagem vai embora e o cartão diz isso. */
function scheduleLeave(container: Container, wild: ChatWild, edit: (payload: V2Payload & { attachments: [] }) => Promise<unknown>): void {
  wild.timer = setTimeout(() => {
    if (wilds.get(wild.channelId) !== wild || wild.claimedBy) return;
    wilds.delete(wild.channelId);
    void dropWild(container, wild);
    const name = container.gameData.species(wild.dex)?.displayName ?? "Pokémon";
    void edit({ ...noticeCard("🍃 O " + monMention(container, wild.dex, name) + " selvagem foi embora."), attachments: [] }).catch(() => undefined);
  }, Math.max(0, wild.expiresAt - Date.now()));
  wild.timer.unref?.();
}

/**
 * Depois de reiniciar: os selvagens que ainda estavam esperando voltam (e vão embora na hora certa). O que foi embora
 * com o bot desligado (até um dia atrás) sai na hora, e a mensagem dele perde o Batalhar.
 */
export async function resumeChatWilds(client: Client, container: Container, now = Date.now()): Promise<number> {
  const saved = (await container.rooms?.list<SavedWild>("chat-wild", now - 86_400_000)) ?? [];
  for (const entry of saved) {
    const wild: ChatWild = { ...entry };
    wilds.set(wild.channelId, wild);
    scheduleLeave(container, wild, async (payload) => {
      const channel = await client.channels.fetch(wild.channelId).catch(() => null);
      if (channel?.isTextBased() && wild.messageId) await channel.messages.edit(wild.messageId, payload);
    });
  }
  return saved.filter((entry) => entry.expiresAt > now).length;
}

/**
 * Como no jogo, um Pokémon selvagem só encontra você onde eles aparecem: no mato e nas cavernas (land, Rock Smash) ou
 * surfando onde tem Pokémon na água. Na cidade, dentro de casa ou num prédio, não.
 */
export function wildCanFind(encounters: Record<string, unknown> | null | undefined, surfing: boolean): boolean {
  if (!encounters) return false;
  return Boolean(encounters.land || encounters.rockSmash || (surfing && encounters.water));
}

/**
 * Quem clicou primeiro leva o selvagem para o próprio jogo: ele aparece como uma parada (como o encontro da viagem) e a
 * mensagem do chat vira a tela do jogo dele, com o Batalhar. Devolve o motivo se não deu (o Pokémon continua lá).
 */
async function claim(container: Container, interaction: Parameters<typeof chatWildButton.execute>[0], wild: ChatWild): Promise<string | undefined> {
  const userId = interaction.user.id;
  const prefix = container.config.discord.prefix;
  const opened = await openSession(container, userId, interaction.user.username, interaction.guildId, interaction.guild);
  if ("error" in opened) return opened.error;
  const session = opened;
  const { state } = session;
  if (state.battle || (await container.battles.get(userId))) return "Você está numa batalha. Termine ela primeiro.";
  if (state.script || state.frames.length || state.travel) return "Termine o que está acontecendo no seu jogo primeiro (`" + prefix + "jogar`).";
  if (hasFlag(state, SAFARI_FLAG)) return "Na Safari Zone só dá para enfrentar os Pokémon de lá.";
  if (/^MAP_(POKEMON_TOWER|TRAINER_TOWER)/.test(state.map)) return "Daqui não dá para sair para batalhar.";
  const here = session.host.world.maps[state.map];
  if (!wildCanFind(here && wildEncounters(here, state), Boolean(state.surfing)))
    return "Ele só encontra você onde aparecem Pokémon selvagens no jogo: no mato, numa caverna ou surfando. Vá para uma rota ou caverna no `" + prefix + "jogar` e clique de novo.";
  // como nas trocas, um Pokémon de fora da Pokédex de Hoenn só entra lá com a National Dex
  if (state.region && !hasFlag(state, "FLAG_SYS_NATIONAL_DEX") && !container.gameData.species(wild.dex)?.pokedex.hoenn)
    return "Esse Pokémon não vive em Hoenn. Com a National Dex você pode enfrentar ele aqui também.";
  const party = (await container.pokemon.party(userId)).filter((owned) => !owned.data.isEgg);
  if (!party.length) return "Você ainda não tem Pokémon. Comece a aventura com `" + prefix + "jogar`.";
  if (!party.some((owned) => (owned.data.hp ?? 1) > 0)) return "A sua equipe está toda desmaiada. Passe num Centro Pokémon antes.";
  if (state.journey?.until !== undefined) {
    const stopped = await pauseJourney(session);
    if (stopped) {
      await saveSession(session);
      return "A sua viagem acabou de parar: " + stopped.line + " Abra o jogo com `" + prefix + "jogar`.";
    }
  }
  const level = wildLevel(wild.min, Math.max(...party.map((owned) => owned.data.level)), cryptoRng);
  const name = container.gameData.species(wild.dex)?.displayName ?? "Pokémon";
  const { text: _text, ...scene } = snapshot(session.host, "");
  state.travel = {
    until: Date.now(),
    label: "💬 O " + monMention(container, wild.dex, name) + " selvagem (Nv. " + level + ") do chat veio atrás de você!",
    arrival: { kind: "encounter", species: wild.dex, level },
    scene,
    hold: true,
  };
  // ele sai do chat e entra no jogo de quem clicou juntos: se o bot cai no meio, continua esperando no canal
  await atomic(container, async () => {
    await container.rooms?.delete("chat-wild", wild.channelId);
    await saveSession(session);
  });
  wilds.delete(wild.channelId);
  clearTimeout(wild.timer);
  // a batalha vai para o tópico de jogo de quem clicou: o cartão do chat só conta quem levou, e a tela nova sai lá
  const thread = await playerThread(interaction.client, container, interaction.guildId, userId);
  if (thread) {
    await interaction.update({ ...noticeCard("⚔️ O " + monMention(container, wild.dex, name) + " selvagem foi atrás de **" + interaction.user.displayName + "**. A batalha é no tópico de jogo dele: <#" + thread.id + ">."), attachments: [], allowedMentions: { parse: [] } });
    await deliverScreen(interaction.client, session, { guildId: interaction.guildId, channelId: thread.id }, { line: "💬 Você chamou o selvagem do chat: a batalha é aqui." });
    await interaction.followUp(ephemeral(errorNotice("⚔️ Ele está no seu tópico de jogo: <#" + thread.id + ">."))).catch(() => undefined);
    return undefined;
  }
  // sem tópico (servidor sem canal de jogo e jogador sem tópico): a mensagem do chat vira a tela do jogo, como antes
  await saveSession(session, { channelId: interaction.channelId!, messageId: interaction.message.id });
  const payload = await buildScreen(session);
  await interaction.update({ ...payload, attachments: [] });
  return undefined;
}

export const chatWildButton = defineButton({
  prefix: "cw",
  async execute(interaction, [channelId, id], container) {
    const wild = wilds.get(channelId ?? "");
    if (!wild || wild.id !== id || Date.now() >= wild.expiresAt) {
      await interaction.reply(ephemeral(errorNotice("Esse Pokémon já foi embora.")));
      return;
    }
    if (wild.claimedBy) {
      await interaction.reply(ephemeral(errorNotice(wild.claimedBy === interaction.user.id ? "Calma, ele já está indo até você!" : "<@" + wild.claimedBy + "> chegou primeiro!")));
      return;
    }
    wild.claimedBy = interaction.user.id;
    let error: string | undefined;
    try {
      error = await withCampaignLock(interaction.user.id, () => claim(container, interaction, wild));
    } finally {
      if (error !== undefined || wilds.get(wild.channelId) === wild) wild.claimedBy = undefined;
    }
    if (error) await interaction.reply(ephemeral(errorNotice(error)));
  },
});
