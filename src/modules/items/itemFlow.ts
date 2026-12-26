import { editionOf } from "../../domain/games.js";
import { gameOf } from "../../db/saves.js";
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, StringSelectMenuBuilder, type MessageActionRowComponentBuilder } from "discord.js";
import type { Container } from "../../core/container.js";
import { afterCommit, atomic } from "../../db/atomic.js";
import { customId } from "../../core/interactions/types.js";
import type { OwnedPokemon } from "../../db/repositories/PokemonRepository.js";
import { createShedinja, decidePendingMove, evolutionTarget, evolvePokemon, isHmMove, learnMoves } from "../../domain/evolution/index.js";
import { fieldItem, useItem, type ItemMessage, type ItemUseFailure, type PendingEvolution } from "../../domain/items/index.js";
import { MAX_MON_MOVES, type PokemonInstance } from "../../domain/pokemon/types.js";
import { IN_BATTLE_MESSAGE, inBattle } from "../battle/BattleService.js";
import { withCampaignLock } from "../campaign/lock.js";
import { pokemonName } from "../pokemon/presentPokemon.js";
import { monMention } from "../pokemon/monEmoji.js";
import { STAT_LABELS } from "../presentation/labels.js";
import { hpBar, hpOf, partyScreenMon, STATUS_LABELS, statusBadge } from "../trainers/presentParty.js";
import { PARTY_DESCRIPTIONS, renderPartyScreen } from "../party-render/index.js";
import { row as pickRow, selectMenu } from "../ui/picker.js";
import { attachment, COLORS, componentEmoji, gallery, text, v2, type V2Payload } from "../ui/v2.js";
import { bumpEvolutionCard, newReplayId, renderEvolutionClip, replayButton, storeEvolutionReplay } from "../evolution/evolutionClip.js";
import { evolvesFreely } from "../pokedex/dex.js";
import { notTheTimeText } from "../campaign/itemAdvice.js";
import { withEdition } from "../campaign/edition.js";
import { loadWorld } from "../campaign/world.js";
import { noteBagItem } from "../campaign/emerald/decorEffects.js";
import { countInTurn, lockedCampaign } from "../campaign/gameStats.js";
import { currentMapsec } from "../pokemon/metLocation.js";
import { adjustFriendship } from "../../domain/battle/friendship.js";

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
  /** a TM ou HM que ensina o golpe pendente (a TM sai da mochila quando o golpe é aprendido) */
  machine?: string;
  /** os golpes pendentes vêm da cena de evolução (Task_EvolutionScene/Task_TradeEvolutionScene); sem isso, do menu de equipe */
  scene?: boolean;
}

const FLOW_TTL_MS = 15 * 60_000;
const flows = new Map<number, PendingFlow>();

const FAILURES: Record<ItemUseFailure, string> = {
  "unknown-item": "Não conheço esse item. Confira o nome na mochila.",
  "cannot-use": "O Prof. Oak avisa: não é hora de usar isso!",
  "no-effect": "Não teria nenhum efeito.",
  "needs-move": "Escolha um golpe.",
  "invalid-move": "Esse Pokémon não conhece esse golpe.",
  "national-dex-required": "Esse Pokémon ainda não pode evoluir: essa evolução só acontece depois que o Prof. Oak libera a National Dex.",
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

/** O cartão pronto ou o desenho que falta (o GIF da evolução leva segundos: fica para depois da vez do jogador). */
type Screen = V2Payload | (() => Promise<V2Payload>);

/** Na vez do jogador, com tudo lido de novo: o item gasto e o efeito dele valem juntos, e duas telas não usam o mesmo. */
async function inTurn(container: Container, userId: string, task: () => Promise<Screen>): Promise<V2Payload> {
  const screen = await withCampaignLock(userId, async (): Promise<Screen> => {
    if (await inBattle(container, userId)) return card([IN_BATTLE_MESSAGE], COLORS.error);
    return atomic(container, task);
  });
  return typeof screen === "function" ? screen() : screen;
}

/**
 * Card do fluxo (golpes, evolução, Shedinja). Logo depois de uma evolução ele vem com o GIF da tela de evolução; a
 * versão parada (último quadro e botão de rever) fica guardada para a troca quando o GIF acabar.
 */
function present(container: Container, flow: PendingFlow, lines: string[], color: number = COLORS.success, rows: ActionRowBuilder<MessageActionRowComponentBuilder>[] = []): () => Promise<V2Payload> {
  bumpEvolutionCard(flow.userId);
  if (flow.afterBattle && !rows.length) rows = [new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(new ButtonBuilder().setCustomId(customId("jg", flow.userId, "after")).setLabel("Continuar").setEmoji("▶️").setStyle(ButtonStyle.Primary))];
  const evolved = flow.evolved;
  flow.evolved = null;
  return async () => {
    const clip = evolved ? await renderEvolutionClip(container, evolved.before, evolved.after) : undefined;
    if (!clip) return card(lines, color, rows);
    const replayId = newReplayId();
    const animated = card(lines, color, rows, attachment(clip.gif, "evolucao.gif"));
    const still = card(lines, color, [...rows, replayButton(replayId)], attachment(clip.png, "evolucao.png"));
    storeEvolutionReplay(replayId, { key: flow.userId, users: [flow.userId], animated, still, durationMs: clip.durationMs, bytes: clip.gif.length });
    return animated;
  };
}

function partyMemberLine(container: Container, data: PokemonInstance): string {
  const { hp, maxHp } = hpOf(container, data);
  const status = statusBadge(container.emojis, hp, data.status);
  return `${container.emojis.pokemon(data.species)} **${pokemonName(container, data)}** Nv. ${data.level}${status} ${hpBar(container.emojis, hp, maxHp, 6)} \`${hp}/${maxHp}\``;
}

export function isFieldUsable(item: string, versionGroup: PokemonInstance["versionGroup"]): boolean {
  return fieldItem(item, versionGroup) !== undefined;
}

/** O golpe de uma TM ou HM (a tabela do FireRed), ou undefined se o item não é uma. */
export function machineMove(container: Container, item: string): string | undefined {
  return container.gameData.machines("firered-leafgreen").find((machine) => machine.item === item)?.move;
}

export type MachineCheck = "ok" | "cannot" | "knows";

/**
 * CanMonLearnTMTutor (party_menu.c:1867): ovo não aprende; depois a lista de TM/HM da espécie (CanMonLearnTMHM) e só então quem
 * já sabe o golpe é APRENDIDO, então quem sabe um golpe que a espécie não aprende por TM continua NÃO APTO.
 */
export function machineCheck(container: Container, data: PokemonInstance, move: string): MachineCheck {
  if (data.isEgg) return "cannot";
  const species = container.gameData.species(data.species);
  const learnset = species ? (container.gameData.learnset(species.name, "firered-leafgreen") ?? container.gameData.learnset(species.name, data.versionGroup)) : undefined;
  if (!learnset?.machine.includes(move)) return "cannot";
  return data.moves.some((slot) => slot.move === move) ? "knows" : "ok";
}

const MACHINE_DESCRIPTIONS: Record<MachineCheck, string> = { ok: PARTY_DESCRIPTIONS.able, cannot: PARTY_DESCRIPTIONS.notAble, knows: PARTY_DESCRIPTIONS.learned };

/** A HM não se gasta; a TM some da mochila depois de ensinar (Gen 3). */
function isHm(item: string): boolean {
  return /^hm\d+$/.test(item);
}

function moveTypeEmoji(container: Container, move: string): string {
  const type = container.gameData.move(move)?.type;
  return (type && container.emojis.type(type, "")) || "⚔️";
}

/**
 * DisplayPartyPokemonDataForMoveTutorOrEvolutionItem: com a pedra de evolução, quem não evolui com ela mostra "Sem uso." no lugar
 * do HP. A checagem é o EVO_MODE_ITEM_CHECK, que não olha a Everstone: quem segura uma aparece normal e, ao usar, não tem efeito.
 */
export function pickerMon(container: Container, data: PokemonInstance, item: string) {
  const mon = partyScreenMon(container, data);
  const move = machineMove(container, item);
  if (move) return { ...mon, description: MACHINE_DESCRIPTIONS[machineCheck(container, data, move)] };
  if (fieldItem(item, data.versionGroup)?.use !== "evolution-stone") return mon;
  const check = evolutionTarget(container.gameData, data, { kind: "item", item, check: true });
  return check.evolves || check.reason === "national-dex-required" ? mon : { ...mon, description: PARTY_DESCRIPTIONS.noUse };
}

/**
 * Escolha do Pokémon para um item fora da batalha: a tela de Pokémon do jogo (como no comando de equipe) com
 * "Usar em qual POKéMON?"; ▲▼ movem o cursor e o botão usa no Pokémon marcado.
 */
export async function partyPicker(container: Container, userId: string, item: string, cursor = 0, guildId: string | null = null): Promise<V2Payload> {
  const party = await container.game.party(userId);
  const itemData = container.gameData.item(item);
  const slot = party.length ? ((Math.trunc(cursor) % party.length) + party.length) % party.length : 0;
  const versionGroup = gameOf(userId);
  // TM/HM: "Ensinar a qual POKéMON?" com APTO!/NÃO APTO!/APRENDIDO no lugar do HP (DisplayPartyPokemonDataToTeachMove)
  const move = machineMove(container, item);
  const question = move ? "Ensinar " + moveName(container, move) + " a qual Pokémon?" : "Usar em qual Pokémon?";
  const png = party.length
    ? await renderPartyScreen({ versionGroup, party: party.map((owned) => pickerMon(container, owned.data, item)), cursor: slot, message: move ? PARTY_DESCRIPTIONS.teachWhich : "Usar em qual POKéMON?" }, { scale: 3 }).catch((error: unknown) => {
        container.logger?.warn("Falha ao desenhar a tela de Pokémon", error);
        return undefined;
      })
    : undefined;
  const image = png ? attachment(png, "equipe.png") : undefined;
  const title = (itemData?.displayName ?? item) + (move ? " · " + moveName(container, move) : "");
  const moveData = move ? container.gameData.move(move) : undefined;
  const about = moveData ? container.text.moveDescription(moveData) : itemData && container.text.itemDescription(itemData);
  const box = new ContainerBuilder().setAccentColor(COLORS.neutral).addTextDisplayComponents(text("### " + container.emojis.item(item, "🎒") + " " + title, about ? "-# " + about : null));
  if (image) box.addMediaGalleryComponents(gallery({ url: image.url, description: question }));
  else box.addTextDisplayComponents(text(question, ...party.map((owned, index) => "**" + (index + 1) + ".** " + partyMemberLine(container, owned.data))));
  const selected = party[slot];
  // escolher no select só move o cursor da tela; o botão é que usa (dá para conferir o HP antes)
  if (selected) {
    box.addActionRowComponents(
      pickRow(
        selectMenu(
          customId("usecur", userId, item),
          question,
          party.map((owned, index) => {
            const { hp, maxHp } = hpOf(container, owned.data);
            return {
              label: pokemonName(container, owned.data) + " · Nv. " + owned.data.level + " · " + hp + "/" + maxHp + " HP",
              value: String(index),
              description: move ? MACHINE_DESCRIPTIONS[machineCheck(container, owned.data, move)] : owned.data.status ? STATUS_LABELS[owned.data.status] : undefined,
              emoji: componentEmoji(container.emojis.pokemon(owned.data.species)),
            };
          }),
          String(slot),
        ),
      ),
    );
    const use = new ButtonBuilder()
      .setCustomId(customId("use", userId, item, slot))
      .setLabel(((move ? "Ensinar a " : "Usar em ") + pokemonName(container, selected.data)).slice(0, 80))
      .setStyle(ButtonStyle.Primary)
      .setDisabled(move ? machineCheck(container, selected.data, move) !== "ok" : false)
      .setEmoji(componentEmoji(container.emojis.pokemon(selected.data.species, "❔"))!);
    // de volta para a mochila, com o cursor no item (o item continua lá)
    const pocket = itemData?.pocket ?? "items";
    const bag = new ButtonBuilder().setCustomId(customId("bag", userId, pocket, item, "voltar")).setLabel("Mochila").setStyle(ButtonStyle.Secondary).setEmoji("🎒");
    box.addActionRowComponents(pickRow(use, bag));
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

export function useItemFromBag(container: Container, userId: string, item: string, slot: number, moveIndex?: number): Promise<V2Payload> {
  return inTurn(container, userId, () => applyItem(container, userId, item, slot, moveIndex));
}

async function applyItem(container: Container, userId: string, item: string, slot: number, moveIndex?: number): Promise<Screen> {
  const party = await container.game.party(userId);
  const owned = party[slot];
  if (!owned) return card(["Esse Pokémon não está mais na equipe."], COLORS.error);
  const bag = await container.bag.get(userId);
  const itemData = container.gameData.item(item);
  if (!itemData || !bag[itemData.name]) return card([`Você não tem **${itemData?.displayName ?? item}**.`], COLORS.error);
  const move = machineMove(container, itemData.name);
  if (move) return teachMachine(container, userId, itemData.name, move, owned);
  if (itemData.name === SACRED_ASH) return useSacredAsh(container, userId, party);

  const currentLocation = await locationOf(container, userId);
  const result = useItem(container.gameData, owned.data, itemData.name, { moveIndex, ...(currentLocation ? { currentLocation } : {}), evolution: { hour: currentHour(), nationalDex: await evolvesFreely(container, userId) } });
  if (result.reason === "needs-move") return movePicker(container, userId, itemData.name, slot, owned);
  if (!result.ok) return card([result.reason === "cannot-use" ? notTheTimeText(userId) : FAILURES[result.reason ?? "no-effect"]], COLORS.error);
  if (result.consumed && !(await container.bag.take(userId, itemData.name, 1))) return card([`Você não tem **${itemData.displayName}**.`], COLORS.error);
  if (result.consumed) await noteSecretBaseItem(container, userId, itemData.name);
  await container.pokemon.update(owned.id, result.pokemon);

  const name = pokemonName(container, owned.data);
  const lines = [`Você usou ${container.emojis.item(itemData.name, "")} **${itemData.displayName}** em ${monMention(container, owned.data.species, name)}.`, ...result.messages.map((message) => itemMessage(container, name, message))];
  const flow: PendingFlow = { userId, moves: result.pendingMoves, evolution: result.evolution, shedinjaFrom: null, expiresAt: Date.now() + FLOW_TTL_MS };
  return continueFlow(container, owned.id, lines, flow);
}

/** Um item usado dentro de uma Secret Base de Hoenn (VAR_SECRET_BASE_LAST_ITEM_USED). */
async function noteSecretBaseItem(container: Container, userId: string, item: string): Promise<void> {
  const map = (await container.campaigns?.get(userId))?.state.map;
  if (!map?.startsWith("MAP_SECRET_BASE_")) return;
  const row = await lockedCampaign(container, userId);
  if (!row) return;
  noteBagItem(row.state, item);
  await container.campaigns.save(userId, row.state);
}

/** GetCurrentRegionMapSectionId: o mapa onde o jogador está na campanha (o metLocation igual soma +1 de amizade). */
async function locationOf(container: Container, userId: string): Promise<string | undefined> {
  const state = (await container.campaigns?.get(userId))?.state;
  return state ? currentMapsec(withEdition(loadWorld(state.region), editionOf(state)), state.map) : undefined;
}

/** O golpe da TM ou HM entrou: FRIENDSHIP_EVENT_LEARN_TMHM (party_menu.c:4287, 4306 e 4811). */
async function learnedFromMachine(container: Container, userId: string, pokemon: PokemonInstance): Promise<PokemonInstance> {
  const instance = { ...pokemon };
  adjustFriendship(container.gameData, instance, "learn-tmhm", await locationOf(container, userId));
  return instance;
}

export const SACRED_ASH = "sacred-ash";

/**
 * ItemUseCB_SacredAsh / Task_SacredAshLoop (party_menu.c): passa pelos seis lugares da equipe aplicando o efeito
 * (reviver com o HP cheio) em cada desmaiado; o item só sai da mochila se alguém voltou, senão "não terá efeito".
 */
async function useSacredAsh(container: Container, userId: string, party: OwnedPokemon[]): Promise<V2Payload> {
  const label = `${container.emojis.item(SACRED_ASH, "")} **${container.gameData.item(SACRED_ASH)?.displayName ?? "Sacred Ash"}**`;
  const revived: Array<{ owned: OwnedPokemon; result: ReturnType<typeof useItem> }> = [];
  for (const owned of party) {
    const result = useItem(container.gameData, owned.data, SACRED_ASH);
    if (result.ok) revived.push({ owned, result });
  }
  if (revived.length === 0) return card([FAILURES["no-effect"]], COLORS.error);
  if (!(await container.bag.take(userId, SACRED_ASH, 1))) return card([`Você não tem ${label}.`], COLORS.error);
  const lines = [`Você usou ${label}.`];
  for (const { owned, result } of revived) {
    await container.pokemon.update(owned.id, result.pokemon);
    const name = pokemonName(container, owned.data);
    lines.push(...result.messages.map((message) => itemMessage(container, name, message)));
  }
  return card(lines);
}

/** A TM ou HM no Pokémon: "Ligou a TM. Ela contém CUT." e o golpe numa vaga livre ou no lugar de um esquecido. */
async function teachMachine(container: Container, userId: string, item: string, move: string, owned: OwnedPokemon): Promise<Screen> {
  const name = pokemonName(container, owned.data);
  const label = moveName(container, move);
  const check = machineCheck(container, owned.data, move);
  if (check === "knows") return card([`${monMention(container, owned.data.species, name)} já conhece **${label}**.`], COLORS.error);
  if (check === "cannot") return card([`${monMention(container, owned.data.species, name)} não é compatível com **${label}**. Não pode aprender esse golpe.`], COLORS.error);
  const lines = [`Você ligou a ${container.emojis.item(item, "💿")} **${container.gameData.item(item)?.displayName ?? item}**. Ela contém **${label}**.`];
  if (owned.data.moves.length < MAX_MON_MOVES) {
    if (!isHm(item) && !(await container.bag.take(userId, item, 1))) return card([`Você não tem **${container.gameData.item(item)?.displayName ?? item}**.`], COLORS.error);
    await container.pokemon.update(owned.id, await learnedFromMachine(container, userId, learnMoves(container.gameData, owned.data, [move]).pokemon));
    return card([...lines, `${monMention(container, owned.data.species, name)} aprendeu **${label}**!`]);
  }
  const flow: PendingFlow = { userId, moves: [move], evolution: null, shedinjaFrom: null, expiresAt: Date.now() + FLOW_TTL_MS, machine: item };
  return continueFlow(container, owned.id, lines, flow);
}

async function applyEvolution(container: Container, owned: OwnedPokemon, evolution: PendingEvolution, flow: PendingFlow, lines: string[]): Promise<void> {
  const before = pokemonName(container, owned.data);
  const result = evolvePokemon(container.gameData, owned.data, { species: evolution.species });
  await container.pokemon.update(owned.id, result.pokemon);
  // EVOSTATE_SET_MON_EVOLVED: GetSetPokedexFlag(FLAG_SET_SEEN) e (FLAG_SET_CAUGHT) da espécie nova
  await container.pokedex?.markCaught(owned.ownerId, [result.to]);
  // só o Storyteller de Mauville conta as evoluções
  if (gameOf(owned.ownerId) === "emerald") await countInTurn(container, owned.ownerId, "SLIDEDEX_STAT_EVOLVED_POKEMON");
  flow.evolved = { before: owned.data, after: result.pokemon };
  afterCommit(() => container.activity?.({ kind: "evolved", userId: owned.ownerId, from: owned.data, to: result.pokemon }));
  const target = container.gameData.species(result.to)!;
  lines.push(`🎉 Parabéns! Seu ${monMention(container, owned.data.species, before)} evoluiu para ${monMention(container, result.to, target.displayName)}!`);
  const after = pokemonName(container, result.pokemon);
  for (const move of result.learnedMoves) lines.push(`${after} aprendeu ${moveName(container, move)}!`);
  flow.moves = result.pendingMoves;
  flow.scene = true;
  flow.evolution = null;
  if (result.spawnsShedinja) flow.shedinjaFrom = result.from;
}

async function continueFlow(container: Container, pokemonId: number, lines: string[], flow: PendingFlow): Promise<() => Promise<V2Payload>> {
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
        new ButtonBuilder().setCustomId(customId("learn", flow.userId, pokemonId, "stop")).setLabel(`Não aprender ${moveName(container, move)}`.slice(0, 80)).setStyle(ButtonStyle.Danger).setEmoji(componentEmoji(moveTypeEmoji(container, move))!),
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
      // Task_EvolutionScene (evolution_scene.c:641): sem a National Dex a cena para sozinha (tEvoWasStopped, sem golpe nem Shedinja)
      if (flow.evolution.nationalDexStop) {
        lines.push(...(lines.length ? [""] : []), `O quê? ${monMention(container, owned.data.species, name)} está evoluindo!`, "……?");
        flow.evolution = null;
        continue;
      }
      if (!flow.evolution.cancelable) {
        await applyEvolution(container, owned, flow.evolution, flow, lines);
        continue;
      }
      flows.set(pokemonId, flow);
      const row = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
        new ButtonBuilder().setCustomId(customId("evo", flow.userId, pokemonId, "yes")).setLabel("Evoluir").setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(customId("evo", flow.userId, pokemonId, "no")).setLabel("Parar a evolução").setStyle(ButtonStyle.Secondary),
      );
      return present(container, flow, [...lines, ...(lines.length ? [""] : []), `O quê? ${monMention(container, owned.data.species, name)} está evoluindo!`], COLORS.shiny, [row]);
    }

    if (flow.shedinjaFrom !== null) {
      const party = await container.game.party(flow.userId);
      const shedinja = createShedinja(container.gameData, owned.data, { preEvolution: flow.shedinjaFrom, partySize: party.length });
      flow.shedinjaFrom = null;
      if (shedinja) {
        await container.game.addPokemon(flow.userId, shedinja, owned.guildId);
        // CreateShedinja: FLAG_SET_SEEN e FLAG_SET_CAUGHT do Shedinja
        await container.pokedex?.markCaught(flow.userId, [shedinja.species]);
        lines.push(`✨ Um ${container.emojis.pokemon(shedinja.species)} **Shedinja** apareceu na sua equipe!`);
      }
      continue;
    }

    flows.delete(pokemonId);
    return present(container, flow, lines);
  }
}

/** Evolução por nível depois de uma batalha vencida (TryEvolvePokemon): pergunta como no Rare Candy, dá para parar. */
export async function startBattleEvolution(container: Container, userId: string, owned: OwnedPokemon, evolution: PendingEvolution): Promise<V2Payload> {
  const flow: PendingFlow = { userId, moves: [], evolution, shedinjaFrom: null, expiresAt: Date.now() + FLOW_TTL_MS, afterBattle: true };
  return (await continueFlow(container, owned.id, [], flow))();
}

/**
 * T_EVOSTATE_REPLACE_MOVE (Task_TradeEvolutionScene): o golpe da evolução por troca que não coube espera a escolha de quem
 * recebeu. A mensagem da troca é das duas pessoas, então a escolha abre numa mensagem só de quem recebeu (`resumeMoveFlow`).
 */
export function rememberMoveFlow(userId: string, pokemonId: number, moves: string[]): void {
  if (moves.length) flows.set(pokemonId, { userId, moves: [...moves], evolution: null, shedinjaFrom: null, expiresAt: Date.now() + FLOW_TTL_MS, scene: true });
}

export async function resumeMoveFlow(container: Container, userId: string, pokemonId: number): Promise<V2Payload> {
  const flow = takeFlow(userId, pokemonId);
  const owned = await container.pokemon.findById(pokemonId);
  if (!flow?.moves.length || !owned || owned.ownerId !== userId) return card(["Essa escolha expirou."], COLORS.error);
  return (await continueFlow(container, pokemonId, [], flow))();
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

/**
 * Desistir do golpe pergunta antes: na cena de evolução é o STRINGID_STOPLEARNINGMOVE (MVSTATE_ASK_CANCEL,
 * evolution_scene.c:1030) e no menu de equipe (Rare Candy, TM) o gText_StopLearningMove2 (StopLearningMovePrompt,
 * party_menu.c:4960). "Sim" não aprende; "Não" volta para a escolha do golpe a esquecer.
 */
export async function askStopLearning(container: Container, userId: string, pokemonId: number): Promise<V2Payload> {
  const flow = takeFlow(userId, pokemonId);
  const owned = await container.pokemon.findById(pokemonId);
  const move = flow?.moves[0];
  if (!flow || !move || !owned || owned.ownerId !== userId) return card(["Essa escolha expirou."], COLORS.error);
  const label = moveName(container, move);
  const row = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
    new ButtonBuilder().setCustomId(customId("learn", userId, pokemonId, -1)).setLabel("Sim").setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId(customId("learn", userId, pokemonId, "back")).setLabel("Não").setStyle(ButtonStyle.Secondary),
  );
  return card([flow.scene ? `Parar de aprender **${label}**?` : `Parar de tentar ensinar **${label}**?`], COLORS.warning, [row]);
}

export function decideMove(container: Container, userId: string, pokemonId: number, slot: number): Promise<V2Payload> {
  return inTurn(container, userId, () => applyMoveChoice(container, userId, pokemonId, slot));
}

async function applyMoveChoice(container: Container, userId: string, pokemonId: number, slot: number): Promise<Screen> {
  const flow = takeFlow(userId, pokemonId);
  const owned = await container.pokemon.findById(pokemonId);
  const move = flow?.moves[0];
  if (!flow || !move || !owned || owned.ownerId !== userId) return card(["Essa escolha expirou."], COLORS.error);
  const name = pokemonName(container, owned.data);
  const decision = decidePendingMove(container.gameData, owned.data, flow.moves, slot < 0 ? null : slot);
  if (!decision.ok) return card([decision.reason === "hm-move" ? "Golpes de HM não podem ser esquecidos agora." : "Escolha inválida."], COLORS.error);
  // a TM só sai da mochila se o golpe foi aprendido
  const machine = flow.machine;
  if (machine && decision.forgotten && !isHm(machine) && !(await container.bag.take(userId, machine, 1))) {
    flows.delete(pokemonId);
    return card([`Você não tem **${container.gameData.item(machine)?.displayName ?? machine}**.`], COLORS.error);
  }
  flow.machine = undefined;
  await container.pokemon.update(pokemonId, machine && decision.forgotten ? await learnedFromMachine(container, userId, decision.pokemon) : decision.pokemon);
  const lines = decision.forgotten
    ? [`1, 2 e… Pronto! ${monMention(container, owned.data.species, name)} esqueceu **${moveName(container, decision.forgotten)}** e aprendeu **${moveName(container, move)}**!`]
    : flow.scene
      ? [`${monMention(container, owned.data.species, name)} não aprendeu **${moveName(container, move)}**.`]
      : [`${monMention(container, owned.data.species, name)} não aprendeu o golpe **${moveName(container, move)}**.`];
  for (const learned of decision.learned.filter((learned) => learned !== move)) lines.push(`${name} aprendeu ${moveName(container, learned)}!`);
  flow.moves = decision.pending;
  return continueFlow(container, pokemonId, lines, flow);
}

export function decideEvolution(container: Container, userId: string, pokemonId: number, evolve: boolean): Promise<V2Payload> {
  return inTurn(container, userId, () => applyEvolutionChoice(container, userId, pokemonId, evolve));
}

async function applyEvolutionChoice(container: Container, userId: string, pokemonId: number, evolve: boolean): Promise<Screen> {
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


export const POKE_FLUTE = "poke-flute";

/**
 * FieldUseFunc_PokeFlute (item_use.c): fora da batalha a flauta passa o efeito da Awakening em cada Pokémon da equipe
 * e não sai da mochila; sem ninguém dormindo é só "que música animada!".
 */
export function usePokeFluteOnField(container: Container, userId: string): Promise<string> {
  return withCampaignLock(userId, async () => ((await inBattle(container, userId)) ? IN_BATTLE_MESSAGE : atomic(container, () => playPokeFlute(container, userId))));
}

async function playPokeFlute(container: Container, userId: string): Promise<string> {
  const label = container.emojis.item(POKE_FLUTE, "") + " **" + (container.gameData.item(POKE_FLUTE)?.displayName ?? "Poké Flute") + "**";
  let woke = false;
  for (const owned of await container.game.party(userId)) {
    const result = useItem(container.gameData, owned.data, "awakening");
    if (!result.ok) continue;
    await container.pokemon.update(owned.id, result.pokemon);
    woke = true;
  }
  return woke ? `Você tocou a ${label.trim()}. A Poké Flute acordou os Pokémon que estavam dormindo.` : `Você tocou a ${label.trim()}. Que música animada!`;
}
