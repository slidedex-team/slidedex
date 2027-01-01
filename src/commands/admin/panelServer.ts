import { ChannelType, type Client, type Guild } from "discord.js";
import { logWhat, tellPlayer } from "../../modules/moderation/commands.js";
import { closedText, GLOBAL } from "../../modules/moderation/moderation.js";
import { places } from "../../modules/moderation/places.js";
import { oakDisabled, setOakDisabled } from "../../modules/oak/oak.js";
import { errorChannelId, setErrorChannel } from "../../modules/ops/errorChannel.js";
import { channelSettings, missingPermissions, type ChannelKind } from "../../modules/playerThreads/channels.js";
import { LAUNCH_AT } from "../../modules/waitlist/waitlist.js";
import { confirm, durationOf, identity, personId, plainChannel, readable, refuse, untilNote, words, type Desk, type Input } from "./desk.js";
import { planTeaser, sendTeaser } from "./teaser.js";

/** A aba Servidor do painel: os canais, o Prof. Oak, os bans, os lugares fechados e o teaser de um servidor. */
const KINDS: ChannelKind[] = ["jogo", "aparicoes", "avisos"];
const LISTED = 50;

const guildsOf = ({ container, client }: Desk): Guild[] => {
  const official = container.config.discord.guildId;
  return [...client.guilds.cache.values()].sort((a, b) => Number(b.id === official) - Number(a.id === official) || a.name.localeCompare(b.name, "pt-BR"));
};
const guildOf = (desk: Desk, id: unknown): Guild => guildsOf(desk).find((guild) => guild.id === id) ?? refuse("O bot não está nesse servidor. Atualize a página.");

/** Os canais de texto na ordem em que aparecem no Discord, com o nome da categoria. */
function channelsOf(guild: Guild) {
  return [...guild.channels.cache.values()]
    .flatMap((channel) => (channel.type === ChannelType.GuildText || channel.type === ChannelType.GuildAnnouncement ? [channel] : []))
    .sort((a, b) => (a.parent?.rawPosition ?? -1) - (b.parent?.rawPosition ?? -1) || a.rawPosition - b.rawPosition)
    .map((channel) => ({ id: channel.id, nome: plainChannel(channel.name), ...(channel.parent ? { grupo: plainChannel(channel.parent.name) } : {}), ...(channel.type === ChannelType.GuildAnnouncement ? { anuncios: true } : {}) }));
}

const person = async (client: Client, id: string) => {
  const { nome, avatar } = await identity(client, id);
  return { id, nome, ...(avatar ? { avatar } : {}) };
};

async function server(desk: Desk, input: Input) {
  const { container, client, now } = desk;
  const guilds = guildsOf(desk);
  const guild = input.id === undefined ? (guilds[0] ?? refuse("O bot não está em nenhum servidor.")) : guildOf(desk, input.id);
  const [settings, oakOff, bans, locks, logs] = await Promise.all([
    container.guildSettings.get(guild.id),
    oakDisabled(container, guild.id),
    container.moderation?.bansIn(guild.id, now) ?? [],
    container.moderation?.locksIn(guild.id, now) ?? [],
    container.moderation?.logs(guild.id, 30) ?? [],
  ]);
  const chosen: Record<ChannelKind, string | null> = { jogo: settings.gameChannelId, aparicoes: settings.spawnChannelIds[0] ?? null, avisos: settings.announceChannelId };
  const errors = errorChannelId();
  return {
    servidores: guilds.map(({ id, name }) => ({ id, nome: name })),
    id: guild.id,
    canais: channelsOf(guild),
    escolhidos: KINDS.map((tipo) => {
      const channel = chosen[tipo] ? guild.channels.cache.get(chosen[tipo]!) : undefined;
      return { tipo, canal: channel ? channel.id : "", ...(chosen[tipo] && !channel ? { sumiu: true } : {}), falta: channel ? missingPermissions(channel, guild, tipo) : [] };
    }),
    erros: { canal: errors && guild.channels.cache.has(errors) ? errors : "", fora: Boolean(errors && !guild.channels.cache.has(errors)) },
    oak: !oakOff,
    teaser: now < LAUNCH_AT,
    banidos: await Promise.all(bans.slice(0, LISTED).map(async (ban) => ({ ...(await person(client, ban.userId)), global: ban.guildId === GLOBAL, ...(ban.until ? { ate: ban.until } : {}), ...(ban.reason ? { motivo: ban.reason } : {}) }))),
    totalBanidos: bans.length,
    fechados: await Promise.all(locks.slice(0, LISTED).map(async (lock) => ({ lugar: lock.place, nome: lock.label, global: lock.guildId === GLOBAL, ...(lock.userId ? { para: await person(client, lock.userId) } : {}), ...(lock.until ? { ate: lock.until } : {}), ...(lock.reason ? { motivo: lock.reason } : {}) }))),
    lugares: [...places().values()].map(({ key, label }) => ({ id: key, nome: label })).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")),
    registro: await Promise.all(logs.map(async (entry) => ({ em: entry.at, quem: (await identity(client, entry.by)).nome, texto: await readable(client, logWhat(entry).replace(" 🌐", " em todos os servidores")) }))),
  };
}

export const SERVER_READS = { servidor: server };

export const SERVER_ACTIONS: Record<string, (desk: Desk, input: Input) => Promise<string>> = {
  async canal(desk, input) {
    const guild = guildOf(desk, input.servidor);
    const kind = KINDS.find((entry) => entry === input.tipo) ?? refuse("Escolha qual canal mudar.");
    const result = await channelSettings(desk.container, guild, "", [kind, input.canal === "" ? "off" : "<#" + personId(input.canal) + ">"]);
    if (!result.ok) refuse(await readable(desk.client, result.text));
    return guild.name + ": " + result.text.replace(/^[^\p{L}]+/u, "");
  },
  async oak(desk, input) {
    const guild = guildOf(desk, input.servidor);
    const on = input.ligar === true;
    await setOakDisabled(desk.container, guild.id, !on, desk.now);
    return (on ? "Liguei" : "Desliguei") + " o Prof. Oak em " + guild.name + ".";
  },
  async erros(desk, input) {
    if (input.canal === "") {
      await setErrorChannel(desk.container, undefined);
      return "Os erros do bot não vão mais para um canal (continuam no log).";
    }
    const guild = guildOf(desk, input.servidor);
    const id = personId(input.canal);
    const channel = guild.channels.cache.get(id) ?? refuse("Não achei esse canal neste servidor.");
    const missing = missingPermissions(channel, guild, "avisos");
    if (missing.length) refuse("Falta ao bot nesse canal: " + missing.join(", ") + ".");
    await setErrorChannel(desk.container, id);
    return "Os avisos e erros do bot agora vão para <#" + id + ">, em " + guild.name + ".";
  },
  async fechar(desk, input) {
    const { container, client, by, now } = desk;
    const moderation = container.moderation ?? refuse("A moderação não está ligada neste bot.");
    const everywhere = input.global === true;
    const target = input.id ? personId(input.id) : undefined;
    if (everywhere && target) refuse("Barrar uma pessoa vale em um servidor de cada vez.");
    const guild = guildOf(desk, input.servidor);
    const place = places().get(words(input.lugar, 80)) ?? refuse("Escolha um lugar da lista.");
    const duration = durationOf(input.tempo);
    const reason = words(input.motivo, 300);
    const until = duration ? now + duration : undefined;
    const where = everywhere ? "em todos os servidores" : "em " + guild.name;
    if (!target) confirm(desk, input, "Fechar " + place.label + "?", ["Ninguém entra lá " + where + ", " + (duration ? "por " + words(input.tempo, 10) : "até alguém abrir") + ". Quem está dentro pode sair.", "Os andares e as partes do lugar fecham juntos.", reason ? "Quem tentar entrar vê este motivo: " + reason : "Quem tentar entrar não vê nenhum motivo."]);
    const lock = { guildId: everywhere ? GLOBAL : guild.id, place: place.key, label: place.label, maps: place.maps, ...(target ? { userId: target } : {}), by, at: now, ...(until ? { until } : {}), ...(reason ? { reason } : {}) };
    await moderation.lock(lock);
    if (target) await tellPlayer(container, client, guild.id, target, closedText(lock));
    return (target ? "Barrei <@" + target + "> de " : "Fechei ") + place.label + " " + where + ", " + untilNote(until) + "." + (reason ? " Motivo: " + reason : "");
  },
  async abrir(desk, input) {
    const { container, client, by, now } = desk;
    const everywhere = input.global === true;
    const target = input.id ? personId(input.id) : undefined;
    const guild = guildOf(desk, input.servidor);
    const had = (await container.moderation?.unlock(everywhere ? GLOBAL : guild.id, words(input.lugar, 80), target, by, now)) ?? refuse("Esse lugar já está aberto. Atualize a página.");
    if (target) await tellPlayer(container, client, guild.id, target, "✅ A moderação do servidor liberou **" + had.label + "** para você de novo.");
    return (target ? "Liberei <@" + target + "> em " : "Abri ") + had.label + " " + (everywhere ? "em todos os servidores" : "em " + guild.name) + ".";
  },
  async teaser(desk, input) {
    const { container, client } = desk;
    const guild = guildOf(desk, input.servidor);
    const plan = await planTeaser(container, guild, personId(input.canal), desk.now);
    if ("error" in plan) return refuse(await readable(client, plan.error));
    const { channel, role, known } = plan;
    confirm(desk, input, "Mandar o teaser em #" + plainChannel(channel.name) + "?", [
      "Sai agora em " + guild.name + ", com o trailer e o botão da waitlist, e só nesse canal.",
      role ? "Menciona o cargo " + role.name + " e mais ninguém." : "Não menciona ninguém.",
      ...(known ? ["O teaser já está nesse canal. Este seria o segundo."] : []),
    ]);
    const link = (await sendTeaser(container, guild, plan)) ?? refuse("O teaser já está saindo nesse canal.");
    return "Mandei o teaser em #" + plainChannel(channel.name) + ", em " + guild.name + ": " + link;
  },
};
