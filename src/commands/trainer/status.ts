import { ContainerBuilder } from "discord.js";
import { defineCommand } from "../../core/commands/types.js";
import type { Container } from "../../core/container.js";
import { slashCommand } from "../../core/slash/build.js";
import { defineSlash } from "../../core/slash/types.js";
import { conditionOf, EGG_HATCH_TEXT, POISON_STEPS, SAFARI_MAX_STEPS, type Condition } from "../../modules/campaign/condition.js";
import { catchUpJourney } from "../../modules/campaign/journeyService.js";
import { abilitiesOf, openSession, saveSession, withCampaignLock } from "../../modules/campaign/service.js";
import type { CampaignState } from "../../modules/campaign/state.js";
import { monMention } from "../../modules/pokemon/monEmoji.js";
import { statusBadge } from "../../modules/trainers/presentParty.js";
import { COLORS, errorNotice, text, v2, type V2Payload } from "../../modules/ui/v2.js";

const STATUS_TEXT = { sleep: "dormindo", freeze: "congelado", paralysis: "paralisado", poison: "envenenado", toxic: "muito envenenado", burn: "queimado" } as const;

function itemName(container: Container, item: string): string {
  const name = container.gameData.item(item)?.displayName ?? item;
  return (container.emojis.item(item, "") + " **" + name + "**").trim();
}

/** O cartão do .estado: só o que está valendo agora (Repel, veneno e outros status, Safari Zone, Surf e ovos). */
export function conditionCard(container: Container, condition: Condition): V2Payload {
  const lines: string[] = [];
  const { steps, again } = condition.repel;
  const steps1 = (n: number) => n + (n === 1 ? " passo" : " passos");
  if (steps > 0) lines.push("🧴 **Repel** ativo: faltam " + steps1(steps) + (again ? " · quando acabar, usa outro " + itemName(container, again) : ""));
  for (const mon of condition.party) {
    if (mon.egg !== undefined || (mon.hp > 0 && !mon.status)) continue;
    const name = monMention(container, mon.species, mon.name) + statusBadge(container.emojis, mon.hp, mon.status);
    if (mon.hp <= 0) {
      lines.push(name + " desmaiado");
      continue;
    }
    const poisoned = mon.status === "poison" || mon.status === "toxic";
    lines.push(name + " " + STATUS_TEXT[mon.status!] + " · " + mon.hp + "/" + mon.maxHp + " HP" + (poisoned ? " · perde 1 HP a cada " + POISON_STEPS + " passos (o próximo em " + steps1(condition.poisonNext) + ")" : ""));
  }
  if (condition.surf) lines.push("🌊 Surfando com **" + condition.surf + "**");
  if (condition.safari) lines.push("👣 **Safari Zone:** " + condition.safari.balls + " Safari Balls · faltam " + steps1(condition.safari.left ?? Math.max(0, SAFARI_MAX_STEPS - condition.safari.steps)));
  for (const mon of condition.party) if (mon.egg !== undefined) lines.push("🥚 **Ovo:** " + EGG_HATCH_TEXT[mon.egg]);
  if (condition.eggWaiting) lines.push("🥚 O velhinho da Day-Care de Four Island tem um Ovo para você.");
  const card = new ContainerBuilder().setAccentColor(COLORS.neutral).addTextDisplayComponents(text("### Efeitos agora", ...(lines.length ? lines : ["Nada valendo agora: sem Repel e ninguém da equipe envenenado, paralisado, dormindo, queimado, congelado ou desmaiado."])));
  return v2(card);
}

/** O save de agora (com a viagem em dia, quando tem uma andando). */
async function currentState(container: Container, userId: string, username: string, guildId: string | null): Promise<CampaignState | { error: string } | undefined> {
  const row = await container.campaigns.get(userId);
  if (!row) return undefined;
  if (row.state.journey?.until === undefined) return row.state;
  const opened = await openSession(container, userId, username, guildId);
  if ("error" in opened) return opened;
  await catchUpJourney(opened);
  await saveSession(opened);
  return opened.state;
}

export default defineCommand({
  name: "estado",
  description: "Mostra os efeitos valendo agora: quantos passos faltam no Repel, quem está envenenado, paralisado ou desmaiado, a Safari Zone e os ovos.",
  aliases: ["status", "condicao", "condição", "efeitos"],
  slash: defineSlash({ data: slashCommand("estado", "Os efeitos valendo agora: Repel, veneno e outros status, Safari Zone e ovos"), defer: true }),
  async execute({ message, prefix, container }) {
    const userId = message.author.id;
    await withCampaignLock(userId, async () => {
      const state = await currentState(container, userId, message.author.username, message.guildId);
      if (!state) {
        await message.reply(errorNotice("Você ainda não começou o jogo. Use `" + prefix + "jogar`."));
        return;
      }
      if ("error" in state) {
        await message.reply(errorNotice(state.error));
        return;
      }
      const surfer = state.surfing ? (await abilitiesOf(container, userId, state)).moves.surf : undefined;
      await message.reply(conditionCard(container, await conditionOf(container, userId, state, surfer)));
    });
  },
});
