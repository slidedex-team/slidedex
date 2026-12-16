import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, StringSelectMenuBuilder, type MessageActionRowComponentBuilder } from "discord.js";
import type { Container } from "../../core/container.js";
import { customId } from "../../core/interactions/types.js";
import type { OwnedPokemon } from "../../db/repositories/PokemonRepository.js";
import { createShedinja, decidePendingMove, evolutionTarget, evolvePokemon, isHmMove } from "../../domain/evolution/index.js";
import { fieldItem, useItem, type ItemMessage, type ItemUseFailure, type PendingEvolution } from "../../domain/items/index.js";
import type { PokemonInstance } from "../../domain/pokemon/types.js";
import { IN_BATTLE_MESSAGE, inBattle } from "../battle/BattleService.js";
import { pokemonName } from "../pokemon/presentPokemon.js";
import { monMention } from "../pokemon/monEmoji.js";
import { STAT_LABELS } from "../presentation/labels.js";
import { hpBar, hpOf, partyScreenMon, STATUS_LABELS } from "../trainers/presentParty.js";
import { DEFAULT_REGION, REGIONS } from "../../domain/games.js";
import { battleRenderVersionGroup } from "../battle-render/index.js";
import { PARTY_DESCRIPTIONS, renderPartyScreen } from "../party-render/index.js";
import { attachment, COLORS, componentEmoji, gallery, text, v2, type V2Payload } from "../ui/v2.js";
import { bumpEvolutionCard, newReplayId, renderEvolutionClip, replayButton, storeEvolutionReplay } from "../evolution/evolutionClip.js";
import { nationalDexEnabled } from "../pokedex/dex.js";

interface PendingFlow {
  userId: string;
  moves: string[];
  evolution: PendingEvolution | null;
  shedinjaFrom: number | null;
  expiresAt: number;
  /** evolução que acabou de acontecer: o próximo card leva o GIF da tela de evolução */
  evolved?: { before: PokemonInstance; after: PokemonInstance } | null;
  /** evolução depois de uma batalha: o card final volta para o jogo com "Continuar" */
  afterBattle?: boolean;
}

const FLOW_TTL_MS = 15 * 60_000;
const flows = new Map<number, PendingFlow>();

const FAILURES: Record<ItemUseFailure, string> = {
  "unknown-item": "Esse item não existe.",
  "cannot-use": "O Professor Oak avisa: não é hora de usar isso!",
  "no-effect": "Não teria nenhum efeito.",
  "needs-move": "Escolha um golpe.",
  "invalid-move": "Esse golpe não existe nesse Pokémon.",
  "national-dex-required": "Esse Pokémon ainda não pode evoluir.",
};

export function currentHour(date = new Date()): number {
  return Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone: "America/Sao_Paulo" }).format(date));
}

function moveName(container: Container, move: string): string {
  return container.gameData.move(move)?.displayName ?? move;
}

export function itemMessage(container: Container, name: string, message: ItemMessage): string {
  switch (message.key) {
    case "hp-restored":
      return `${name} recuperou ${message.amount} de HP.`;
    case "cured-poison":
      return `${name} foi curado do veneno.`;
    case "woke-up":
      return `${name} acordou.`;
    case "burn-healed":
      return `A queimadura de ${name} foi curada.`;
    case "thawed-out":
      return `${name} descongelou.`;
    case "cured-paralysis":
      return `${name} foi curado da paralisia.`;
    case "became-healthy":
      return `${name} ficou saudável.`;
    case "pp-restored":
      return "O PP foi restaurado.";
    case "base-stat-raised":
      return `${STAT_LABELS[message.stat]} de ${name} aumentou.`;
    case "pp-increased":
      return `O PP de ${moveName(container, message.move)} aumentou.`;
    case "level-up":
      return `${name} subiu para o nível ${message.level}!`;
    case "move-learned":
      return `${name} aprendeu ${moveName(container, message.move)}!`;
    case "friendly-base-stat-fell":
      return `${name} ficou mais amigável! ${STAT_LABELS[message.stat]} base caiu!`;
    case "friendly-base-stat-cant-fall":
      return `${name} ficou mais amigável! ${STAT_LABELS[message.stat]} base não pode cair mais!`;
    case "adores-base-stat-fell":
      return `${name} adorou! ${STAT_LABELS[message.stat]} base caiu!`;
  }
}

function card(lines: string[], color: number = COLORS.success, rows: ActionRowBuilder<MessageActionRowComponentBuilder>[] = [], image?: ReturnType<typeof attachment>): V2Payload {
  const container = new ContainerBuilder().setAccentColor(color);
  if (image) container.addMediaGalleryComponents(gallery({ url: image.url, description: "Evolução" }));
  container.addTextDisplayComponents(text(...lines));
  for (const row of rows) container.addActionRowComponents(row);
  return v2(container, image ? [image.file] : []);
}

/**
 * Card do fluxo (golpes, evolução, Shedinja). Logo depois de uma evolução ele vem com o GIF da tela de evolução; a
 * versão parada (último quadro e botão de rever) fica guardada para a troca quando o GIF acabar.
 */
async function present(container: Container, flow: PendingFlow, lines: string[], color: number = COLORS.success, rows: ActionRowBuilder<MessageActionRowComponentBuilder>[] = []): Promise<V2Payload> {
  bumpEvolutionCard(flow.userId);
  if (flow.afterBattle && !rows.length) rows = [new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(new ButtonBuilder().setCustomId(customId("jg", flow.userId, "after")).setLabel("Continuar").setEmoji("▶️").setStyle(ButtonStyle.Primary))];
  const evolved = flow.evolved;
  flow.evolved = null;
  const clip = evolved ? await renderEvolutionClip(container, evolved.before, evolved.after) : undefined;
  if (!clip) return card(lines, color, rows);
  const replayId = newReplayId();
  const animated = card(lines, color, rows, attachment(clip.gif, "evolucao.gif"));
  const still = card(lines, color, [...rows, replayButton(replayId)], attachment(clip.png, "evolucao.png"));
  storeEvolutionReplay(replayId, { key: flow.userId, users: [flow.userId], animated, still, durationMs: clip.durationMs, bytes: clip.gif.length });
  return animated;
}

function partyMemberLine(container: Container, data: PokemonInstance): string {
  const { hp, maxHp } = hpOf(container, data);
  const status = hp <= 0 ? " `FNT`" : data.status ? ` \`${STATUS_LABELS[data.status]}\`` : "";
  return `${container.emojis.pokemon(data.species)} **${pokemonName(container, data)}** Nv. ${data.level}${status} ${hpBar(container.emojis, hp, maxHp, 6)} \`${hp}/${maxHp}\``;
}

export function isFieldUsable(item: string, versionGroup: PokemonInstance["versionGroup"]): boolean {
  return fieldItem(item, versionGroup) !== undefined;
}

function moveTypeEmoji(container: Container, move: string): string {
  const type = container.gameData.move(move)?.type;
  return (type && container.emojis.type(type, "")) || "⚔️";
}

/** DisplayPartyPokemonDataForMoveTutorOrEvolutionItem: com a pedra de evolução, quem não evolui com ela mostra "Sem uso." no lugar do HP. */
function pickerMon(container: Container, data: PokemonInstance, item: string) {
  const mon = partyScreenMon(container, data);
  if (fieldItem(item, data.versionGroup)?.use !== "evolution-stone") return mon;
  const check = evolutionTarget(container.gameData, data, { kind: "item", item });
  return check.evolves || check.reason === "national-dex-required" ? mon : { ...mon, description: PARTY_DESCRIPTIONS.noUse };
}

/**
 * Escolha do Pokémon para um item fora da batalha: a tela de Pokémon do jogo (como no comando de equipe) com
 * "Usar em qual POKéMON?"; ▲▼ movem o cursor e o botão usa no Pokémon marcado.
 */
export async function partyPicker(container: Container, userId: string, item: string, cursor = 0, guildId: string | null = null): Promise<V2Payload> {
  const [party, settings] = await Promise.all([container.game.party(userId), guildId ? container.guildSettings.get(guildId) : undefined]);
  const itemData = container.gameData.item(item);
  const slot = party.length ? ((Math.trunc(cursor) % party.length) + party.length) % party.length : 0;
  const versionGroup = battleRenderVersionGroup(REGIONS[settings?.region ?? DEFAULT_REGION].spritePriority[0]);
  const png = party.length
    ? await renderPartyScreen({ versionGroup, party: party.map((owned) => pickerMon(container, owned.data, item)), cursor: slot, message: "Usar em qual POKéMON?" }, { scale: 3 }).catch((error: unknown) => {
        container.logger?.warn("Falha ao desenhar a tela de Pokémon", error);
        return undefined;
      })
    : undefined;
  const image = png ? attachment(png, "equipe.png") : undefined;
  const box = new ContainerBuilder().setAccentColor(COLORS.neutral).addTextDisplayComponents(text("### " + container.emojis.item(item, "🎒") + " " + (itemData?.displayName ?? item), "-# " + (itemData?.shortEffect ?? "")));
  if (image) box.addMediaGalleryComponents(gallery({ url: image.url, description: "Usar em qual Pokémon?" }));
  else box.addTextDisplayComponents(text("Usar em qual Pokémon?", ...party.map((owned, index) => "**" + (index + 1) + ".** " + partyMemberLine(container, owned.data))));
  const selected = party[slot];
  if (selected) {
    const last = party.length - 1;
    const nav = (label: string, next: number, direction: string) => new ButtonBuilder().setCustomId(customId("usecur", userId, item, next, direction)).setLabel(label).setStyle(ButtonStyle.Secondary);
    const use = new ButtonBuilder()
      .setCustomId(customId("use", userId, item, slot))
      .setLabel(("Usar em " + pokemonName(container, selected.data)).slice(0, 80))
      .setStyle(ButtonStyle.Primary)
      .setEmoji(componentEmoji(container.emojis.pokemon(selected.data.species, "❔"))!);
    // o CANCELAR da tela: o item continua na mochila
    const cancel = new ButtonBuilder().setCustomId(customId("usex", userId, item)).setLabel("Cancelar").setStyle(ButtonStyle.Secondary).setEmoji("✖️");
    box.addActionRowComponents(new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(nav("▲", slot <= 0 ? last : slot - 1, "u"), nav("▼", slot >= last ? 0 : slot + 1, "d"), use, cancel));
    box.addActionRowComponents(
      new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(customId("usesel", userId, item))
          .setPlaceholder("Escolha um Pokémon")
          .addOptions(
            party.map((owned, index) => {
              const { hp, maxHp } = hpOf(container, owned.data);
              const emoji = componentEmoji(container.emojis.pokemon(owned.data.species));
              return {
                label: (pokemonName(container, owned.data) + " · Nv. " + owned.data.level + " · " + hp + "/" + maxHp + " HP").slice(0, 100),
                value: String(index),
                ...(owned.data.status ? { description: STATUS_LABELS[owned.data.status] } : {}),
                ...(emoji ? { emoji } : {}),
              };
            }),
          ),
      ),
    );
  }
  return v2(box, image ? [image.file] : []);
}

function movePicker(container: Container, userId: string, item: string, slot: number, owned: OwnedPokemon): V2Payload {
  const row = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
    owned.data.moves.map((move, index) =>
      new ButtonBuilder()
        .setCustomId(customId("use", userId, item, slot, index))
        .setLabel(`${moveName(container, move.move)} (${move.pp} PP)`.slice(0, 80))
        .setStyle(ButtonStyle.Secondary)
        .setEmoji(componentEmoji(moveTypeEmoji(container, move.move))!),
    ),
  );
  return card([`Em qual golpe de ${monMention(container, owned.data.species, pokemonName(container, owned.data))} usar **${container.gameData.item(item)?.displayName ?? item}**?`], COLORS.neutral, [row]);
}

export async function useItemFromBag(container: Container, userId: string, item: string, slot: number, moveIndex?: number): Promise<V2Payload> {
  if (await inBattle(container, userId)) return card([IN_BATTLE_MESSAGE], COLORS.error);
  const party = await container.game.party(userId);
  const owned = party[slot];
  if (!owned) return card(["Esse Pokémon não está mais na equipe."], COLORS.error);
  const bag = await container.bag.get(userId);
  const itemData = container.gameData.item(item);
  if (!itemData || !bag[itemData.name]) return card([`Você não tem **${itemData?.displayName ?? item}**.`], COLORS.error);

  const result = useItem(container.gameData, owned.data, itemData.name, { moveIndex, evolution: { hour: currentHour(), nationalDex: await nationalDexEnabled(container, userId) } });
  if (result.reason === "needs-move") return movePicker(container, userId, itemData.name, slot, owned);
  if (!result.ok) return card([FAILURES[result.reason ?? "no-effect"]], COLORS.error);
  if (result.consumed && !(await container.bag.take(userId, itemData.name, 1))) return card([`Você não tem **${itemData.displayName}**.`], COLORS.error);
  await container.pokemon.update(owned.id, result.pokemon);

  const name = pokemonName(container, owned.data);
  const lines = [`Você usou ${container.emojis.item(itemData.name, "")} **${itemData.displayName}** em ${monMention(container, owned.data.species, name)}.`, ...result.messages.map((message) => itemMessage(container, name, message))];
  const flow: PendingFlow = { userId, moves: result.pendingMoves, evolution: result.evolution, shedinjaFrom: null, expiresAt: Date.now() + FLOW_TTL_MS };
  return continueFlow(container, owned.id, lines, flow);
}

async function applyEvolution(container: Container, owned: OwnedPokemon, evolution: PendingEvolution, flow: PendingFlow, lines: string[]): Promise<void> {
  const before = pokemonName(container, owned.data);
  const result = evolvePokemon(container.gameData, owned.data, { species: evolution.species });
  await container.pokemon.update(owned.id, result.pokemon);
  flow.evolved = { before: owned.data, after: result.pokemon };
  container.activity?.({ kind: "evolved", userId: owned.ownerId, from: owned.data, to: result.pokemon });
  const target = container.gameData.species(result.to)!;
  lines.push(`🎉 Parabéns! Seu ${monMention(container, owned.data.species, before)} evoluiu para ${monMention(container, result.to, target.displayName)}!`);
  const after = pokemonName(container, result.pokemon);
  for (const move of result.learnedMoves) lines.push(`${after} aprendeu ${moveName(container, move)}!`);
  flow.moves = result.pendingMoves;
  flow.evolution = null;
  if (result.spawnsShedinja) flow.shedinjaFrom = result.from;
}

async function continueFlow(container: Container, pokemonId: number, lines: string[], flow: PendingFlow): Promise<V2Payload> {
  for (;;) {
    const owned = await container.pokemon.findById(pokemonId);
    if (!owned) {
      flows.delete(pokemonId);
      return present(container, flow, lines);
    }
    const name = pokemonName(container, owned.data);

    const [move] = flow.moves;
    if (move) {
      flows.set(pokemonId, flow);
      const row = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
        owned.data.moves.map((slot, index) =>
          new ButtonBuilder()
            .setCustomId(customId("learn", flow.userId, pokemonId, index))
            .setLabel(moveName(container, slot.move).slice(0, 80))
            .setStyle(ButtonStyle.Secondary)
            .setEmoji(componentEmoji(moveTypeEmoji(container, slot.move))!)
            .setDisabled(isHmMove(slot.move)),
        ),
      );
      const skip = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
        new ButtonBuilder().setCustomId(customId("learn", flow.userId, pokemonId, -1)).setLabel(`Não aprender ${moveName(container, move)}`.slice(0, 80)).setStyle(ButtonStyle.Danger).setEmoji(componentEmoji(moveTypeEmoji(container, move))!),
      );
      return present(
        container,
        flow,
        [...lines, "", `${monMention(container, owned.data.species, name)} está tentando aprender **${moveName(container, move)}**, mas já conhece quatro golpes. Esquecer qual golpe?`],
        COLORS.warning,
        [row, skip],
      );
    }

    if (flow.evolution) {
      if (!flow.evolution.cancelable) {
        await applyEvolution(container, owned, flow.evolution, flow, lines);
        continue;
      }
      flows.set(pokemonId, flow);
      const row = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
        new ButtonBuilder().setCustomId(customId("evo", flow.userId, pokemonId, "yes")).setLabel("Evoluir").setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(customId("evo", flow.userId, pokemonId, "no")).setLabel("Parar (B)").setStyle(ButtonStyle.Secondary),
      );
      return present(container, flow, [...lines, ...(lines.length ? [""] : []), `O quê? ${monMention(container, owned.data.species, name)} está evoluindo!`], COLORS.shiny, [row]);
    }

    if (flow.shedinjaFrom !== null) {
      const party = await container.game.party(flow.userId);
      const shedinja = createShedinja(container.gameData, owned.data, { preEvolution: flow.shedinjaFrom, partySize: party.length });
      flow.shedinjaFrom = null;
      if (shedinja) {
        await container.game.addPokemon(flow.userId, shedinja, owned.guildId);
        lines.push(`✨ Um ${container.emojis.pokemon(shedinja.species)} **Shedinja** apareceu na sua equipe!`);
      }
      continue;
    }

    flows.delete(pokemonId);
    return present(container, flow, lines);
  }
}

/** Evolução por nível depois de uma batalha vencida (TryEvolvePokemon): pergunta como no Rare Candy, dá para parar. */
export function startBattleEvolution(container: Container, userId: string, owned: OwnedPokemon, evolution: PendingEvolution): Promise<V2Payload> {
  const flow: PendingFlow = { userId, moves: [], evolution, shedinjaFrom: null, expiresAt: Date.now() + FLOW_TTL_MS, afterBattle: true };
  return continueFlow(container, owned.id, [], flow);
}

function takeFlow(userId: string, pokemonId: number): PendingFlow | undefined {
  const flow = flows.get(pokemonId);
  if (!flow || flow.userId !== userId) return undefined;
  if (flow.expiresAt < Date.now()) {
    flows.delete(pokemonId);
    return undefined;
  }
  return flow;
}

export async function decideMove(container: Container, userId: string, pokemonId: number, slot: number): Promise<V2Payload> {
  const flow = takeFlow(userId, pokemonId);
  const owned = await container.pokemon.findById(pokemonId);
  if (!flow || !owned || owned.ownerId !== userId) return card(["Essa escolha expirou."], COLORS.error);
  const move = flow.moves[0]!;
  const name = pokemonName(container, owned.data);
  const decision = decidePendingMove(container.gameData, owned.data, flow.moves, slot < 0 ? null : slot);
  if (!decision.ok) return card([decision.reason === "hm-move" ? "Golpes de HM não podem ser esquecidos agora." : "Escolha inválida."], COLORS.error);
  await container.pokemon.update(pokemonId, decision.pokemon);
  const lines = decision.forgotten
    ? [`1, 2 e... Pronto! ${monMention(container, owned.data.species, name)} esqueceu **${moveName(container, decision.forgotten)}** e aprendeu **${moveName(container, move)}**!`]
    : [`${monMention(container, owned.data.species, name)} não aprendeu **${moveName(container, move)}**.`];
  for (const learned of decision.learned.filter((learned) => learned !== move)) lines.push(`${name} aprendeu ${moveName(container, learned)}!`);
  flow.moves = decision.pending;
  return continueFlow(container, pokemonId, lines, flow);
}

export async function decideEvolution(container: Container, userId: string, pokemonId: number, evolve: boolean): Promise<V2Payload> {
  const flow = takeFlow(userId, pokemonId);
  const owned = await container.pokemon.findById(pokemonId);
  if (!flow?.evolution || !owned || owned.ownerId !== userId) return card(["Essa escolha expirou."], COLORS.error);
  const lines: string[] = [];
  if (evolve) await applyEvolution(container, owned, flow.evolution, flow, lines);
  else {
    lines.push(`Hã? ${monMention(container, owned.data.species, pokemonName(container, owned.data))} parou de evoluir!`);
    flow.evolution = null;
  }
  return continueFlow(container, pokemonId, lines, flow);
}

