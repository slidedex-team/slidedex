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
import { hpBar, statusBadge } from "../../modules/trainers/presentParty.js";
import { COLORS, errorNotice, separator, text, v2, type V2Payload } from "../../modules/ui/v2.js";

const STATUS_TEXT = { sleep: "dormindo", freeze: "congelado", paralysis: "paralisado", poison: "envenenado", toxic: "muito envenenado", burn: "queimado" } as const;

function itemName(container: Container, item: string): string {
  const name = container.gameData.item(item)?.displayName ?? item;
  return (container.emojis.item(item, "") + " **" + name + "**").trim();
}

/** O cartão do .estado: o que dura pelo caminho (Repel, veneno, HP, ovos, Safari Zone, Surf e Day-Care). */
export function conditionCard(container: Container, condition: Condition): V2Payload {
  const card = new ContainerBuilder().setAccentColor(COLORS.neutral).addTextDisplayComponents(text("## Como está tudo"));
  const field: string[] = [];
  const { steps, again } = condition.repel;
  const reuse = again ? " · quando acabar, usa outro " + itemName(container, again) : "";
  field.push(steps > 0 ? "🧴 **Repel:** mais " + steps + (steps === 1 ? " passo" : " passos") + reuse : "🌿 **Sem Repel:** os Pokémon selvagens aparecem no mato" + reuse);
  if (condition.surf) field.push("🌊 Surfando com **" + condition.surf + "**");
  if (condition.safari) field.push("👣 **Safari Zone:** " + condition.safari.balls + " Safari Balls · " + condition.safari.steps + "/" + SAFARI_MAX_STEPS + " passos");
  card.addTextDisplayComponents(text(...field));
  card.addSeparatorComponents(separator());
  const mons = condition.party.map((mon) => {
    if (mon.egg !== undefined) return "🥚 **Ovo** · " + EGG_HATCH_TEXT[mon.egg];
    const status = mon.hp <= 0 ? " · desmaiado" : mon.status ? " · " + STATUS_TEXT[mon.status] : "";
    const poison = mon.hp > 0 && (mon.status === "poison" || mon.status === "toxic") ? "\n-# Perde 1 HP a cada " + POISON_STEPS + " passos (o próximo em " + condition.poisonNext + (condition.poisonNext === 1 ? " passo)" : " passos)") : "";
    return monMention(container, mon.species, mon.name) + " Nv. " + mon.level + statusBadge(container.emojis, mon.hp, mon.status) + "\n" + hpBar(container.emojis, mon.hp, mon.maxHp) + " " + mon.hp + "/" + mon.maxHp + status + poison;
  });
  card.addTextDisplayComponents(text("**Equipe**", ...(mons.length ? mons : ["Nenhum Pokémon na equipe."])));
  if (condition.daycare.length || condition.eggWaiting) {
    card.addSeparatorComponents(separator());
    const lines = condition.daycare.map((mon) => monMention(container, mon.species, mon.name) + " na Day-Care " + (mon.place === "route5" ? "da Route 5" : "de Four Island") + " · " + mon.steps + (mon.steps === 1 ? " passo" : " passos") + " desde que ficou lá");
    if (condition.eggWaiting) lines.push("🥚 O velhinho da Day-Care de Four Island tem um Ovo para você.");
    card.addTextDisplayComponents(text("**Day-Care**", ...lines));
  }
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
  description: "Mostra como está tudo agora: Repel, quem está envenenado ou desmaiado, o HP da equipe, ovos, Safari Zone e Day-Care.",
  aliases: ["status", "condicao", "condição", "efeitos"],
  slash: defineSlash({ data: slashCommand("estado", "Repel, veneno, HP da equipe, ovos, Safari Zone e Day-Care"), defer: true }),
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
