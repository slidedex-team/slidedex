import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, StringSelectMenuBuilder, type MessageActionRowComponentBuilder } from "discord.js";
import type { Container } from "../../core/container.js";
import { customId } from "../../core/interactions/types.js";
import type { OwnedPokemon } from "../../db/repositories/PokemonRepository.js";
import type { BattleRow } from "../../db/schema.js";
import { itemKind, WildBattle, BattleError, type BattleState } from "../../domain/battle/index.js";
import { lockedMoveOf } from "../../domain/battle/effects/multiturn-state.js";
import { itemNeedsMove } from "../../domain/battle/items.js";
import type { BattleOutcome, BattleView, BattlerView, TurnResult } from "../../domain/battle/types.js";
import type { PokemonInstance } from "../../domain/pokemon/types.js";
import { applyLeadEncounterAbility } from "../../domain/pokemon/encounter.js";
import { cryptoRng } from "../../domain/pokemon/rng.js";
import type { ActiveSpawn } from "../spawns/SpawnService.js";
import { hpBar, partyScreenMon, STATUS_LABELS } from "../trainers/presentParty.js";
import type { SpriteVersionGroup } from "../../domain/games.js";
import { battleRenderVersionGroup, renderBattleView, type SceneTextbox } from "../battle-render/index.js";
import { bagNavRows, bagTextFallback, bagView, type Pocket } from "../trainers/presentBag.js";
import { renderPartyScreen } from "../party-render/index.js";
import { attachment, COLORS, componentEmoji, gallery, separator, text, v2, type V2Payload } from "../ui/v2.js";
import { battleLines, type TextContext } from "./battleText.js";

export const BATTLE_IDLE_MS = 30 * 60_000;
const LOG_LIMIT = 14;
const WHITE_OUT_MULTIPLIERS = [2, 4, 6, 9, 12, 16, 20, 25, 30];
const GENDER = { male: " ♂", female: " ♀", genderless: "" } as const;

export type BattleMenu =
  | { kind: "main" }
  | { kind: "fight" }
  | { kind: "bag"; pocket?: Pocket; cursor?: number }
  | { kind: "party"; cursor?: number }
  | { kind: "item-target"; item: string; cursor?: number }
  | { kind: "item-move"; item: string; partyIndex: number };

const locks = new Map<string, Promise<unknown>>();

export function withBattleLock<T>(userId: string, task: () => Promise<T>): Promise<T> {
  const previous = locks.get(userId) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(task);
  locks.set(userId, next);
  void next.finally(() => {
    if (locks.get(userId) === next) locks.delete(userId);
  });
  return next;
}

function context(view: BattleView): TextContext {
  return { playerName: view.player.name, foeName: `${view.foe.name} selvagem`, partyNames: view.party.map((member) => member.name) };
}

function battlerBlock(container: Container, battler: BattlerView, showNumbers: boolean): string {
  const status = battler.hp <= 0 ? " `FNT`" : battler.status ? ` \`${STATUS_LABELS[battler.status]}\`` : "";
  return [
    `${container.emojis.pokemon(battler.species)} **${battler.name}**${battler.shiny ? " ✨" : ""}${GENDER[battler.gender]} · Nv. ${battler.level}${status}`,
    `${hpBar(container.emojis, battler.hp, battler.maxHp)}${showNumbers ? ` \`${battler.hp}/${battler.maxHp}\`` : ""}`,
  ].join("\n");
}

function row(...buttons: ButtonBuilder[]) {
  return new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(buttons);
}

function button(userId: string, label: string, args: (string | number)[], style = ButtonStyle.Secondary, disabled = false) {
  return new ButtonBuilder().setCustomId(customId("bt", userId, ...args)).setLabel(label.slice(0, 80)).setStyle(style).setDisabled(disabled);
}

function withEmoji(builder: ButtonBuilder, emoji: string): ButtonBuilder {
  const parsed = componentEmoji(emoji);
  return parsed ? builder.setEmoji(parsed) : builder;
}

function menuRows(container: Container, userId: string, view: BattleView, menu: BattleMenu): ActionRowBuilder<MessageActionRowComponentBuilder>[] {
  if (view.awaiting === "finished") return [];
  const moveName = (name: string) => container.gameData.move(name)?.displayName ?? name;
  const moveEmoji = (name: string) => {
    const type = container.gameData.move(name)?.type;
    return (type && container.emojis.type(type, "")) || "⚔️";
  };
  if (view.awaiting === "move-learn" && view.pendingMoveLearn) {
    const member = view.party[view.pendingMoveLearn.partyIndex];
    const instanceMoves = view.pendingMoveLearn.partyIndex === view.player.partyIndex ? view.player.moves.map((slot) => slot.move) : [];
    const buttons = (instanceMoves.length ? instanceMoves : ["0", "1", "2", "3"]).map((move, index) =>
      instanceMoves.length ? withEmoji(button(userId, `Esquecer ${moveName(move)}`, ["learn", index]), moveEmoji(move)) : button(userId, `Esquecer golpe ${index + 1}`, ["learn", index]),
    );
    return [row(...buttons), row(button(userId, `${member?.name ?? ""} não aprende ${moveName(view.pendingMoveLearn.move)}`, ["learn", -1], ButtonStyle.Danger))];
  }
  const back = button(userId, "Voltar", ["menu", "main"]);
  switch (menu.kind) {
    case "fight":
      return [
        row(
          ...view.player.moves.map((slot, index) => withEmoji(button(userId, `${moveName(slot.move)} ${slot.pp}/${slot.maxPp}`, ["move", index], ButtonStyle.Primary, slot.disabled), moveEmoji(slot.move))),
        ),
        row(back),
      ];
    case "bag":
    case "party":
    case "item-target":
      return [row(back)];
    case "item-move":
      return [row(...view.player.moves.map((slot, index) => withEmoji(button(userId, `${moveName(slot.move)} ${slot.pp}/${slot.maxPp}`, ["use", menu.item, menu.partyIndex, index]), moveEmoji(slot.move)))), row(back)];
    case "main":
      return [
        row(
          button(userId, "Lutar", ["menu", "fight"], ButtonStyle.Danger).setEmoji("⚔️"),
          button(userId, "Mochila", ["menu", "bag"], ButtonStyle.Primary).setEmoji("🎒"),
          button(userId, "Pokémon", ["menu", "party"], ButtonStyle.Success).setEmoji("🔄"),
          button(userId, "Fugir", ["run"], ButtonStyle.Secondary).setEmoji("🏃"),
        ),
      ];
  }
}

function plain(line: string): string {
  return line.replace(/^-# /, "").replace(/\*\*/g, "").replace(/<@!?\d+>/g, "").trim();
}

function sceneTextbox(view: BattleView, log: string[], menu: BattleMenu): SceneTextbox | { mode: "moves"; cursor?: number } {
  if (view.awaiting === "action" && menu.kind === "fight") return { mode: "moves", cursor: 0 };
  if (view.awaiting === "action" && menu.kind === "main") return { mode: "action", cursor: 0, name: view.player.name };
  const last = [...log].reverse().filter((line) => !line.startsWith("-# ")).map(plain).find((line) => line && !/^\.+$/.test(line));
  return last ? { mode: "message", text: last } : { mode: "empty" };
}

export interface BattleCardOptions {
  menu?: BattleMenu;
  /** Instâncias da equipe no estado salvo (gênero, item, forma para a tela de Pokémon). */
  party?: PokemonInstance[];
  footer?: string;
  versionGroup: SpriteVersionGroup;
  foeCaught: boolean;
}

/** Mochila aberta na batalha: a mesma tela do `.mochila`, com Usar/Voltar (FRLG: Berry Pouch sim, TM Case não). */
async function battleBagCard(container: Container, userId: string, view: BattleView, log: string[], options: BattleCardOptions, menu: Extract<BattleMenu, { kind: "bag" }>): Promise<V2Payload> {
  const trainer = await container.trainers.find(userId);
  const bag = await bagView(container, {
    bag: view.bag,
    versionGroup: battleRenderVersionGroup(options.versionGroup),
    gender: trainer?.gender === "female" ? "female" : "male",
    pocket: menu.pocket ?? "items",
    cursor: menu.cursor ?? 0,
  });
  const card = new ContainerBuilder().setAccentColor(COLORS.brand).addTextDisplayComponents(text(`### 🎒 Mochila · batalha de <@${userId}>`));
  if (bag.image) card.addMediaGalleryComponents(gallery({ url: bag.image.url, description: bag.caption }));
  else card.addTextDisplayComponents(text(...bagTextFallback(container, bag)));
  card.addSeparatorComponents(separator()).addTextDisplayComponents(text(log.slice(-1).join(""), `\nQual item **${view.player.name}** vai usar?`));
  for (const navRow of bagNavRows(bag, (pocket, cursor, label) => customId("bt", userId, "bag", pocket, cursor, label), ["berries"])) card.addActionRowComponents(navRow);
  const usable = bag.entries.filter(({ name }) => itemKind(name) !== "unusable");
  const selected = bag.entries[bag.row];
  const canUse = Boolean(selected && itemKind(selected.name) !== "unusable");
  if (usable.length) {
    card.addActionRowComponents(
      new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(customId("btitem", userId))
          .setPlaceholder("Escolha um item")
          .addOptions(
            usable.slice(0, 25).map(({ item, name, quantity }) => ({
              label: `${item?.displayName ?? name} ×${quantity}`.slice(0, 100),
              value: name,
              description: item?.shortEffect?.slice(0, 100) || undefined,
              emoji: componentEmoji(container.emojis.item(name)),
            })),
          ),
      ),
    );
  }
  const use = withEmoji(button(userId, selected ? `Usar ${selected.item?.displayName ?? selected.name}` : "Usar", ["pick", selected?.name ?? "-"], ButtonStyle.Primary, !canUse), selected ? container.emojis.item(selected.name) : "");
  card.addActionRowComponents(row(use, button(userId, "Voltar", ["menu", "main"])));
  return v2(card, bag.image ? [bag.image.file] : []);
}

export type PartyMenuMode = "switch" | "send" | "use";

/** Tela de Pokémon na batalha (troca, troca obrigatória depois de desmaiar, alvo de item), a mesma do `.equipe`. */
async function battlePartyCard(container: Container, userId: string, view: BattleView, log: string[], options: BattleCardOptions, menu: BattleMenu): Promise<V2Payload> {
  const mode: PartyMenuMode = view.awaiting === "switch" ? "send" : menu.kind === "item-target" ? "use" : "switch";
  const item = menu.kind === "item-target" ? menu.item : "";
  const members = view.party;
  const blocked = (member: BattleView["party"][number]) => mode !== "use" && (member.fainted || member.active);
  const firstValid = members.find((member) => !blocked(member))?.partyIndex ?? 0;
  const requested = "cursor" in menu && menu.cursor !== undefined ? menu.cursor : mode === "send" ? firstValid : view.player.partyIndex;
  const cursor = Math.min(Math.max(0, requested), members.length - 1);
  const mons = members.map((member) => {
    const instance = options.party?.[member.partyIndex];
    const base = instance ? partyScreenMon(container, instance) : { species: member.species, name: member.name, level: member.level, gender: "genderless" as const, hp: member.hp, maxHp: member.maxHp, status: member.status };
    return { ...base, name: member.name, level: member.level, hp: member.hp, maxHp: member.maxHp, status: member.status };
  });
  const message = mode === "use" ? "Usar em qual POKéMON?" : undefined;
  const png = await renderPartyScreen({ versionGroup: battleRenderVersionGroup(options.versionGroup), party: mons, cursor, ...(message ? { message } : {}) }, { scale: 3 }).catch((error: unknown) => {
    container.logger?.warn("Falha ao desenhar a tela de Pokémon", error);
    return undefined;
  });
  const image = png ? attachment(png, "equipe.png") : undefined;
  const title = mode === "send" ? "Escolha o próximo Pokémon." : mode === "use" ? `Usar **${container.gameData.item(item)?.displayName ?? item}** em qual Pokémon?` : `Trocar **${view.player.name}** por qual Pokémon?`;
  const card = new ContainerBuilder().setAccentColor(COLORS.brand).addTextDisplayComponents(text(`### 🔄 Pokémon · batalha de <@${userId}>`));
  if (image) card.addMediaGalleryComponents(gallery({ url: image.url, description: "Equipe" }));
  else card.addTextDisplayComponents(text(...members.map((member) => `${member.partyIndex === cursor ? "▶ " : ""}${battlerBlock(container, { ...view.player, ...member, shiny: false, gender: "genderless" } as BattlerView, true)}`)));
  card.addSeparatorComponents(separator()).addTextDisplayComponents(text(...log.slice(-2), `\n${title}`));

  const selected = members[cursor];
  const last = members.length - 1;
  const nav = (label: string, next: number) => button(userId, label, ["pmenu", mode, next, item || "-", label]);
  const actionArgs = mode === "use" ? ["use", item, cursor] : [mode, cursor];
  const actionLabel = mode === "use" ? "Usar" : mode === "send" ? "Enviar" : "Trocar";
  const action = withEmoji(button(userId, `${actionLabel} ${selected?.name ?? ""}`.trim(), actionArgs, ButtonStyle.Primary, !selected || blocked(selected)), selected ? container.emojis.pokemon(selected.species) : "");
  const controls = [nav("▲", cursor <= 0 ? last : cursor - 1), nav("▼", cursor >= last ? 0 : cursor + 1), action];
  if (mode === "switch") controls.push(button(userId, "Voltar", ["menu", "main"]));
  if (mode === "use") controls.push(button(userId, "Voltar", ["bag", "items", 0, "voltar"]));
  card.addActionRowComponents(row(...controls));
  const choices = members.filter((member) => !blocked(member));
  if (choices.length) {
    card.addActionRowComponents(
      new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(customId("bt", userId, "choose", mode, item || "-"))
          .setPlaceholder("Escolha um Pokémon")
          .addOptions(
            choices.map((member) => ({
              label: `${member.name} · Nv. ${member.level} · ${member.hp}/${member.maxHp} HP`.slice(0, 100),
              value: String(member.partyIndex),
              description: member.status ? STATUS_LABELS[member.status] : undefined,
              emoji: componentEmoji(container.emojis.pokemon(member.species)),
            })),
          ),
      ),
    );
  }
  return v2(card, image ? [image.file] : []);
}

export async function battleCard(container: Container, userId: string, view: BattleView, log: string[], options: BattleCardOptions): Promise<V2Payload> {
  const menu = options.menu ?? { kind: "main" };
  if (menu.kind === "bag" && view.awaiting === "action") return battleBagCard(container, userId, view, log, options, menu);
  if (view.awaiting === "switch" || (view.awaiting === "action" && (menu.kind === "party" || menu.kind === "item-target"))) {
    return battlePartyCard(container, userId, view, log, options, menu);
  }
  const footer = options.footer;
  const png = await renderBattleView(view, {
    versionGroup: options.versionGroup,
    environment: "grass",
    data: container.gameData,
    textbox: sceneTextbox(view, log, menu),
    foeCaught: options.foeCaught,
    scale: 3,
  }).catch((error: unknown) => {
    container.logger?.warn("Falha ao desenhar a cena de batalha", error);
    return undefined;
  });
  const image = png ? attachment(png, "batalha.png") : undefined;
  const card = new ContainerBuilder()
    .setAccentColor(view.foe.shiny ? COLORS.shiny : view.awaiting === "finished" ? COLORS.neutral : COLORS.brand)
    .addTextDisplayComponents(text(`### ⚔️ Batalha de <@${userId}>`));
  if (image) card.addMediaGalleryComponents(gallery({ url: image.url, description: `${view.player.name} contra ${view.foe.name} selvagem` }));
  else {
    card
      .addTextDisplayComponents(text(battlerBlock(container, { ...view.foe, name: `${view.foe.name} selvagem` }, false)))
      .addSeparatorComponents(separator({ divider: false }))
      .addTextDisplayComponents(text(battlerBlock(container, view.player, true)));
  }
  card.addSeparatorComponents(separator());
  const prompt = view.awaiting === "action" && menu.kind === "main" ? `O que **${view.player.name}** vai fazer?` : null;
  card.addTextDisplayComponents(text(...log.slice(-LOG_LIMIT), prompt ? `\n${prompt}` : null, footer ? `-# ${footer}` : null));
  for (const actionRow of menuRows(container, userId, view, menu)) card.addActionRowComponents(actionRow);
  return v2(card, image ? [image.file] : []);
}

export async function cardOptions(container: Container, userId: string, state: string, view: BattleView): Promise<BattleCardOptions> {
  const party = (JSON.parse(state) as { party?: PokemonInstance[] }).party;
  return { versionGroup: versionGroupOf(state), foeCaught: (await container.pokemon.ownedSpecies(userId)).has(view.foe.species), ...(party ? { party } : {}) };
}

function versionGroupOf(state: string): PokemonInstance["versionGroup"] {
  return (JSON.parse(state) as { versionGroup?: PokemonInstance["versionGroup"] }).versionGroup ?? "firered-leafgreen";
}

async function finalize(container: Container, row: BattleRow, outcome: BattleOutcome, party: PokemonInstance[], consumed: Record<string, number>, log: string[]): Promise<string[]> {
  const extra: string[] = [];
  for (const [index, id] of row.partyIds.entries()) {
    const data = party[index];
    if (data) await container.pokemon.update(id, data);
  }
  await container.bag.consume(row.userId, consumed);
  if (outcome.type === "caught") {
    const { owned, location } = await container.game.addPokemon(row.userId, outcome.pokemon, row.guildId);
    const name = container.gameData.species(outcome.pokemon.species)?.displayName ?? "";
    if (location === "party") extra.push(`-# 📥 **${name}** entrou na sua equipe (#${owned.index}).`);
    else extra.push(`**${name}** foi transferido para o PC de alguém.`, `-# 📥 #${owned.index} no PC.`);
  }
  if (outcome.type === "foe-fainted" && outcome.money) await container.trainers.earn(row.userId, outcome.money);
  if (outcome.type === "blackout") {
    const trainer = await container.trainers.find(row.userId);
    const money = trainer?.money ?? 0;
    const topLevel = Math.max(...party.map((member) => member.level));
    const loss = versionGroupOf(row.state) === "firered-leafgreen" ? Math.min(money, topLevel * 4 * WHITE_OUT_MULTIPLIERS[0]!) : Math.floor(money / 2);
    if (loss > 0) await container.trainers.spend(row.userId, loss);
    await container.game.healParty(row.userId);
    extra.push(`Você não tem mais Pokémon em condição de lutar! Você perdeu ₽${loss.toLocaleString("pt-BR")} e correu para o Centro Pokémon.`);
  }
  await container.battles.delete(row.userId);
  return [...log, ...extra];
}

export async function expireIfIdle(container: Container, userId: string, now = Date.now()): Promise<boolean> {
  const row = await container.battles.get(userId);
  if (!row || now - row.updatedAt.getTime() < BATTLE_IDLE_MS) return false;
  const state = JSON.parse(row.state) as { party: PokemonInstance[]; consumed: Record<string, number> };
  await finalize(container, row, { type: "fled" }, state.party, state.consumed ?? {}, []);
  return true;
}

export async function inBattle(container: Container, userId: string): Promise<boolean> {
  await expireIfIdle(container, userId);
  return Boolean(await container.battles.get(userId));
}

export const IN_BATTLE_MESSAGE = "Você está numa batalha agora. Termine ela primeiro (`batalha` mostra de novo).";

export async function startBattle(container: Container, userId: string, spawn: ActiveSpawn, messageChannelId: string): Promise<{ error: string } | { payload: V2Payload; row: BattleRow }> {
  const party = await container.game.party(userId);
  if (!party.length) return { error: "Você não tem Pokémon na equipe." };
  const bag = await container.bag.get(userId);
  const owned = await container.pokemon.ownedSpecies(userId);
  const trainer = (await container.trainers.find(userId))!;
  const { battle, result } = WildBattle.start(container.gameData, {
    party: party.map((member: OwnedPokemon) => member.data),
    wild: applyLeadEncounterAbility(container.gameData, spawn.pokemon, party[0]?.data, spawn.versionGroup, cryptoRng),
    bag,
    versionGroup: spawn.versionGroup,
    environment: "grass",
    alreadyCaught: (species) => owned.has(species),
    playerOtId: container.game.otId(trainer),
  });
  const log = battleLines(container, result.events, context(result.view));
  const row: BattleRow = {
    userId,
    guildId: spawn.guildId,
    channelId: messageChannelId,
    messageId: null,
    partyIds: party.map((member) => member.id),
    state: battle.serialize(),
    log,
    updatedAt: new Date(),
  };
  await container.battles.save(row);
  return { payload: await battleCard(container, userId, result.view, log, { versionGroup: spawn.versionGroup, foeCaught: owned.has(spawn.pokemon.species) }), row };
}

export type BattleCommand =
  | { kind: "move"; index: number }
  | { kind: "switch"; partyIndex: number }
  | { kind: "send"; partyIndex: number }
  | { kind: "item"; item: string; partyIndex?: number; moveIndex?: number }
  | { kind: "run" }
  | { kind: "learn"; slot: number | null };

export async function battleMenu(container: Container, userId: string, menu: BattleMenu): Promise<V2Payload | undefined> {
  const row = await container.battles.get(userId);
  if (!row) return undefined;
  const view = WildBattle.restore(container.gameData, row.state).view();
  return battleCard(container, userId, view, row.log, { ...(await cardOptions(container, userId, row.state, view)), menu });
}

export function itemMenu(item: string, view: BattleView): BattleMenu | null {
  const kind = itemKind(item);
  if (kind === "party") return itemNeedsMove(item) ? { kind: "item-move", item, partyIndex: view.player.partyIndex } : { kind: "item-target", item };
  return null;
}

export async function battleAction(container: Container, userId: string, command: BattleCommand): Promise<V2Payload | undefined> {
  const row = await container.battles.get(userId);
  if (!row) return undefined;
  const battle = WildBattle.restore(container.gameData, row.state);
  const before = battle.view();
  let result: TurnResult;
  try {
    switch (command.kind) {
      case "move":
        result = battle.submit({ type: "move", moveIndex: command.index });
        break;
      case "switch":
        result = battle.submit({ type: "switch", partyIndex: command.partyIndex });
        break;
      case "send":
        result = battle.chooseSwitch(command.partyIndex);
        break;
      case "item":
        result = battle.submit({ type: "item", item: command.item, partyIndex: command.partyIndex, moveIndex: command.moveIndex });
        break;
      case "run":
        result = battle.submit({ type: "run" });
        break;
      case "learn":
        result = battle.resolveMoveLearn(command.slot);
        break;
    }
  } catch (error) {
    if (error instanceof BattleError) {
      return battleCard(container, userId, before, row.log, { ...(await cardOptions(container, userId, row.state, before)), footer: "Essa ação não vale agora." });
    }
    throw error;
  }
  const turn = battleLines(container, result.events, context(before));
  for (let guard = 0; guard < 5 && !result.outcome && battle.awaiting === "action" && lockedMoveOf(JSON.parse(battle.serialize()) as BattleState, "player"); guard++) {
    const view = result.view;
    result = battle.submit({ type: "move", moveIndex: 0 });
    turn.push(...battleLines(container, result.events, context(view)));
  }
  const log = command.kind === "learn" || command.kind === "send" ? [...row.log, ...turn] : turn;
  if (result.outcome && result.view.awaiting === "finished") {
    const options = await cardOptions(container, userId, battle.serialize(), result.view);
    const final = await finalize(container, row, result.outcome, result.party, result.consumedItems, log);
    return battleCard(container, userId, result.view, final, options);
  }
  await container.battles.save({ ...row, state: battle.serialize(), log, updatedAt: new Date() });
  return battleCard(container, userId, result.view, log, await cardOptions(container, userId, battle.serialize(), result.view));
}
