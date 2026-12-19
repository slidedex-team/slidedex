import { ContainerBuilder } from "discord.js";
import type { Container } from "../../core/container.js";
import { dayKey, shiftDay } from "../chat/rules.js";
import { COLORS, errorNotice, separator, text, v2, type V2Payload } from "../ui/v2.js";
import { usageLabel } from "./tracker.js";

const fmt = (value: number) => value.toLocaleString("pt-BR");

/**
 * O .adm uso: os últimos dias (7 se não disser) com as pessoas ativas, os comandos, os botões e os pedidos do site mais
 * usados, e os comandos que ninguém usou no período.
 */
export async function usageReport(container: Container, days: number, now = Date.now()): Promise<V2Payload | ReturnType<typeof errorNotice>> {
  const tracker = container.usage;
  if (!tracker) return errorNotice("A contagem de uso não está ligada neste bot.");
  await tracker.flush().catch(() => undefined);
  const span = Math.max(1, Math.min(90, Math.floor(days) || 7));
  const to = dayKey(now);
  const from = shiftDay(to, -(span - 1));
  const [totals, byDay, distinct] = await Promise.all([tracker.repository.totals(from, to), tracker.repository.activeByDay(from, to), tracker.repository.activeUsers(from, to)]);
  const prefix = container.config.discord.prefix;
  const of = (kind: string) => totals.filter((row) => row.key.startsWith(kind + ":"));
  const lines = (rows: { key: string; count: number }[], limit: number) => rows.slice(0, limit).map((row, index) => index + 1 + ". " + usageLabel(row.key, prefix) + " · **" + fmt(row.count) + "**");
  const commands = of("comando");
  const buttons = of("botao");
  const site = of("site");
  const chat = of("chat").reduce((sum, row) => sum + row.count, 0);
  const today = byDay.find((row) => row.day === to)?.users ?? 0;
  const average = byDay.length ? Math.round(byDay.reduce((sum, row) => sum + row.users, 0) / span) : 0;
  const { buildCommands } = await import("../../commands/index.js");
  const used = new Set(commands.map((row) => row.key.slice("comando:".length)));
  const unused = buildCommands()
    .map((command) => command.name)
    .filter((name) => !used.has(name))
    .sort();
  const period = span === 1 ? "hoje" : "nos últimos " + span + " dias";
  const card = new ContainerBuilder()
    .setAccentColor(COLORS.brand)
    .addTextDisplayComponents(
      text(
        "## 📊 Uso do bot " + period,
        "👥 Pessoas ativas: **" + fmt(today) + "** hoje, **" + fmt(average) + "** por dia em média e **" + fmt(distinct) + "** diferentes " + period + ".",
        "-# Conta quem usou um comando, um botão ou um pedido do site. " + (chat ? "Mensagens no chat " + period + ": " + fmt(chat) + "." : ""),
      ),
    )
    .addSeparatorComponents(separator())
    .addTextDisplayComponents(text("### Comandos (" + fmt(commands.reduce((sum, row) => sum + row.count, 0)) + ")", ...(commands.length ? lines(commands, 15) : ["Nenhum ainda."])))
    .addSeparatorComponents(separator())
    .addTextDisplayComponents(text("### Botões e menus (" + fmt(buttons.reduce((sum, row) => sum + row.count, 0)) + ")", ...(buttons.length ? lines(buttons, 12) : ["Nenhum ainda."])));
  if (site.length) card.addSeparatorComponents(separator()).addTextDisplayComponents(text("### Site", ...lines(site, 8)));
  if (unused.length) card.addSeparatorComponents(separator()).addTextDisplayComponents(text("### Ninguém usou " + period, unused.map((name) => "`" + prefix + name + "`").join(", ").slice(0, 1500)));
  card.addTextDisplayComponents(text("-# A contagem começou em 19/12/2026. `" + prefix + "adm uso 30` mostra os últimos 30 dias (até 90)."));
  return v2(card);
}
