import { ContainerBuilder, type Guild } from "discord.js";
import { defineCommand } from "../../core/commands/types.js";
import type { Container } from "../../core/container.js";
import { EVENT_INFO, manualEvent, upcomingEvents, WEEKDAY_HOURS, WEEKEND_HOURS, type EventKind } from "../../modules/events/rules.js";
import { announceEventNow, currentEvent, describeEvent, eventTitle, manualEventNow, startManualEvent, stopManualEvent, type EventAudience } from "../../modules/events/service.js";
import { sightingIn, sightingLine } from "../../modules/sighting/service.js";
import { nextRaidAt, RAID_HOURS } from "../../modules/raid/rules.js";
import { raidIn, raidLine } from "../../modules/raid/service.js";
import { editionOf } from "../../domain/games.js";
import { COLORS, errorNotice, noticeCard, separator, text, v2, type V2Payload } from "../../modules/ui/v2.js";
import { addHeading, withTabs } from "../../modules/ui/hub.js";

const ts = (ms: number, style: string) => "<t:" + Math.floor(ms / 1000) + ":" + style + ">";

/** O evento de agora (com o que ele faz e até quando) e a agenda dos próximos. */
export function eventsCard(container: Container, owner = false, now = Date.now(), guildId?: string | null, to?: EventAudience): V2Payload {
  const prefix = container.config.discord.prefix;
  const active = currentEvent(now);
  const card = addHeading(new ContainerBuilder().setAccentColor(active?.kind === "brilho" ? COLORS.shiny : COLORS.brand), "🎉 Eventos", "Todo dia das " + WEEKDAY_HOURS[0] + "h às " + WEEKDAY_HOURS[1] + "h (no fim de semana, das " + WEEKEND_HOURS[0] + "h), para todo mundo.", "eventos");
  card.addTextDisplayComponents(
    active
      ? text("### Agora: " + eventTitle(container, active, true, to), describeEvent(container, active, true, to), "Até " + ts(active.end, "t") + " (" + ts(active.end, "R") + ").")
      : text("### Agora", "Nenhum evento valendo. O próximo começa " + ts(upcomingEvents(now, 1)[0]!.start, "R") + "."),
  );
  const sighting = sightingIn(guildId, now);
  if (sighting) card.addSeparatorComponents(separator()).addTextDisplayComponents(text("### Aparição no servidor", sightingLine(container, sighting) + ".", "-# Vá até lá no `" + prefix + "jogar` e use o botão **Enfrentar**."));
  const raid = raidIn(guildId, now);
  if (guildId)
    card.addSeparatorComponents(separator()).addTextDisplayComponents(
      raid
        ? text("### Raid no servidor", raidLine(container, raid, now) + ".", "-# Vá até lá no `" + prefix + "jogar` e use o botão **Entrar na raid**.")
        : text("### Raid no servidor", "A próxima começa " + ts(nextRaidAt(now), "R") + ". O lugar e o chefe são avisados 15 minutos antes."),
    );
  const next = upcomingEvents(now, 6).filter((event) => event.start > now).slice(0, 5);
  card.addSeparatorComponents(separator()).addTextDisplayComponents(text("### Próximos", ...next.map((event) => eventTitle(container, event, true, to) + " · " + ts(event.start, "f") + " até " + ts(event.end, "t"))));
  if (owner) card.addTextDisplayComponents(text("-# Dono do bot: `" + prefix + "eventos comecar surto|brilho|exp [horas]` começa um agora (o Surto sorteia o lugar), `" + prefix + "eventos comecar raid` abre uma raid neste servidor, no lugar onde você está, e `" + prefix + "eventos parar` encerra o que você começou."));
  return v2(card);
}

/** A versão de quem pediu a agenda; quem ainda não joga vê o Surto de todas. */
export async function audienceOf(container: Container, userId: string): Promise<EventAudience> {
  const state = (await container.campaigns?.get(userId))?.state;
  return state ? { edition: editionOf(state) } : {};
}

/** O Como funciona dos eventos: o horário e o que cada um faz. */
export function eventsInfo(): string[] {
  return [
    "## 🎉 Eventos",
    "Todo dia tem evento no jogo de todo mundo: das " + WEEKDAY_HOURS[0] + "h às " + WEEKDAY_HOURS[1] + "h nos dias de semana e das " + WEEKEND_HOURS[0] + "h às " + WEEKEND_HOURS[1] + "h no sábado e no domingo (horário de Brasília). O aviso sai no canal de avisos do servidor.",
    "✨ **Chuva de Brilho:** shiny 8 vezes mais comum.",
    "📈 **EXP em Dobro:** o dobro de EXP nas batalhas do jogo.",
    "🌿 **Surto:** metade dos Pokémon do mato do lugar são da espécie do Surto, um que a sua versão não tem por lá.",
    "### Aparição no servidor",
    "Às vezes um Pokémon forte aparece num lugar do servidor. Vá até lá no jogo e use **Enfrentar**: uma batalha por vez, e quem fugir ou perder deixa ele com o HP que sobrou para o próximo.",
    "### 🔥 Raid no servidor",
    "Todo dia às " + RAID_HOURS.map((hour) => hour + "h").join(" e às ") + ", um chefe com várias barras de HP aparece num lugar do servidor. Vá até lá e use **Entrar na raid**: todo mundo batalha ao mesmo tempo. Só dá EXP (não dá para capturar), e quem tira mais HP ganha mais.",
  ];
}

const KIND_ARGS: Record<string, EventKind> = { surto: "surto", brilho: "brilho", shiny: "brilho", exp: "experiencia", experiencia: "experiencia", experiência: "experiencia" };

/** .eventos comecar/parar: o dono do bot começa um evento agora (vale no lugar do da agenda) ou encerra o dele. */
async function ownerAction(container: Container, args: string[], who: { userId: string; guild: Guild | null }, now = Date.now()): Promise<string> {
  const [action, kindArg, hoursArg] = args.map((arg) => arg.toLowerCase());
  if (kindArg === "raid" && action !== "parar" && action !== "encerrar") {
    if (!who.guild || !container.startRaid) return "⚠️ A raid é de um servidor: use o comando dentro dele.";
    if (raidIn(who.guild.id, now)) return "⚠️ Já tem uma raid neste servidor.";
    const raid = await container.startRaid(who.guild, (await container.campaigns.get(who.userId))?.state.map);
    return raid ? "✅ " + raidLine(container, raid) + "." : "⚠️ Ninguém deste servidor passou por um lugar com mato ainda.";
  }
  if (action === "parar" || action === "encerrar") {
    if (!manualEventNow(now)) return "⚠️ Não tem evento seu valendo (os da agenda não dá para parar).";
    await stopManualEvent(container);
    return "🛑 Evento encerrado.";
  }
  const kind = KIND_ARGS[kindArg ?? ""];
  if (!kind) return "⚠️ Escolha o evento: `surto`, `brilho`, `exp` ou `raid`.";
  const hours = hoursArg === undefined ? 2 : Number(hoursArg.replace(",", "."));
  if (!Number.isFinite(hours) || hours < 0.25 || hours > 72) return "⚠️ A duração vai de 0,25 a 72 horas.";
  const event = manualEvent(kind, now, hours);
  await startManualEvent(container, event);
  const sent = await announceEventNow().catch(() => 0);
  return "✅ " + EVENT_INFO[kind].emoji + " Evento começado até " + ts(event.end, "f") + "." + (sent ? " Avisado em " + sent + (sent === 1 ? " servidor." : " servidores.") : "");
}

export default defineCommand({
  name: "eventos",
  description: "Mostra o evento de agora (Surto, Chuva de Brilho ou EXP em Dobro) e a agenda dos próximos.",
  aliases: ["agenda", "surto"],
  async execute({ message, args, container }) {
    const owner = container.permissions.isOwner(message.author.id);
    if (args.length && ["comecar", "começar", "iniciar", "parar", "encerrar"].includes(args[0]!.toLowerCase())) {
      if (!owner) {
        await message.reply(errorNotice("Só o dono do bot começa ou encerra eventos."));
        return;
      }
      await message.reply(noticeCard(await ownerAction(container, args, { userId: message.author.id, guild: message.guild })));
      return;
    }
    await message.reply(withTabs(eventsCard(container, owner, Date.now(), message.guildId, await audienceOf(container, message.author.id)), message.author.id, "eventos"));
  },
});
