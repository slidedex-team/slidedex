import { gameOf } from "../../db/saves.js";
import { isHmMove } from "../../domain/evolution/moves.js";
import { remember } from "../../core/boundedMap.js";
import { expMultiplier, isOutbreakSpecies } from "../events/service.js";
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, StringSelectMenuBuilder, type MessageActionRowComponentBuilder } from "discord.js";
import type { Container } from "../../core/container.js";
import { playerQueue } from "../../core/playerQueue.js";
import { atomic } from "../../db/atomic.js";
import { isRareWild } from "../activity/activity.js";
import { customId } from "../../core/interactions/types.js";
import type { OwnedPokemon } from "../../db/repositories/PokemonRepository.js";
import type { DexEntry } from "../../db/repositories/PokedexRepository.js";
import type { BattleRow } from "../../db/schema.js";
import { itemKind, WildBattle, BattleError, type BattleState } from "../../domain/battle/index.js";
import type { PyramidRules } from "../../domain/battle/state.js";
import { lockedMoveOf } from "../../domain/battle/effects/multiturn-state.js";
import { itemNeedsMove } from "../../domain/battle/items.js";
import type { BattleField, BattleOutcome, BattlerId, BattleView, BattlerView, FieldEvent, Ghost, Pokeblock, SafariAction, TurnResult } from "../../domain/battle/types.js";
import type { PokemonInstance } from "../../domain/pokemon/types.js";
import { applyLeadEncounterAbility } from "../../domain/pokemon/encounter.js";
import { cryptoRng } from "../../domain/pokemon/rng.js";
import type { ActiveSpawn } from "../spawns/SpawnService.js";
import { hpBar, partyScreenMon, STATUS_LABELS, statusBadge } from "../trainers/presentParty.js";
import { isRubySapphire, type EditionId, type SpriteVersionGroup } from "../../domain/games.js";
import {
  battleRenderVersionGroup,
  battleSceneFromView,
  doubleSceneFromTrainerView,
  partyBallStatus,
  renderBattleScene,
  renderDoubleBattleScene,
  type BattleScene,
  type DoubleBattleScene,
  type SceneTextbox,
} from "../battle-render/index.js";
import { battleRng, reportOf, challengeText, inFacility, dismissIntro, foeFronts, foeTitle, isNpcState, npcAction, npcMeta, npcBattleView, npcTextContext, npcTrainerEmojis, restoreNpc, WHITE_OUT_TEXT, whiteOutLoss, whiteOutMoneyLine, type NpcCardInfo, type NpcCommand, type NpcDoubleInfo } from "./npcBattle.js";
import type { PartnerTrainer } from "../battle-render/trainer.js";
import { leveledUp, rememberLevelUps } from "../evolution/afterBattle.js";
import { scheduleSwap } from "../ui/stillSwaps.js";
import { heroOf, lookSuffix } from "../look/catalog.js";
import { gifEnding, playbackStartDelay, renderTrainerIntroAnimation, renderTurnAnimation, type TurnAnimationInput } from "./turnAnimation.js";
import { bagPicker, bagTextFallback, bagView, type Pocket } from "../trainers/presentBag.js";
import { pyramidBagEntries, renderPyramidBag } from "../hoenn-render/pyramidBag.js";
import { row as pickRow, selectMenu } from "../ui/picker.js";
import { renderPartyScreen } from "../party-render/index.js";
import { attachment, COLORS, componentEmoji, gallery, separator, text, v2, type V2Payload } from "../ui/v2.js";
import { battleLines, formatBattleLog, pokeblockName, withTrainerEmojis, type TextContext } from "./battleText.js";
import { monMention, withMonEmojis } from "../pokemon/monEmoji.js";
import { helpOpenButton } from "../help/index.js";
import { settleSightingBattle } from "../sighting/service.js";
import { claimOf, dropClaim, leaveRaid, liveRaid, markRaidPaid, noteRaidTurn, persistRaid, raidBattleLine, raidById, raidChanged, raidNews, raidsReady, syncRaidBattle, writeRaid } from "../raid/service.js";
import type { Raid, RaidClaim } from "../raid/rules.js";

export const BATTLE_IDLE_MS = 30 * 60_000;
const LOG_LIMIT = 14;
const GENDER = { male: " ♂", female: " ♀", genderless: "" } as const;

export type BattleMenu =
  | { kind: "main" }
  | { kind: "fight" }
  | { kind: "target"; moveIndex: number }
  | { kind: "bag"; pocket?: Pocket; cursor?: number }
  | { kind: "party"; cursor?: number }
  | { kind: "item-target"; item: string; cursor?: number }
  | { kind: "item-move"; item: string; partyIndex: number }
  /** Cmd_yesnoboxstoplearningmove: "Parar de aprender X?" antes de desistir do golpe novo. */
  | { kind: "stop-learn" }
  /** BattleScript_AskIfWantsToForfeitMatch: "Quer desistir da partida?" (Battle Frontier). */
  | { kind: "forfeit" }
  /** O estojo de Pokéblocks aberto na Safari Zone de Hoenn. */
  | { kind: "pokeblock" };

const FLAVOR_LABELS = { spicy: "Ardido", dry: "Seco", sweet: "Doce", bitter: "Amargo", sour: "Azedo" } as const;
const FLAVORS = ["spicy", "dry", "sweet", "bitter", "sour"] as const;

export const withBattleLock = playerQueue();

function context(view: BattleView): TextContext {
  const species: Record<string, number> = Object.fromEntries(view.party.map((member) => [member.name, member.species]));
  if (!view.foe.ghost) species[view.foe.name] = view.foe.species;
  species[view.player.name] = view.player.species;
  return { playerName: view.player.name, foeName: wildLabel(view.foe), partyNames: view.party.map((member) => member.name), species };
}

/** "Pidgey selvagem"; o Fantasma da Pokémon Tower (e o Marowak revelado) não é um selvagem comum. */
function wildLabel(foe: BattlerView): string {
  // o Fantasma escondido não tem prefixo; revelado pela Silph Scope é "Wild MAROWAK" como qualquer selvagem
  return foe.ghost === "hidden" ? foe.name : `${foe.name} selvagem`;
}

function battlerBlock(container: Container, battler: BattlerView, showNumbers: boolean): string {
  const status = statusBadge(container.emojis, battler.hp, battler.status);
  return [
    `${battler.ghost === "hidden" ? "👻" : container.emojis.pokemon(battler.species)} **${battler.name}**${battler.shiny ? " ✨" : ""}${GENDER[battler.gender]} · Nv. ${battler.level}${status}`,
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

function menuRows(container: Container, userId: string, view: BattleView, menu: BattleMenu, npc?: NpcCardInfo): ActionRowBuilder<MessageActionRowComponentBuilder>[] {
  // fim da batalha: volta para a campanha (o script da cena continua de onde parou)
  if (view.awaiting === "finished") return [row(new ButtonBuilder().setCustomId(customId("jg", userId, "after")).setLabel("Continuar").setEmoji("▶️").setStyle(ButtonStyle.Primary))];
  const moveName = (name: string) => container.gameData.move(name)?.displayName ?? name;
  const moveEmoji = (name: string) => {
    const type = container.gameData.move(name)?.type;
    return (type && container.emojis.type(type, "")) || "⚔️";
  };
  if (view.awaiting === "move-learn" && view.pendingMoveLearn) {
    const member = view.party[view.pendingMoveLearn.partyIndex];
    // os golpes do Pokémon da equipe (a tela de resumo do jogo); HM não pode ser esquecido (IsHMMove2)
    const buttons = view.pendingMoveLearn.known.map((move, index) => withEmoji(button(userId, `Esquecer ${moveName(move)}`, ["learn", index], ButtonStyle.Secondary, isHmMove(move)), moveEmoji(move)));
    // STRINGID_STOPLEARNINGMOVE (BattleScript_AskToLearnMove): "Sim" não aprende, "Não" volta para a escolha
    if (menu.kind === "stop-learn") return [row(button(userId, "Sim", ["learn", -1], ButtonStyle.Danger), button(userId, "Não", ["menu", "main"]))];
    return [row(...buttons), row(button(userId, `${view.pendingMoveLearn.name ?? member?.name ?? ""} não aprende ${moveName(view.pendingMoveLearn.move)}`, ["menu", "stop-learn"], ButtonStyle.Danger))];
  }
  if (npc?.double?.watching) return [row(button(userId, "Continuar", ["watch"], ButtonStyle.Primary).setEmoji("▶️"))];
  const back = button(userId, "Voltar", ["menu", "main"]);
  switch (menu.kind) {
    case "fight":
      return [
        row(
          ...view.player.moves.map((slot, index) => withEmoji(button(userId, `${moveName(slot.move)} ${slot.pp}/${slot.maxPp}`, ["move", index], ButtonStyle.Primary, slot.disabled), moveEmoji(slot.move))),
        ),
        row(back),
      ];
    case "target": {
      const double = npc?.double;
      const request = double?.view.requests.find((entry) => entry.position === double.acting);
      const option = request?.moves.find((entry) => entry.moveIndex === menu.moveIndex);
      const targets = (option?.targets ?? []).map((target) => {
        const mon = double?.view.positions[target];
        const ally = target === "player" || target === "player2";
        const label = (mon?.name ?? "?") + (ally ? " (parceiro)" : " inimigo");
        return withEmoji(button(userId, label, ["target", menu.moveIndex, target], ally ? ButtonStyle.Secondary : ButtonStyle.Danger), mon ? container.emojis.pokemon(mon.species) : "");
      });
      return [...(targets.length ? [row(...targets)] : []), row(button(userId, "Voltar", ["menu", "fight"]))];
    }
    case "bag":
    case "party":
    case "item-target":
      return [row(back)];
    case "item-move":
      return [row(...view.player.moves.map((slot, index) => withEmoji(button(userId, `${moveName(slot.move)} ${slot.pp}/${slot.maxPp}`, ["use", menu.item, menu.partyIndex, index]), moveEmoji(slot.move)))), row(back)];
    case "pokeblock":
      return [...pokeblockRows(userId, view.safari?.pokeblocks ?? []), row(back)];
    case "forfeit":
      return [row(button(userId, "Sim", ["run"], ButtonStyle.Danger), button(userId, "Não", ["menu", "main"]))];
    case "stop-learn":
    case "main":
      // Safari Zone do Emerald (gText_SafariZoneMenu): BALL, POKéBLOCK, GO NEAR e RUN
      if (view.safari?.pokeblocks)
        return [
          row(
            withEmoji(button(userId, `Safari Ball (${view.safari.balls})`, ["safari", "ball"], ButtonStyle.Primary), container.emojis.item("safari-ball")),
            withEmoji(button(userId, `Pokéblock (${view.safari.pokeblocks.length})`, ["menu", "pokeblock"], ButtonStyle.Success, !view.safari.pokeblocks.length), container.emojis.item("pokeblock-case")),
            button(userId, "Chegar perto", ["safari", "near"], ButtonStyle.Danger).setEmoji("👣"),
            button(userId, "Fugir", ["run"], ButtonStyle.Secondary).setEmoji("🏃"),
          ),
        ];
      // Safari Zone (HandleInputChooseAction da Safari): BALL, ISCA, PEDRA e FUGIR
      if (view.safari)
        return [
          row(
            withEmoji(button(userId, `Safari Ball (${view.safari.balls})`, ["safari", "ball"], ButtonStyle.Primary), container.emojis.item("safari-ball")),
            button(userId, "Isca", ["safari", "bait"], ButtonStyle.Success).setEmoji("🍖"),
            button(userId, "Pedra", ["safari", "rock"], ButtonStyle.Danger).setEmoji("🪨"),
            button(userId, "Fugir", ["run"], ButtonStyle.Secondary).setEmoji("🏃"),
            helpOpenButton(userId, "SAFARI_BATTLE"),
          ),
        ];
      // no Battle Frontier os itens da mochila não podem ser usados, e Fugir pergunta se quer desistir
      return [
        row(
          // PlayerChooseMoveInBattlePalace: no Battle Palace o Pokémon escolhe o golpe sozinho
          button(userId, "Lutar", npc?.meta.frontier === "palace" ? ["move", 0] : ["menu", "fight"], ButtonStyle.Danger).setEmoji("⚔️"),
          button(userId, "Mochila", ["menu", "bag"], ButtonStyle.Primary, (Boolean(npc?.meta.frontier) || view.frontier !== undefined) && !view.battleBag).setEmoji("🎒"),
          button(userId, "Pokémon", ["menu", "party"], ButtonStyle.Success).setEmoji("🔄"),
          button(userId, npc && inFacility(npc.meta) ? "Desistir" : "Fugir", npc && inFacility(npc.meta) ? ["menu", "forfeit"] : ["run"], ButtonStyle.Secondary).setEmoji("🏃"),
          // o Voltar da dupla ou a AJUDA da batalha (HELPCONTEXT_WILD_BATTLE / TRAINER_BATTLE_SINGLE / _DOUBLE)
          npc?.double?.canUndo ? button(userId, "Voltar", ["undo"]).setEmoji("↩️") : helpOpenButton(userId, npc ? (npc.double ? "TRAINER_BATTLE_DOUBLE" : "TRAINER_BATTLE_SINGLE") : "WILD_BATTLE"),
        ),
      ];
  }
}

/** Os Pokéblocks do estojo (até 40, PBLOCK_MAX): a cor, o nível (o maior sabor) e os sabores. */
function pokeblockRows(userId: string, pokeblocks: readonly Pokeblock[]): ActionRowBuilder<MessageActionRowComponentBuilder>[] {
  const rows: ActionRowBuilder<MessageActionRowComponentBuilder>[] = [];
  for (let start = 0; start < pokeblocks.length; start += 25) {
    const options = pokeblocks.slice(start, start + 25).map((pokeblock, offset) => ({
      label: pokeblockName(pokeblock.color) + " · Nv. " + Math.max(...FLAVORS.map((flavor) => pokeblock[flavor])),
      description: FLAVORS.filter((flavor) => pokeblock[flavor] > 0).map((flavor) => `${FLAVOR_LABELS[flavor]} ${pokeblock[flavor]}`).join(" · ") || "Sem sabor",
      value: String(start + offset),
    }));
    rows.push(
      new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
        new StringSelectMenuBuilder().setCustomId(customId("bt", userId, "pokeblock", start)).setPlaceholder("Qual Pokéblock você vai jogar?").addOptions(options),
      ),
    );
  }
  return rows;
}

function plain(line: string): string {
  return line.replace(/^-# /, "").replace(/\*\*/g, "").replace(/<@!?\d+>/g, "").replace(/<a?:\w+:\d+>\s?/g, "").trim();
}

function sceneTextbox(container: Container, view: BattleView, log: string[], menu: BattleMenu, npc?: NpcCardInfo): SceneTextbox | { mode: "moves"; cursor?: number } {
  const learning = view.awaiting === "move-learn" && menu.kind === "stop-learn" ? view.pendingMoveLearn?.move : undefined;
  if (learning) return { mode: "message", text: `Parar de aprender ${container.gameData.move(learning)?.displayName ?? learning}?` };
  if (view.awaiting === "action" && menu.kind === "fight") return { mode: "moves", cursor: 0 };
  if (view.awaiting === "action" && menu.kind === "target") return { mode: "moves", cursor: menu.moveIndex };
  if (view.awaiting === "action" && menu.kind === "main" && !npc?.double?.watching) return view.safari ? { mode: "message", text: "O que você vai fazer?" } : { mode: "action", cursor: 0, name: view.player.name };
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
  /** Batalha contra treinador NPC. */
  npc?: NpcCardInfo;
  /** Turno que acabou de rodar: vira GIF com as animações (estado salvo antes e eventos). */
  turn?: { before: string; events: FieldEvent[]; intro?: TurnAnimationInput["intro"] };
  /** Safari Zone: o treinador de costas no lugar do Pokémon do jogador. */
  trainerBack?: string;
  /** OPTION "Cena de batalha: DESLIGADA" (HITMARKER_NO_ANIMATIONS): o turno vem sem as animações dos golpes e dos status. */
  sceneOff?: boolean;
  /** O fundo da cena da batalha selvagem (o do mapa ou o do terreno); sem ele, mato. */
  background?: string;
}

/** Mochila aberta na batalha: a mesma tela do `.mochila`, com Usar/Voltar (FRLG: Berry Pouch sim, TM Case não). */
async function battleBagCard(container: Container, userId: string, view: BattleView, log: string[], options: BattleCardOptions, menu: Extract<BattleMenu, { kind: "bag" }>): Promise<V2Payload> {
  if (view.battleBag) return pyramidBagCard(container, userId, view, log, menu);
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
  card.addSeparatorComponents(separator()).addTextDisplayComponents(text(log.slice(-1).join(""), `\nQual item ${monMention(container, view.player.species, view.player.name)} vai usar?`));
  // o bolso e o item nos selects (escolher só mostra a descrição); o Usar é que gasta o turno
  const picker = bagPicker(container, bag, {
    pocket: customId("bt", userId, "bagcat"),
    item: customId("bt", userId, "bagpick", bag.current),
    page: (start, label) => customId("bt", userId, "bag", bag.current, start, label),
  }, ["berries"]);
  for (const pickerRow of picker.rows) card.addActionRowComponents(pickerRow);
  const selected = bag.entries[bag.row];
  const canUse = Boolean(selected && itemKind(selected.name) !== "unusable");
  const use = withEmoji(button(userId, selected ? `Usar ${selected.item?.displayName ?? selected.name}` : "Usar", ["pick", selected?.name ?? "-"], ButtonStyle.Primary, !canUse), selected ? container.emojis.item(selected.name) : "");
  card.addActionRowComponents(row(...picker.pages, use, button(userId, "Voltar", ["menu", "main"])));
  return v2(card, bag.image ? [bag.image.file] : []);
}

/** PYRAMIDBAG_LOC_BATTLE: a Battle Bag, com um item só para escolher e usar. */
async function pyramidBagCard(container: Container, userId: string, view: BattleView, log: string[], menu: Extract<BattleMenu, { kind: "bag" }>): Promise<V2Payload> {
  const items = pyramidBagEntries(container, view.bag);
  const cursor = Math.min(menu.cursor ?? 0, Math.max(0, items.length - 1));
  const selected = items[cursor];
  const png = await renderPyramidBag({ level: view.battleBag!, items, cursor, info: selected?.description ?? "" });
  const image = attachment(png, "battle-bag.png");
  const card = new ContainerBuilder().setAccentColor(COLORS.brand).addTextDisplayComponents(text(`### 🎒 Battle Bag · batalha de <@${userId}>`));
  card.addMediaGalleryComponents(gallery({ url: image.url, description: "A Battle Bag" }));
  card.addSeparatorComponents(separator()).addTextDisplayComponents(text(log.slice(-1).join(""), items.length ? `\nQual item ${monMention(container, view.player.species, view.player.name)} vai usar?` : "\nA Battle Bag está vazia."));
  if (items.length) card.addActionRowComponents(pickRow(selectMenu(customId("bt", userId, "bagpick", "items"), "Escolha um item", items.map((item, index) => ({ label: `${item.label} ×${item.quantity}`, value: String(index), description: item.description, emoji: componentEmoji(container.emojis.item(item.name, "")) })), String(cursor))));
  const canUse = Boolean(selected && itemKind(selected.name) !== "unusable");
  const use = withEmoji(button(userId, selected ? `Usar ${selected.label}` : "Usar", ["pick", selected?.name ?? "-"], ButtonStyle.Primary, !canUse), selected ? container.emojis.item(selected.name, "") : "");
  card.addActionRowComponents(row(use, button(userId, "Voltar", ["menu", "main"])));
  return v2(card, [image.file]);
}

export type PartyMenuMode = "switch" | "send" | "use";

/** Tela de Pokémon na batalha (troca, troca obrigatória depois de desmaiar, alvo de item), a mesma do `.equipe`. */
async function battlePartyCard(container: Container, userId: string, view: BattleView, log: string[], options: BattleCardOptions, menu: BattleMenu, replay = false): Promise<V2Payload> {
  const mode: PartyMenuMode = view.awaiting === "switch" ? "send" : menu.kind === "item-target" ? "use" : "switch";
  const item = menu.kind === "item-target" ? menu.item : "";
  const members = view.party;
  const blocked = (member: BattleView["party"][number]) => mode !== "use" && (member.fainted || member.active);
  // ACTIONS_SUMMARY_ONLY: na Battle Arena a tela só mostra a equipe
  const stuck = mode === "switch" && options.npc?.meta.frontier === "arena";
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
  const shift = options.npc?.shift;
  const title = stuck
    ? "Na Battle Arena, o Pokémon só sai quando a luta dele é decidida."
    : shift
    ? withMonEmojis(container, withTrainerEmojis(container, `${options.npc!.meta.name} vai mandar **${shift.name}**. Você vai trocar de Pokémon?`, npcTrainerEmojis(options.npc!.meta)))
    : mode === "send"
      ? "Escolha o próximo Pokémon."
      : mode === "use"
        ? `Usar ${(container.emojis.item(item, "") + " **" + (container.gameData.item(item)?.displayName ?? item) + "**").trim()} em qual Pokémon?` : `Trocar ${monMention(container, view.player.species, view.player.name)} por qual Pokémon?`;
  const card = new ContainerBuilder().setAccentColor(COLORS.brand).addTextDisplayComponents(text(`### 🔄 Pokémon · batalha de <@${userId}>`));
  if (image) card.addMediaGalleryComponents(gallery({ url: image.url, description: "Equipe" }));
  else card.addTextDisplayComponents(text(...members.map((member) => `${member.partyIndex === cursor ? "▶ " : ""}${battlerBlock(container, { ...view.player, ...member, shiny: false, gender: "genderless" } as BattlerView, true)}`)));
  // a pergunta do Shift já está no registro: ela aparece uma vez só, embaixo
  const recent = log.filter((line) => plain(line) !== plain(title)).slice(-2);
  card.addSeparatorComponents(separator()).addTextDisplayComponents(text(...recent, `\n${title}`));

  // o Pokémon no select (só marca na tela, com o HP e o status) e a ação no botão; sem ▲▼ nem Cancelar
  const selected = members[cursor];
  card.addActionRowComponents(
    pickRow(
      selectMenu(
        customId("bt", userId, "pmenu", mode, "sel", item || "-"),
        "Escolha um Pokémon",
        members.map((member, index) => ({
          label: `${member.name} · Nv. ${member.level} · ${member.hp}/${member.maxHp} HP`,
          value: String(index),
          description: member.active ? "Em campo" : member.fainted ? "Desmaiado" : member.status ? STATUS_LABELS[member.status] : undefined,
          emoji: componentEmoji(container.emojis.pokemon(member.species)),
        })),
        String(cursor),
      ),
    ),
  );
  const actionArgs = mode === "use" ? ["use", item, cursor] : [mode, cursor];
  const actionLabel = mode === "use" ? "Usar em" : mode === "send" ? "Enviar" : "Trocar por";
  const action = withEmoji(button(userId, `${actionLabel} ${selected?.name ?? ""}`.trim(), actionArgs, ButtonStyle.Primary, stuck || !selected || blocked(selected)), selected ? container.emojis.pokemon(selected.species) : "");
  const controls = [action];
  // de volta ao menu da batalha (na troca obrigatória não tem volta, como no jogo) ou à mochila
  if (mode === "switch" && !shift) controls.push(button(userId, "Voltar", ["menu", "main"]));
  if (shift) controls.push(button(userId, "Não trocar", ["noshift"], ButtonStyle.Danger));
  if (mode === "use") controls.push(withEmoji(button(userId, "Mochila", ["bag", "items", 0, "voltar"]), "🎒"));
  card.addActionRowComponents(row(...controls));
  if (replay) card.addActionRowComponents(row(button(userId, "Rever o turno", ["replay"]).setEmoji("▶️")));
  return v2(card, image ? [image.file] : []);
}

/** Turno animado mais recente de cada jogador: o GIF (toca uma vez) e a imagem parada com o botão de rever. */
export interface TurnReplay {
  animated: V2Payload;
  still: V2Payload;
  /** Quando a animação termina (ms desde o início do GIF), sem contar a parada final. */
  durationMs: number;
  /** Tamanho do GIF: quanto maior, mais o Discord demora para baixar e começar a tocar. */
  bytes: number;
  /** Versão do card em que foi criado: se outro card for mostrado depois, a troca para a imagem parada não acontece. */
  version: number;
}

const cardVersions = new Map<string, number>();
const replays = new Map<string, TurnReplay>();
/** Quantos jogadores ficam com o último turno (GIF e imagem parada) na memória para o Rever: os que jogaram há mais tempo saem. */
export const TURN_REPLAYS_MAX = 200;
const CARD_VERSIONS_MAX = 2_000;

/** Guarda o último turno do jogador para o Rever (com limite: cada um tem um GIF). */
export function rememberTurnReplay(userId: string, replay: TurnReplay): void {
  remember(replays, userId, replay, TURN_REPLAYS_MAX);
}

/** Versão atual do card de batalha do jogador (muda a cada card montado). */
export function battleCardVersion(userId: string): number {
  return cardVersions.get(userId) ?? 0;
}

export function turnReplay(userId: string): TurnReplay | undefined {
  return replays.get(userId);
}

/**
 * Depois de mostrar um card animado: quando o GIF acaba, troca pela imagem parada (edit). Se outro card de batalha
 * aparecer antes disso (nova ação, menu), a troca é cancelada.
 */
export function scheduleStillSwap(userId: string, payload: V2Payload, edit: (still: V2Payload & { attachments: never[] }) => Promise<unknown>): void {
  const replay = replays.get(userId);
  if (!replay || replay.animated !== payload) return;
  scheduleSwap(
    () =>
      withBattleLock(userId, async () => {
        if (replays.get(userId) !== replay || battleCardVersion(userId) !== replay.version) return;
        await edit({ ...replay.still, attachments: [] }).catch(() => undefined);
      }),
    replay.durationMs + playbackStartDelay(replay.bytes),
  );
}

export async function battleCard(container: Container, userId: string, view: BattleView, log: string[], options: BattleCardOptions): Promise<V2Payload> {
  const version = battleCardVersion(userId) + 1;
  remember(cardVersions, userId, version, CARD_VERSIONS_MAX);
  const menu = options.menu ?? { kind: "main" };
  if (menu.kind === "bag" && view.awaiting === "action") return battleBagCard(container, userId, view, log, options, menu);
  if (view.awaiting === "switch" && options.turn) return faintedTurnCard(container, userId, view, log, options, menu, version);
  if (view.awaiting === "switch" || (view.awaiting === "action" && (menu.kind === "party" || menu.kind === "item-target"))) {
    return battlePartyCard(container, userId, view, log, options, menu);
  }
  const npc = options.npc;
  if (npc?.meta.intro && view.awaiting === "action") return npcIntroCard(container, userId, view, log, options, npc);
  const scene = battleScene(container, view, options, sceneTextbox(container, view, log, menu, npc));
  const gif = await turnGif(container, view, options, scene).catch((error: unknown) => {
    container.logger?.warn("Falha ao animar o turno", error);
    return undefined;
  });
  const ending = gif ? await gifEnding(gif).catch(() => undefined) : undefined;
  const png =
    ending?.png ??
    (await ("mons" in scene ? renderDoubleBattleScene(scene, { scale: 3 }) : renderBattleScene(scene, { scale: 3 })).catch((error: unknown) => {
      container.logger?.warn("Falha ao desenhar a cena de batalha", error);
      return undefined;
    }));
  const still = assembleBattleCard(container, userId, view, log, options, menu, png ? attachment(png, "batalha.png") : undefined, Boolean(gif && ending));
  if (!gif) return still;
  const animated = assembleBattleCard(container, userId, view, log, options, menu, attachment(gif, "batalha.gif"), false);
  if (ending) rememberTurnReplay(userId, { animated, still, durationMs: ending.durationMs, bytes: gif.length, version });
  return animated;
}

/**
 * Turno que acabou num desmaio e pede o próximo Pokémon: primeiro o GIF do turno na cena de batalha (sem botões),
 * e quando ele termina a mensagem vira a tela de Pokémon, como no jogo.
 */
async function faintedTurnCard(container: Container, userId: string, view: BattleView, log: string[], options: BattleCardOptions, menu: BattleMenu, version: number): Promise<V2Payload> {
  const scene = battleScene(container, view, options, sceneTextbox(container, view, log, menu, options.npc));
  const gif = await turnGif(container, view, options, scene).catch((error: unknown) => {
    container.logger?.warn("Falha ao animar o turno", error);
    return undefined;
  });
  const ending = gif ? await gifEnding(gif).catch(() => undefined) : undefined;
  if (!gif || !ending) return battlePartyCard(container, userId, view, log, options, menu);
  const still = await battlePartyCard(container, userId, view, log, options, menu, true);
  const animated = assembleBattleCard(container, userId, view, log, options, menu, attachment(gif, "batalha.gif"), false, false);
  replays.set(userId, { animated, still, durationMs: ending.durationMs, bytes: gif.length, version });
  return animated;
}

function assembleBattleCard(
  container: Container,
  userId: string,
  view: BattleView,
  log: string[],
  options: BattleCardOptions,
  menu: BattleMenu,
  image: ReturnType<typeof attachment> | undefined,
  replay: boolean,
  actions = true,
): V2Payload {
  const footer = options.footer;
  const npc = options.npc;
  const card = new ContainerBuilder()
    .setAccentColor(view.foe.shiny ? COLORS.shiny : view.awaiting === "finished" ? COLORS.neutral : COLORS.brand)
    .addTextDisplayComponents(text(npc ? `### ⚔️ <@${userId}> contra ${foeTitle(npc.meta)}` : `### ⚔️ Batalha de <@${userId}>`));
  const foeLabel = npc ? `${view.foe.name} inimigo` : wildLabel(view.foe);
  if (image) card.addMediaGalleryComponents(gallery({ url: image.url, description: `${view.player.name} contra ${foeLabel}` }));
  else {
    card
      .addTextDisplayComponents(text(npc?.foeAbsent ? `**${npc.meta.name}**` : battlerBlock(container, { ...view.foe, name: foeLabel }, false)))
      .addSeparatorComponents(separator({ divider: false }))
      .addTextDisplayComponents(text(view.safari ? `🎯 Safari Balls: **${view.safari.balls}**` : battlerBlock(container, view.player, true)));
  }
  const raidLine = view.raid ? raidBattleLine(view.raid.id, view.raid.bars) : undefined;
  if (raidLine) card.addTextDisplayComponents(text(raidLine));
  card.addSeparatorComponents(separator());
  const targetMove = menu.kind === "target" ? view.player.moves[menu.moveIndex]?.move : undefined;
  const stopLearning = view.awaiting === "move-learn" && menu.kind === "stop-learn" ? view.pendingMoveLearn?.move : undefined;
  const prompt = stopLearning
    ? `Parar de aprender **${container.gameData.move(stopLearning)?.displayName ?? stopLearning}**?`
    : view.awaiting !== "action"
      ? null
      : menu.kind === "main"
        ? `O que ${monMention(container, view.player.species, view.player.name)} vai fazer?`
        : menu.kind === "forfeit"
          ? "Quer desistir da partida e sair agora?"
          : targetMove
          ? `Em quem ${monMention(container, view.player.species, view.player.name)} vai usar **${container.gameData.move(targetMove)?.displayName ?? targetMove}**?`
          : null;
  const turnLog = formatBattleLog(log, LOG_LIMIT);
  if (turnLog) card.addTextDisplayComponents(text(turnLog));
  if (prompt || footer) {
    if (turnLog) card.addSeparatorComponents(separator());
    card.addTextDisplayComponents(text(prompt, footer ? `-# ${footer}` : null));
  }
  if (actions) for (const actionRow of menuRows(container, userId, view, menu, npc)) card.addActionRowComponents(actionRow);
  if (replay) card.addActionRowComponents(row(button(userId, "Rever o turno", ["replay"]).setEmoji("▶️")));
  return v2(card, image ? [image.file] : []);
}

export async function cardOptions(container: Container, userId: string, state: string, view: BattleView, npc?: NpcCardInfo): Promise<BattleCardOptions> {
  // FLAG_SET_SEEN: o Pokémon do outro lado entrou na Pokédex ao aparecer (o Fantasma sem a Silph Scope não conta, nem o lendário:
  // BattleIntroRecordMonsToDex e Cmd_switchinanim pulam a BATTLE_TYPE_LEGENDARY; ele só entra na Pokédex se for capturado)
  const legendary = !npc && Boolean((JSON.parse(state) as { legendary?: boolean }).legendary);
  // HandleSetPokedexFlag: no Battle Frontier e no Trainer Hill ninguém entra na Pokédex
  const frontier = npc ? inFacility(npc.meta) : Boolean(view.frontier);
  const seen = (mon: { species: number; personality?: number } | undefined): DexEntry[] => (!mon || mon.species <= 0 ? [] : [mon.personality === undefined ? mon.species : { species: mon.species, personality: mon.personality }]);
  const shown = [...(view.foe.ghost === "hidden" || npc?.foeAbsent || legendary || frontier ? [] : seen(view.foe)), ...(frontier ? [] : seen(npc?.double?.view.positions.foe2 ?? undefined))];
  // as consultas não dependem uma da outra: vão juntas ao banco
  const [, off, female, owned] = await Promise.all([
    container.pokedex?.markSeen(userId, shown),
    battleSceneOff(container, userId),
    !npc && view.safari ? container.trainers.find(userId).then((trainer) => trainer?.gender === "female") : undefined,
    !npc && view.foe.ghost !== "hidden" ? caughtSpecies(container, userId) : undefined,
  ]);
  const sceneOff = off ? { sceneOff: true } : {};
  if (npc) {
    const parsed = JSON.parse(state) as { trainers?: { side: string; party: PokemonInstance[] }[] };
    const party = parsed.trainers?.find((trainer) => trainer.side === "player")?.party;
    return { versionGroup: versionGroupOf(state), foeCaught: false, npc, ...(party ? { party } : {}), ...sceneOff };
  }
  const { party, background } = JSON.parse(state) as { party?: PokemonInstance[]; background?: string };
  const trainerBack = view.safari ? await backOf(container, userId, female === true) : undefined;
  return { versionGroup: versionGroupOf(state), ...(trainerBack ? { trainerBack } : {}), foeCaught: Boolean(owned?.has(view.foe.species)), ...(party ? { party } : {}), ...(background ? { background } : {}), ...sceneOff };
}

/** O treinador de costas de quem joga, com o visual escolhido no site ("red@código"). */
async function backOf(container: Container, userId: string, female: boolean): Promise<string> {
  const state = (await container.campaigns?.get(userId).catch(() => undefined))?.state;
  return heroOf(female) + lookSuffix(female, state?.look);
}

/**
 * BattleStartFirstBattle: gSaveBlock2Ptr->optionsBattleSceneOff liga o HITMARKER_NO_ANIMATIONS. Vale para as batalhas da
 * campanha (selvagem, treinador, Trainer Tower e e-Reader: o save tem a batalha em andamento), não para as do chat.
 */
async function battleSceneOff(container: Container, userId: string): Promise<boolean> {
  const state = (await container.campaigns?.get(userId).catch(() => undefined))?.state;
  return Boolean(state?.battle && state.options?.battleSceneOff);
}

/**
 * GetSetPokedexFlag(FLAG_GET_CAUGHT): a Repeat Ball (Cmd_handleballthrow) e a bolinha de capturado da healthbox
 * (TryAddPokeballIconToHealthbox) olham a Pokédex, que guarda quem já foi capturado mesmo depois de solto ou trocado.
 */
async function caughtSpecies(container: Container, userId: string): Promise<Set<number>> {
  const [stored, owned] = await Promise.all([container.pokedex?.get(userId), container.pokemon.ownedSpecies(userId)]);
  return new Set([...(stored?.caught ?? []), ...owned]);
}

function versionGroupOf(state: string): PokemonInstance["versionGroup"] {
  return (JSON.parse(state) as { versionGroup?: PokemonInstance["versionGroup"] }).versionGroup ?? "firered-leafgreen";
}

/** UpdateRoamerHPStatus: como o cão lendário saiu da batalha. */
function roamerFoe(state: string): { foe?: { hp: number; status: PokemonInstance["status"]; sleepTurns?: number | null } } {
  const parsed = JSON.parse(state) as { roamer?: boolean; wild?: PokemonInstance };
  return parsed.roamer && parsed.wild ? { foe: { hp: parsed.wild.hp ?? 0, status: parsed.wild.status, sleepTurns: parsed.wild.sleepTurns ?? null } } : {};
}

type SafariLeft = NonNullable<BattleView["safari"]>;

async function finalize(container: Container, row: BattleRow, outcome: BattleOutcome, party: PokemonInstance[], consumed: Record<string, number>, log: string[], safari?: SafariLeft, finalState = row.state, together?: () => Promise<void>): Promise<string[]> {
  // a equipe, a mochila, a captura, o dinheiro, o fim da batalha e o recado para o jogo valem juntos: se o bot cai no
  // meio, a batalha continua de onde estava e nada foi gasto nem capturado duas vezes
  const extra = await atomic(container, async () => {
    const lines = await settleWild(container, row, outcome, party, consumed, safari, finalState);
    await together?.();
    return lines;
  });
  // a raid só dá EXP: não conta para as missões nem para a atividade do servidor
  if (raidOfState(finalState)) return [...log, ...extra];
  if (outcome.type === "caught") container.activity?.({ kind: "caught", userId: row.userId, pokemon: outcome.pokemon });
  // missões e conquistas: capturar e derrotar selvagens
  if (outcome.type === "caught") extra.push(...((await container.progress?.({ kind: "caught", userId: row.userId, species: outcome.pokemon.species, types: container.gameData.species(outcome.pokemon.species)?.types ?? [], ...(outcome.pokemon.shiny ? { shiny: true } : {}), ...(isOutbreakSpecies(container, outcome.pokemon.species) ? { outbreak: true } : {}) })) ?? []));
  if (outcome.type === "foe-fainted") extra.push(...((await container.progress?.({ kind: "wild-defeated", userId: row.userId })) ?? []));
  const foe = (JSON.parse(finalState) as { wild?: PokemonInstance }).wild;
  if (foe && outcome.type === "blackout") container.activity?.({ kind: "blackout", userId: row.userId, foe });
  const end = outcome.type === "foe-fainted" ? "fainted" : outcome.type === "foe-fled" ? "foe-fled" : outcome.type === "fled" || outcome.type === "no-safari-balls" ? "fled" : undefined;
  if (foe && end && isRareWild(foe)) container.activity?.({ kind: "rare-wild", userId: row.userId, pokemon: foe, end });
  // a aparição do servidor: o HP e o status com que ele saiu voltam para ela (capturado ou derrotado, ela acaba)
  const sighting = (JSON.parse(finalState) as { sighting?: string }).sighting;
  if (sighting) extra.push(...(await settleSightingBattle(container, sighting, row.userId, outcomeCode(outcome, finalState), foe ? { hp: foe.hp ?? 0, status: foe.status, sleepTurns: foe.sleepTurns ?? null } : undefined).catch(() => [])));
  return [...log, ...extra];
}

/** B_OUTCOME_*: o script (dowildbattle) pergunta como a batalha acabou com GetBattleOutcome. */
export function outcomeCode(outcome: BattleOutcome, state: string): number {
  const { teleportedBy } = JSON.parse(state) as Pick<BattleState, "teleportedBy">;
  if (teleportedBy) return teleportedBy === "player" ? 5 : 10;
  return outcome.type === "caught" ? 7 : outcome.type === "blackout" ? 2 : outcome.type === "foe-fainted" ? 1 : outcome.type === "foe-fled" ? 6 : outcome.type === "no-safari-balls" ? 8 : 4;
}

/** O que o fim da batalha selvagem grava (dentro de atomic); devolve as linhas para o jogador. */
async function settleWild(container: Container, row: BattleRow, outcome: BattleOutcome, party: PokemonInstance[], consumed: Record<string, number>, safari: SafariLeft | undefined, finalState: string): Promise<string[]> {
  const extra: string[] = [];
  let caught: number | undefined;
  const levelsBefore = await Promise.all(row.partyIds.map(async (id) => (await container.pokemon.findById(id))?.data.level));
  rememberLevelUps(row.userId, outcome.type === "foe-fainted" ? leveledUp(levelsBefore, party).map((index) => row.partyIds[index]!) : []);
  for (const [index, id] of row.partyIds.entries()) {
    const data = party[index];
    if (data) await container.pokemon.update(id, data);
  }
  // CB2_EndFirstBattle (pokeemerald battle_setup.c:950): perder a batalha do Prof. Birch não tira dinheiro nem leva ao Centro Pokémon; o script segue
  // na Battle Pike e na Battle Pyramid quem perde sai do desafio, sem perder dinheiro, e os itens saem da Battle Bag
  const { firstBattle, frontier } = JSON.parse(row.state) as Pick<BattleState, "firstBattle" | "frontier">;
  if (!frontier) await container.bag.consume(row.userId, consumed);
  if (outcome.type === "caught") {
    // trysetcaughtmondexflags: a primeira captura da espécie mostra que os dados entraram na Pokédex (STRINGID_PKMNDATAADDEDTODEX)
    const newEntry = !(await caughtSpecies(container, row.userId)).has(outcome.pokemon.species);
    const { owned, location } = await container.game.addPokemon(row.userId, outcome.pokemon, row.guildId);
    // HandleSetPokedexFlag(FLAG_SET_CAUGHT, personality) da captura (battle_script_commands.c:9657)
    await container.pokedex?.markCaught(row.userId, [{ species: outcome.pokemon.species, personality: outcome.pokemon.personality }]);
    caught = owned.id;
    const name = container.gameData.species(outcome.pokemon.species)?.displayName ?? "";
    if (newEntry) extra.push(`Os dados de ${monMention(container, outcome.pokemon.species, name)} foram registrados na Pokédex.`);
    if (location === "party") extra.push(`-# 📥 ${monMention(container, outcome.pokemon.species, name)} entrou na sua equipe (#${owned.index}).`);
    else extra.push(`${monMention(container, outcome.pokemon.species, name)} foi transferido para o PC de alguém.`, `-# 📥 #${owned.index} no PC.`);
  }
  if (outcome.type === "foe-fainted" && outcome.money) await container.trainers.earn(row.userId, outcome.money);
  const stays = firstBattle === true || frontier !== undefined;
  if (outcome.type === "blackout" && stays) extra.push(WHITE_OUT_TEXT);
  else if (outcome.type === "blackout") {
    const trainer = await container.trainers.find(row.userId);
    const money = trainer?.money ?? 0;
    const badges = ((await container.campaigns?.badges(row.userId)) ?? []).filter(Boolean).length;
    // perder para o chefe da raid não custa dinheiro (como na batalha entre jogadores e na Trainer Tower)
    const loss = raidOfState(row.state) ? 0 : whiteOutLoss(versionGroupOf(row.state), money, party, badges);
    if (loss > 0) await container.trainers.spend(row.userId, loss);
    await container.game.healParty(row.userId);
    // FRLG (sText_PlayerPanicked): entrou em pânico, perdeu o dinheiro e apagou. O Emerald só diz que apagou (BattleScript_LocalBattleLostPrintWhiteOut) e tira o dinheiro calado
    extra.push(
      versionGroupOf(row.state) === "firered-leafgreen"
        ? "Você não tem mais Pokémon em condição de lutar! " + (loss > 0 ? `Você entrou em pânico e perdeu ₽${loss.toLocaleString("pt-BR")}… … … … ` : "") + "Você apagou!"
        : WHITE_OUT_TEXT,
      ...(versionGroupOf(row.state) !== "firered-leafgreen" && loss > 0 ? [whiteOutMoneyLine(loss)] : []),
    );
  }
  await container.battles.delete(row.userId);
  await container.campaigns?.noteBattle(row.userId, { victory: outcome.type !== "blackout", blackout: outcome.type === "blackout" && !stays, ...(frontier ? { team: party, used: consumed } : {}), outcome: outcomeCode(outcome, finalState), ...(caught !== undefined ? { caught } : {}), ...(safari ? { safariBalls: safari.balls } : {}), ...(safari?.pokeblocks ? { pokeblocks: safari.pokeblocks } : {}), ...battleRng(finalState), ...roamerFoe(finalState), ...(frontier ? {} : reportOf(finalState)) });
  return extra;
}

/** O id da raid desta batalha selvagem. */
function raidOfState(state: string): string | undefined {
  return (JSON.parse(state) as { raid?: { id: string } }).raid?.id;
}

/** A mesma coisa, só enquanto a batalha não acabou. */
function raidUnderway(row: BattleRow): string | undefined {
  const state = JSON.parse(row.state) as { raid?: { id: string }; outcome?: unknown };
  return state.outcome ? undefined : state.raid?.id;
}

/** Os ids dos Pokémon que já entraram em campo nesta batalha. */
function foughtIds(row: BattleRow, battle: WildBattle): number[] {
  return battle.participants.flatMap((index) => row.partyIds[index] ?? []);
}

/** A raid acabou enquanto esta batalha estava aberta (outro jogador derrotou o chefe, ou o tempo passou): encerra ela. */
export async function closeIfRaidOver(container: Container, row: BattleRow): Promise<V2Payload | undefined> {
  const id = raidUnderway(row);
  if (!id) return undefined;
  await raidsReady(container);
  return liveRaid(id) ? undefined : closeRaidBattle(container, row, id);
}

async function closeRaidBattle(container: Container, row: BattleRow, id: string): Promise<V2Payload> {
  const { userId } = row;
  const raid = raidById(id);
  const battle = WildBattle.restore(container.gameData, row.state);
  const before = battle.view();
  const result = raid?.state === "defeated" ? battle.concludeRaid(raid.fighters[userId]?.damage ?? battle.raid?.dealt ?? 0) : battle.endRaid();
  const undo = raid && markRaidPaid(raid, userId);
  const log = battleLines(container, result.events, context(before));
  const state = battle.serialize();
  const together = async () => {
    const claim = claimOf(id, userId);
    if (claim) await dropClaim(container, claim);
    if (raid) await writeRaid(container, raid);
  };
  const options = { ...(await cardOptions(container, userId, state, result.view)), turn: { before: row.state, events: result.events } };
  try {
    if (result.outcome && result.view.awaiting === "finished") return await battleCard(container, userId, result.view, await finalize(container, row, result.outcome, result.party, result.consumedItems, log, undefined, state, together), options);
    await atomic(container, async () => {
      await container.battles.save({ ...row, state, log, updatedAt: new Date() });
      await together();
    });
  } catch (error) {
    undo?.();
    throw error;
  }
  return battleCard(container, userId, result.view, log, options);
}

/**
 * A EXP guardada de uma raid: quem lutou e está na equipe recebe agora, com os níveis, os golpes novos e as evoluções de
 * uma batalha normal. A EXP some do banco na mesma gravação que a paga.
 */
export async function startRaidReward(container: Container, userId: string, claim: RaidClaim, place: { guildId: string; channelId: string; field: BattleField; location: string }): Promise<{ error: string } | { payload: V2Payload }> {
  const party = (await container.game.party(userId)).filter((member) => !member.data.isEgg);
  const fought = party.flatMap((member, index) => (claim.party.includes(member.id) ? [index] : []));
  if (!fought.length) return { error: "Ponha na equipe um dos Pokémon que lutaram na raid para ele receber a EXP." };
  const able = fought.filter((index) => (party[index]!.data.hp ?? 1) > 0);
  if (!able.length) return { error: "Quem lutou na raid está desmaiado, e Pokémon desmaiado não ganha EXP. Cure a equipe antes de receber." };
  const trainer = (await container.trainers.find(userId))!;
  const { battle, result } = WildBattle.raidReward(
    container.gameData,
    {
      party: party.map((member) => member.data),
      activeIndex: able[0]!,
      wild: claim.pokemon,
      bag: {},
      versionGroup: gameOf(userId),
      environment: place.field.environment,
      alreadyCaught: () => false,
      playerOtId: container.game.otId(trainer),
      expBonus: claim.bonus,
      location: place.location,
      raid: { id: claim.raidId, bars: 0, dealt: claim.dealt },
    },
    fought,
  );
  const log = battleLines(container, result.events, context(result.view));
  const state = JSON.stringify({ ...JSON.parse(battle.serialize()), background: place.field.background });
  const row: BattleRow = { userId, guildId: place.guildId, channelId: place.channelId, messageId: null, partyIds: party.map((member) => member.id), state, log, updatedAt: new Date() };
  const options = await cardOptions(container, userId, state, result.view);
  const together = () => dropClaim(container, claim);
  if (result.outcome && result.view.awaiting === "finished") return { payload: await battleCard(container, userId, result.view, await finalize(container, row, result.outcome, result.party, {}, log, undefined, state, together), options) };
  await atomic(container, async () => {
    await container.battles.save(row);
    await together();
  });
  return { payload: await battleCard(container, userId, result.view, log, options) };
}

export async function expireIfIdle(container: Container, userId: string, now = Date.now()): Promise<boolean> {
  const row = await container.battles.get(userId);
  if (!row) return false;
  // a raid acabou com esta batalha aberta: ela se encerra com a EXP, sem esperar ficar parada
  if (await closeIfRaidOver(container, row)) return !(await container.battles.get(userId));
  if (now - row.updatedAt.getTime() < BATTLE_IDLE_MS) return false;
  if (isNpcState(row.state)) {
    await npcAction(container, row, { kind: "forfeit" });
    return true;
  }
  const state = JSON.parse(row.state) as { party: PokemonInstance[]; consumed: Record<string, number>; safari?: SafariLeft };
  const raidId = raidUnderway(row);
  const raid = raidId ? liveRaid(raidId) : undefined;
  if (raid) leaveRaid(raid, userId, foughtIds(row, WildBattle.restore(container.gameData, row.state)));
  await finalize(container, row, { type: "fled" }, state.party, state.consumed ?? {}, [], state.safari, row.state, raid && (() => writeRaid(container, raid)));
  if (raid) raidChanged(raid);
  return true;
}

export async function inBattle(container: Container, userId: string): Promise<boolean> {
  await expireIfIdle(container, userId);
  return Boolean(await container.battles.get(userId));
}

export const IN_BATTLE_MESSAGE = "Você está numa batalha agora. Termine ela primeiro (`.batalha` mostra de novo).";

export async function startBattle(container: Container, userId: string, spawn: ActiveSpawn, messageChannelId: string, options: { /** a versão do save */ edition?: EditionId | undefined; ghost?: Ghost; safari?: { balls: number; pokeblocks?: Pokeblock[] }; /** BATTLE_TYPE_FIRST_BATTLE: o Zigzagoon atrás do Prof. Birch */ firstBattle?: boolean; seed?: number; roamer?: boolean; /** o selvagem do Battle Frontier, contra a equipe do desafio */ frontier?: { facility: "pike" | "pyramid"; team: PokemonInstance[]; /** a Battle Bag */ bag?: Record<string, number>; pyramid?: PyramidRules }; /** BATTLE_TYPE_LEGENDARY (StartLegendaryBattle) */ legendary?: boolean; sighting?: string; /** a raid do servidor, com as barras de agora e o HP que ele já tirou */ raid?: { id: string; bars: number; dealt: number }; /** o terreno (efeitos) e o fundo da cena de onde a batalha começou; sem ele, mato */ field?: BattleField; /** GetCurrentRegionMapSectionId: o lugar da batalha (amizade) */ location?: string } = {}): Promise<{ error: string } | { payload: V2Payload; row: BattleRow }> {
  const { frontier } = options;
  // ovos não entram na batalha
  const members = frontier ? [] : (await container.game.party(userId)).filter((member) => !member.data.isEgg);
  const party = frontier?.team ?? members.map((member) => member.data);
  if (!party.length) return { error: "Você não tem Pokémon na equipe." };
  const bag = frontier ? (frontier.bag ?? {}) : await container.bag.get(userId);
  const owned = await caughtSpecies(container, userId);
  const trainer = (await container.trainers.find(userId))!;
  const { battle, result } = WildBattle.start(container.gameData, {
    party,
    wild: applyLeadEncounterAbility(container.gameData, spawn.pokemon, party[0], spawn.versionGroup, cryptoRng),
    bag,
    versionGroup: spawn.versionGroup,
    ...(isRubySapphire(options.edition) ? { rubySapphire: true } : {}),
    environment: options.field?.environment ?? "grass",
    ...(options.field?.weather ? { weather: options.field.weather } : {}),
    alreadyCaught: (species) => owned.has(species),
    playerOtId: container.game.otId(trainer),
    expBonus: expMultiplier(),
    ...(container.campaigns && !frontier ? { playerBadges: await container.campaigns.badges(userId) } : {}),
    ...(frontier ? { frontier: frontier.facility } : {}),
    ...(frontier?.pyramid ? { pyramid: frontier.pyramid } : {}),
    ...(options.ghost ? { ghost: options.ghost } : {}),
    ...(options.safari ? { safari: options.safari } : {}),
    ...((await container.game.partyAndStorageFull(userId)) ? { boxFull: true } : {}),
    ...(options.seed !== undefined ? { seed: options.seed } : {}),
    ...(options.roamer ? { roamer: true } : {}),
    ...(options.firstBattle ? { firstBattle: true } : {}),
    ...(options.sighting ? { sighting: options.sighting } : {}),
    ...(options.raid ? { raid: options.raid } : {}),
    ...(options.location ? { location: options.location } : {}),
  });
  const log = battleLines(container, result.events, context(result.view));
  const row: BattleRow = {
    userId,
    guildId: spawn.guildId,
    channelId: messageChannelId,
    messageId: null,
    partyIds: members.map((member) => member.id),
    // o fundo da cena e o tipo de batalha ficam junto do estado do motor (ele guarda os campos a mais de uma rodada para a outra)
    state: options.field || options.legendary ? JSON.stringify({ ...JSON.parse(battle.serialize()), ...(options.field ? { background: options.field.background } : {}), ...(options.legendary ? { legendary: true } : {}) }) : battle.serialize(),
    log,
    updatedAt: new Date(),
  };
  await container.battles.save(row);
  const wild = (JSON.parse(row.state) as { wild?: PokemonInstance }).wild;
  if (wild && !options.ghost && !options.raid && isRareWild(wild)) container.activity?.({ kind: "rare-wild", userId, pokemon: wild });
  // abertura animada: a healthbox do selvagem entra e o jogador joga a bola do primeiro Pokémon
  const back = await backOf(container, userId, trainer.gender === "female");
  const turn = { before: row.state, events: result.events, intro: { back } };
  return { payload: await battleCard(container, userId, result.view, log, { versionGroup: spawn.versionGroup, foeCaught: !options.ghost && owned.has(spawn.pokemon.species), turn, ...(options.safari ? { trainerBack: back } : {}), ...(options.field ? { background: options.field.background } : {}) }), row };
}

export type BattleCommand =
  | { kind: "move"; index: number }
  | { kind: "switch"; partyIndex: number }
  | { kind: "send"; partyIndex: number }
  | { kind: "item"; item: string; partyIndex?: number; moveIndex?: number }
  | { kind: "run" }
  | { kind: "safari"; action: SafariAction }
  | { kind: "pokeblock"; index: number }
  | { kind: "learn"; slot: number | null }
  | { kind: "noshift" }
  | { kind: "target"; index: number; target: BattlerId }
  | { kind: "undo" }
  | { kind: "watch" };

export async function battleMenu(container: Container, userId: string, menu: BattleMenu): Promise<V2Payload | undefined> {
  const row = await container.battles.get(userId);
  if (!row) return undefined;
  const closed = await closeIfRaidOver(container, row);
  if (closed) return closed;
  const { view, npc } = currentBattleView(container, row);
  return battleCard(container, userId, view, row.log, { ...(await cardOptions(container, userId, row.state, view, npc)), menu });
}

/** Visão da batalha salva (selvagem ou contra treinador NPC) no formato das telas. */
export function currentBattleView(container: Container, row: BattleRow): { view: BattleView; npc?: NpcCardInfo } {
  if (isNpcState(row.state)) {
    const { view, info } = npcBattleView(restoreNpc(container, row.state), row.state);
    return { view, npc: info };
  }
  const battle = WildBattle.restore(container.gameData, row.state);
  const raid = battle.raid && !battle.outcome ? liveRaid(battle.raid.id) : undefined;
  if (raid) syncRaidBattle(raid, row.userId, battle);
  return { view: battle.view() };
}

/** Tira a abertura (treinador e Poké Balls) e mostra o campo. */
export async function continueIntro(container: Container, userId: string): Promise<V2Payload | undefined> {
  const row = await container.battles.get(userId);
  if (!row || !isNpcState(row.state)) return undefined;
  const { introEvents, versionGroup, ...meta } = npcMeta(row.state);
  const updated = await dismissIntro(container, row);
  const { view, npc } = currentBattleView(container, updated);
  const options = await cardOptions(container, userId, updated.state, view, npc);
  if (!introEvents?.length) return battleCard(container, userId, view, updated.log, options);
  // o treinador sai de cena mandando o Pokémon dele e o jogador joga a bola do primeiro
  const female = (await container.trainers.find(userId))?.gender === "female";
  const partyStatus = npc ? { player: npc.playerBalls.map(partyBallStatus), foe: npc.foeBalls.map(partyBallStatus) } : undefined;
  const intro = { back: await backOf(container, userId, female), ...(meta.partner ? { partner: meta.partner.back } : {}), fronts: foeFronts(meta), ...(partyStatus ? { partyStatus } : {}) };
  return battleCard(container, userId, view, updated.log, { ...options, turn: { before: updated.state, events: introEvents, intro } });
}

async function npcBattleAction(container: Container, row: BattleRow, command: BattleCommand): Promise<V2Payload | undefined> {
  const userId = row.userId;
  if (command.kind === "safari" || command.kind === "pokeblock") return undefined;
  if (command.kind === "move") {
    // Dupla: golpe de alvo único com mais de um alvo possível pergunta em quem usar (HandleInputChooseTarget).
    const { view, npc } = currentBattleView(container, row);
    const double = npc?.double;
    const option = double?.view.requests.find((entry) => entry.position === double.acting)?.moves.find((entry) => entry.moveIndex === command.index);
    if (option?.usable && option.targets.length > 1 && npc?.meta.frontier !== "palace") {
      return battleCard(container, userId, view, row.log, { ...(await cardOptions(container, userId, row.state, view, npc)), menu: { kind: "target", moveIndex: command.index } });
    }
  }
  const npcCommand: NpcCommand = command.kind === "target" ? { kind: "move", index: command.index, target: command.target } : command;
  const result = await npcAction(container, row, npcCommand);
  const { view, info } = npcBattleView(result.battle, result.state);
  const options = await cardOptions(container, userId, result.state, view, info);
  if (!result.row) return battleCard(container, userId, view, row.log, { ...options, footer: "Essa ação não vale agora." });
  return battleCard(container, userId, view, result.log, { ...options, turn: { before: row.state, events: result.events } });
}

/** Abertura da batalha contra treinador: o treinador de frente, você de costas e as Poké Balls das equipes. */
async function npcIntroCard(container: Container, userId: string, view: BattleView, log: string[], options: BattleCardOptions, npc: NpcCardInfo): Promise<V2Payload> {
  const version = battleCardVersion(userId);
  const trainer = await container.trainers.find(userId);
  const female = trainer?.gender === "female";
  const title = foeTitle(npc.meta);
  const challenge = challengeText(npc.meta);
  const back = await backOf(container, userId, female);
  const scene = battleSceneFromView(view, { versionGroup: options.versionGroup, environment: npc.meta.background, data: container.gameData, wild: false });
  const fronts = foeFronts(npc.meta);
  const partner = npc.meta.partner?.back;
  const single = (textbox: SceneTextbox, partyStatus: boolean): BattleScene => ({
    ...scene,
    player: null,
    foe: null,
    healthboxes: { player: false, foe: false },
    playerTrainer: back,
    foeTrainer: fronts[0] ?? null,
    partyStatus: partyStatus ? { player: npc.playerBalls.map(partyBallStatus), foe: npc.foeBalls.map(partyBallStatus) } : null,
    textbox,
  });
  const still = npc.double ? npcDoubleScene(container, options, npc, npc.double, { mode: "message", text: challenge }, { playerTrainer: back, ...(partner ? { partnerTrainer: partner } : {}) }) : single({ mode: "message", text: challenge }, true);
  const slide = npc.double ? { ...npcDoubleScene(container, options, npc, npc.double, { mode: "empty" }, { playerTrainer: back, ...(partner ? { partnerTrainer: partner } : {}) }), partyStatus: null } : single({ mode: "empty" }, false);
  // a abertura (o treinador e o jogador entrando) vira GIF; a imagem parada é o último quadro dele
  const gif = await renderTrainerIntroAnimation({ slide, still, back, fronts, ...(partner ? { partnerBack: partner } : {}) }).catch((error: unknown) => {
    container.logger?.warn("Falha ao animar a abertura da batalha", error);
    return undefined;
  });
  const ending = gif ? await gifEnding(gif).catch(() => undefined) : undefined;
  const png =
    ending?.png ??
    (await ("mons" in still ? renderDoubleBattleScene(still, { scale: 3 }) : renderBattleScene(still, { scale: 3 })).catch((error: unknown) => {
      container.logger?.warn("Falha ao desenhar a abertura da batalha", error);
      return undefined;
    }));
  const card = (image: ReturnType<typeof attachment> | undefined): V2Payload => {
    const built = new ContainerBuilder().setAccentColor(COLORS.brand).addTextDisplayComponents(text("### ⚔️ <@" + userId + "> contra " + title));
    if (image) built.addMediaGalleryComponents(gallery({ url: image.url, description: challenge }));
    const speech = log.filter((line) => line.startsWith("*“")).join("\n");
    built.addSeparatorComponents(separator()).addTextDisplayComponents(text(speech || null, withTrainerEmojis(container, (npc.meta.trainer2 ? "**" + npc.meta.name + "** e **" + npc.meta.trainer2.name + "** " : "**" + title + "** ") + challenge.slice(title.length + 1), npcTrainerEmojis(npc.meta))));
    built.addActionRowComponents(row(button(userId, "Continuar", ["go"], ButtonStyle.Primary).setEmoji("▶️")));
    return v2(built, image ? [image.file] : []);
  };
  const stillCard = card(png ? attachment(png, "batalha.png") : undefined);
  if (!gif || !ending) return stillCard;
  const animated = card(attachment(gif, "batalha.gif"));
  replays.set(userId, { animated, still: stillCard, durationMs: ending.durationMs, bytes: gif.length, version });
  return animated;
}

/** Cena dupla contra treinador: os dois Pokémon de cada lado; desmaiados somem como no jogo. */
function renderNpcDoubleScene(container: Container, options: BattleCardOptions, npc: NpcCardInfo, double: NpcDoubleInfo, textbox: ReturnType<typeof sceneTextbox>, intro?: { playerTrainer: string; partnerTrainer?: PartnerTrainer }): Promise<Buffer> {
  return renderDoubleBattleScene(npcDoubleScene(container, options, npc, double, textbox, intro), { scale: 3 });
}

function npcDoubleScene(container: Container, options: BattleCardOptions, npc: NpcCardInfo, double: NpcDoubleInfo, textbox: ReturnType<typeof sceneTextbox>, intro?: { playerTrainer: string; partnerTrainer?: PartnerTrainer }): DoubleBattleScene {
  const tv = double.view;
  const moves = textbox.mode === "moves" && double.acting ? { mode: "moves" as const, position: double.acting, cursor: textbox.cursor ?? 0 } : (textbox as SceneTextbox);
  const scene = doubleSceneFromTrainerView(tv, {
    versionGroup: options.versionGroup,
    environment: npc.meta.background,
    data: { move: (query) => container.gameData.move(query) },
    active: tv.awaiting === "action" ? double.acting : null,
    textbox: moves,
  });
  const defeated = tv.awaiting === "finished" && npc.victory === true;
  const mons = intro ? {} : Object.fromEntries(Object.entries(scene.mons).map(([position, mon]) => [position, mon && mon.hp > 0 ? mon : null]));
  return {
    ...scene,
    mons,
    ...(intro ? { ...intro, partyStatus: { player: npc.playerBalls.map(partyBallStatus), foe: npc.foeBalls.map(partyBallStatus) } } : {}),
    // na derrota volta um por vez (BattleScript_LocalBattleWonLoseTexts); o último a falar fica
    foeTrainers: intro ? foeFronts(npc.meta) : defeated ? foeFronts(npc.meta).slice(-1).map((trainer) => ({ ...trainer, defeated: true })) : null,
  };
}

/** Cena contra treinador: sem bola de capturado; o treinador volta ao campo depois da vitória. */
function npcScene(container: Container, view: BattleView, options: BattleCardOptions, npc: NpcCardInfo, textbox: ReturnType<typeof sceneTextbox>): BattleScene | DoubleBattleScene {
  if (npc.double) return npcDoubleScene(container, options, npc, npc.double, textbox);
  const scene = battleSceneFromView(view, { versionGroup: options.versionGroup, environment: npc.meta.background, data: container.gameData, wild: false, textbox });
  const defeated = view.awaiting === "finished" && npc.victory === true;
  return {
    ...scene,
    ...(npc.foeAbsent ? { foe: null } : {}),
    ...(npc.playerAbsent ? { player: null } : {}),
    foeTrainer: defeated && npc.meta.pic ? { pic: npc.meta.pic, defeated: true } : null,
    healthboxes: { player: !npc.playerAbsent, foe: !npc.foeAbsent },
  };
}

/** Cena parada da batalha (selvagem ou contra treinador). Pokémon desmaiado não fica em campo, como no jogo. */
function battleScene(container: Container, view: BattleView, options: BattleCardOptions, textbox: ReturnType<typeof sceneTextbox>): BattleScene | DoubleBattleScene {
  const scene = options.npc
    ? npcScene(container, view, options, options.npc, textbox)
    : battleSceneFromView(view, { versionGroup: options.versionGroup, environment: options.background ?? "grass", data: container.gameData, textbox, foeCaught: options.foeCaught, ...(options.trainerBack ? { playerTrainer: options.trainerBack } : {}) });
  if ("mons" in scene) return scene;
  return { ...scene, player: scene.player && scene.player.hp > 0 ? scene.player : null, foe: scene.foe && scene.foe.hp > 0 ? scene.foe : null };
}

/** Pokémon em campo no fim do turno, sem esconder os desmaiados (quem entrou numa troca e caiu no mesmo turno). */
function rosterScene(container: Container, view: BattleView, options: BattleCardOptions): BattleScene | DoubleBattleScene {
  const npc = options.npc;
  if (npc?.double) return doubleSceneFromTrainerView(npc.double.view, { versionGroup: options.versionGroup, environment: npc.meta.background, data: container.gameData });
  return battleSceneFromView(view, { versionGroup: options.versionGroup, environment: npc?.meta.background ?? options.background ?? "grass", data: container.gameData, wild: !npc, ...(options.trainerBack ? { playerTrainer: options.trainerBack } : {}) });
}

/** GIF do turno: a cena do começo, tudo o que aconteceu animado e a cena final (a mesma da imagem parada). */
async function turnGif(container: Container, final: BattleView, options: BattleCardOptions, after: BattleScene | DoubleBattleScene): Promise<Buffer | undefined> {
  const turn = options.turn;
  if (!turn?.events.length) return undefined;
  const sceneOff = options.sceneOff ? { sceneOff: true } : {};
  const empty = { mode: "empty" } as const;
  const roster = rosterScene(container, final, options);
  if (isNpcState(turn.before)) {
    const battle = restoreNpc(container, turn.before);
    const { view, info } = npcBattleView(battle, turn.before);
    const before = npcScene(container, view, options, { ...info, ...(info.double ? { double: { ...info.double, acting: null } } : {}) }, empty);
    return renderTurnAnimation({ container, before, after, roster, events: turn.events, context: npcTextContext(battle.view(), info.meta, !!turn.intro), intro: turn.intro, ...sceneOff });
  }
  const view = WildBattle.restore(container.gameData, turn.before).view();
  return renderTurnAnimation({ container, before: battleScene(container, view, options, empty), after, roster, events: turn.events, context: context(view), intro: turn.intro, ...sceneOff });
}

export function itemMenu(item: string, view: BattleView): BattleMenu | null {
  const kind = itemKind(item);
  if (kind === "party") return itemNeedsMove(item) ? { kind: "item-move", item, partyIndex: view.player.partyIndex } : { kind: "item-target", item };
  return null;
}

export async function battleAction(container: Container, userId: string, command: BattleCommand): Promise<V2Payload | undefined> {
  const row = await container.battles.get(userId);
  if (!row) return undefined;
  if (isNpcState(row.state)) return npcBattleAction(container, row, command);
  if (command.kind === "noshift" || command.kind === "target" || command.kind === "undo" || command.kind === "watch") return undefined;
  const closed = await closeIfRaidOver(container, row);
  if (closed) return closed;
  const battle = WildBattle.restore(container.gameData, row.state);
  // raid: daqui até noteRaidTurn não pode ter nenhuma espera (o turno de outro jogador entraria no meio)
  const raid = battle.raid && !battle.outcome ? liveRaid(battle.raid.id) : undefined;
  const news = raid ? raidNews(raid, userId) : [];
  if (raid) syncRaidBattle(raid, userId, battle);
  const opening = raid ? battle.serialize() : row.state;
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
      case "safari":
        result = battle.submit({ type: "safari", action: command.action });
        break;
      case "pokeblock":
        result = battle.submit({ type: "safari", action: "pokeblock", index: command.index });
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
  const events = [...result.events];
  for (let guard = 0; guard < 5 && !result.outcome && battle.awaiting === "action" && lockedMoveOf(JSON.parse(battle.serialize()) as BattleState, "player"); guard++) {
    const view = result.view;
    result = battle.submit({ type: "move", moveIndex: 0 });
    turn.push(...battleLines(container, result.events, context(view)));
    events.push(...result.events);
  }
  if (raid) noteRaidTurn(raid, userId, battle, result.outcome, foughtIds(row, battle));
  // depois da troca obrigatória ou do golpe novo, só o que aconteceu agora (o turno anterior já foi mostrado)
  const log = turn.length ? [...news, ...turn] : row.log;
  const played = { turn: { before: opening, events } };
  if (result.outcome && result.view.awaiting === "finished") {
    const options = await cardOptions(container, userId, battle.serialize(), result.view);
    const final = await finalize(container, row, result.outcome, result.party, result.consumedItems, log, result.view.safari, battle.serialize(), raid && (() => writeRaid(container, raid)));
    if (raid) raidChanged(raid);
    return battleCard(container, userId, result.view, final, { ...options, ...played });
  }
  const state = battle.serialize();
  const save = () => container.battles.save({ ...row, state, log, updatedAt: new Date() });
  const options = await cardOptions(container, userId, state, result.view);
  if (raid?.state === "defeated")
    await atomic(container, async () => {
      await save();
      await writeRaid(container, raid);
    });
  else await save();
  if (raid) {
    void persistRaid(container, raid);
    raidChanged(raid);
  }
  return battleCard(container, userId, result.view, log, { ...options, ...played });
}
