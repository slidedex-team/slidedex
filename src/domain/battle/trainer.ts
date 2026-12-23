import type { SpriteVersionGroup } from "../games.js";
import type { MajorStatus, PokemonInstance } from "../pokemon/types.js";
import { afterActionEffects, battleStartEffects } from "./abilities.js";
import { compareBattlers, endTurnOrder, executeMove, hasUsableMove, noteChosenSlots, pursuitOnSwitchOut, sortTurnOrder } from "./actions.js";
import { adoptSleepTurns, battleMoves, positionOf } from "./battlemon.js";
import { currentHp, hasType, maxHpOf } from "./combatant.js";
import { BattleCore } from "./core.js";
import { battleData, requireMove, STRUGGLE, type BattleDataSource } from "./data.js";
import { beginTurn } from "./effects/copy.js";
import {
  clearFuryCutterDestinyBondGrudge,
  clearRageStatuses,
  encoredSlotOf,
  isRooted,
  lockedAction,
  runDecidedLateEndTurn,
  runLateEndTurn,
  selectionBlock,
} from "./effects/multiturn.js";
import { runEndTurn } from "./end-turn.js";
import { BattleError } from "./engine.js";
import { choiceAllowsAnyMove, choiceLockedMove } from "./held-items.js";
import { itemHasEffect, itemKind, itemNeedsMove, useItemEffect, usePokeFlute } from "./items.js";
import { randomSeed } from "./rng.js";
import {
  BATTLER_IDS,
  freshSide,
  freshVolatile,
  openingSleepTurns,
  sideOf,
  type BattleFormat,
  type QueuedAction,
  type TrainerBattleOutcome,
  type TrainerBattleRules,
  type NpcBattleResult,
  type TrainerBattleState,
  type TrainerSlotState,
} from "./state.js";
import { activePartyIndexes, clearFaintedReferences, switchBattler } from "./switching.js";
import type { PyramidRules } from "./state.js";
import type { BattleEnvironment, BattlerId, BattlerViewOf, BattleView, FieldEvent, Side } from "./types.js";
import { battlerView, displayName } from "./view.js";

const MAX_AUTO_TURNS = 20;

export interface TrainerInput {
  /** Identificador do controlador (ex.: id do usuário no Discord). */
  id: string;
  name?: string;
  party: PokemonInstance[];
  /** Só usada com rules.bagItems. */
  bag?: Record<string, number>;
}

export interface TrainerBattleInput {
  /** "double": 1 treinador por lado controlando 2 posições; "multi": 2 treinadores por lado, 1 posição cada. */
  format: BattleFormat;
  /** Treinadores do lado "player" (posições player/player2); na multi o primeiro fica em "player". */
  player: TrainerInput[];
  /** Treinadores do lado "foe" (posições foe/foe2); na multi o primeiro fica em "foe". */
  foe: TrainerInput[];
  versionGroup: SpriteVersionGroup;
  environment: BattleEnvironment;
  seed?: number;
  rules?: Partial<TrainerBattleRules>;
}

export type TrainerBattleAction =
  | { type: "move"; moveIndex: number; target?: BattlerId }
  | { type: "switch"; partyIndex: number }
  | { type: "item"; item: string; partyIndex?: number; moveIndex?: number }
  | { type: "forfeit" };

export interface MoveOption {
  moveIndex: number;
  move: string;
  pp: number;
  maxPp: number;
  usable: boolean;
  /** MOVE_TARGET do golpe (SELECTED, BOTH, FOES_AND_ALLY, USER, RANDOM, DEPENDS, OPPONENTS_FIELD). */
  targetKind: string;
  /** Alvos que podem ser escolhidos (só MOVE_TARGET_SELECTED; vazio = o motor decide). */
  targets: BattlerId[];
}

/** O que uma posição precisa escolher agora. */
export interface BattleRequest {
  position: BattlerId;
  trainer: string;
  kind: "action" | "switch";
  moves: MoveOption[];
  /** Índices da equipe que podem entrar. */
  switchTo: number[];
  /** Falso quando preso (Shadow Tag, Arena Trap, Magnet Pull, Wrap, Mean Look, Ingrain). */
  canSwitch: boolean;
}

export interface PartyMemberView {
  partyIndex: number;
  species?: number;
  name?: string;
  level?: number;
  hp?: number;
  maxHp?: number;
  status: MajorStatus | null;
  active: boolean;
  fainted: boolean;
}

export interface TrainerView {
  id: string;
  name: string;
  side: Side;
  positions: BattlerId[];
  remaining: number;
  party: PartyMemberView[];
  bag?: Record<string, number>;
}

export type PositionView = BattlerViewOf<BattlerId> & { trainer: string };

export interface TrainerBattleView {
  turn: number;
  format: BattleFormat;
  awaiting: TrainerBattleState["awaiting"];
  weather: BattleView["weather"];
  /** null = posição vazia. */
  positions: Record<BattlerId, PositionView | null>;
  sides: Record<Side, { reflect: number; lightScreen: number; mist: number; safeguard: number; spikes: number }>;
  trainers: TrainerView[];
  requests: BattleRequest[];
  outcome: TrainerBattleOutcome | null;
  /** Só na batalha contra treinador NPC. */
  npc?: NpcViewInfo;
}

/** Estado visível da batalha contra treinador NPC. */
export interface NpcViewInfo {
  /** Id do treinador NPC em trainers. */
  trainer: string;
  /** Segundo treinador (Emerald, BATTLE_TYPE_TWO_OPPONENTS) e parceiro do jogador (BATTLE_TYPE_INGAME_PARTNER). */
  trainer2?: string;
  partner?: string;
  /** awaiting "shift": o NPC vai mandar este Pokémon; o jogador pode trocar antes (STRINGID_ENEMYABOUTTOSWITCHPKMN). */
  shift: { position: BattlerId; partyIndex: number; name: string; switchTo: number[] } | null;
  /** awaiting "move-learn": golpe que um Pokémon do jogador quer aprender. */
  pendingMove: { partyIndex: number; move: string; known: string[] } | null;
  result: NpcBattleResult | null;
  pyramid?: PyramidRules;
}

export interface TrainerTurnResult {
  events: FieldEvent[];
  view: TrainerBattleView;
  requests: BattleRequest[];
  outcome?: TrainerBattleOutcome;
}

export interface TrainerBattleStart {
  battle: TrainerBattle;
  result: TrainerTurnResult;
}

/**
 * Batalha dupla entre treinadores (link battle da Gen 3): 4 posições, cada uma controlada por um treinador.
 * Sem EXP, dinheiro, captura ou fuga; "forfeit" encerra como derrota do lado (B_OUTCOME_LINK_BATTLE_RAN).
 */
export class TrainerBattle {
  protected readonly data: BattleDataSource;

  protected constructor(
    data: BattleDataSource,
    protected readonly state: TrainerBattleState,
  ) {
    this.data = battleData(data, state.versionGroup);
  }

  static start(data: BattleDataSource, input: TrainerBattleInput): TrainerBattleStart {
    const battle = new TrainerBattle(data, createTrainerState(data, input));
    return { battle, result: battle.begin() };
  }

  static restore(data: BattleDataSource, serialized: string): TrainerBattle {
    const state = JSON.parse(serialized) as TrainerBattleState;
    if (state.version !== 1) throw new BattleError(`Versão de batalha não suportada: ${String(state.version)}`);
    if (state.kind !== "trainer") throw new BattleError("O estado salvo não é de uma batalha entre treinadores.");
    if (state.npc) throw new BattleError("O estado salvo é de uma batalha contra treinador NPC: use NpcBattle.restore.");
    adoptSleepTurns(state);
    return new TrainerBattle(data, state);
  }

  serialize(): string {
    return JSON.stringify(this.state);
  }

  get awaiting(): TrainerBattleState["awaiting"] {
    return this.state.awaiting;
  }

  get outcome(): TrainerBattleOutcome | null {
    return this.state.outcome;
  }

  get format(): BattleFormat {
    return this.state.format;
  }

  /** Equipes atuais (cópias), na ordem dos treinadores da entrada. */
  parties(): Record<string, PokemonInstance[]> {
    return Object.fromEntries(this.state.trainers.map((trainer) => [trainer.id, structuredClone(trainer.party)]));
  }

  /** Dono de cada posição. */
  controllerOf(position: BattlerId): string {
    return this.state.trainers[this.state.owners[position]]!.id;
  }

  /** Pedidos pendentes (opcionalmente só os de um treinador). */
  requests(trainerId?: string): BattleRequest[] {
    const core = this.core();
    const all = this.pendingRequests(core);
    return trainerId === undefined ? all : all.filter((request) => request.trainer === trainerId);
  }

  /** Visão da batalha; com perspective (id do treinador) esconde golpes e equipe dos oponentes. */
  view(perspective?: string): TrainerBattleView {
    return this.buildView(this.core(), perspective);
  }

  /** Escolhe a ação de uma posição; o turno roda quando todas as posições tiverem escolhido. */
  submit(position: BattlerId, action: TrainerBattleAction, trainerId?: string): TrainerTurnResult {
    this.expect("action");
    const core = this.core();
    const request = this.pendingRequests(core).find((entry) => entry.position === position);
    if (!request) throw new BattleError(`A posição ${position} não precisa escolher uma ação agora.`);
    this.checkOwner(position, trainerId);
    const queued = this.validate(core, position, action);
    if (!queued) return this.result(core);
    this.state.choices[position] = queued;
    if (this.allChosen(core)) this.runTurns(core);
    return this.result(core);
  }

  /** Desfaz a escolha de uma posição enquanto o turno ainda não começou. */
  cancel(position: BattlerId, trainerId?: string): TrainerTurnResult {
    this.expect("action");
    this.checkOwner(position, trainerId);
    delete this.state.choices[position];
    return this.result(this.core());
  }

  /** Escolhe quem entra numa posição que pediu troca (desmaio ou Baton Pass). */
  chooseSwitch(position: BattlerId, partyIndex: number, trainerId?: string): TrainerTurnResult {
    this.expect("switch");
    const state = this.state;
    if (!state.switchRequests.includes(position) || state.switchChoices[position] !== undefined) {
      throw new BattleError(`A posição ${position} não precisa trocar agora.`);
    }
    this.checkOwner(position, trainerId);
    const core = this.core();
    const party = core.party(position);
    const instance = party[partyIndex];
    if (!instance) throw new BattleError(`Não há Pokémon no índice ${partyIndex} da equipe.`);
    if (currentHp(this.data, instance) === 0) return this.refuse(core, "pokemon-fainted", { partyIndex, side: position });
    if (this.unavailableForSwitch(position).includes(partyIndex)) return this.refuse(core, "already-in-battle", { partyIndex, side: position });
    state.switchChoices[position] = partyIndex;
    if (state.switchRequests.every((battler) => state.switchChoices[battler] !== undefined)) {
      this.performSwitches(core);
      this.continueTurn(core);
      this.runTurns(core, false);
    }
    return this.result(core);
  }

  /** Desistência imediata (fora da ordem do turno): o lado do treinador perde. */
  forfeit(trainerId: string): TrainerTurnResult {
    if (this.state.outcome) throw new BattleError("A batalha já terminou.");
    const trainer = this.state.trainers.find((entry) => entry.id === trainerId);
    if (!trainer) throw new BattleError(`O treinador ${trainerId} não está nesta batalha.`);
    const core = this.core();
    core.emit({ type: "forfeit", side: trainer.side, trainer: trainer.id });
    this.finish({ type: "won", winner: trainer.side === "player" ? "foe" : "player", reason: "forfeit", forfeitedBy: [trainer.id] });
    return this.result(core);
  }

  // -------------------------------------------------------------------------

  protected begin(): TrainerTurnResult {
    const core = this.core();
    const state = this.state;
    this.announce(core);
    for (const battler of this.openingOrder()) {
      const position = state.positions[battler];
      if (!position) continue;
      core.emit({ type: "send-out", side: battler, partyIndex: position.partyIndex, name: displayName(this.data, core.instance(battler)) });
    }
    for (const trainer of state.trainers) {
      trainer.party.forEach((instance, index) => {
        trainer.sleepTurns[index] = openingSleepTurns(instance, () => core.random());
      });
    }
    state.randomTurnNumber = core.random();
    const order = core.battlers();
    for (let i = 0; i < order.length - 1; i++) {
      for (let j = i + 1; j < order.length; j++) {
        if (compareBattlers(core, order[i]!, order[j]!, state.randomTurnNumber, 0, 0)) [order[i], order[j]] = [order[j]!, order[i]!];
      }
    }
    battleStartEffects(core, order);
    this.beforeFirstTurn(core);
    state.randomTurnNumber = core.random();
    state.started = true;
    this.runTurns(core, false);
    return this.result(core);
  }

  /** Ordem em que os Pokémon são mandados na abertura. */
  protected openingOrder(): readonly BattlerId[] {
    return ["foe", "foe2", "player", "player2"];
  }

  /** Mensagem de abertura (antes dos envios). */
  protected announce(core: BattleCore): void {
    const state = this.state;
    core.message("trainer-battle-start", {
      format: state.format,
      player: state.trainers.filter((trainer) => trainer.side === "player").map((trainer) => trainer.name).join(" & "),
      foe: state.trainers.filter((trainer) => trainer.side === "foe").map((trainer) => trainer.name).join(" & "),
    });
  }

  /** Última etapa do HandleWishPerishSongOnTurnEnd; true = a batalha parou para uma troca ou acabou. */
  protected lateEndTurnPassed(_core: BattleCore): boolean {
    return false;
  }

  /** Fim de TryDoEventsBeforeFirstTurn (depois das habilidades de entrada). */
  protected beforeFirstTurn(_core: BattleCore): void {}

  protected core(): BattleCore {
    const core = new BattleCore(this.data, this.state);
    for (const battler of core.battlers()) if (core.isFainted(battler)) core.fainted.add(battler);
    return core;
  }

  protected expect(awaiting: TrainerBattleState["awaiting"]): void {
    if (!this.state.started) throw new BattleError("A batalha ainda não começou.");
    if (this.state.awaiting !== awaiting) {
      throw new BattleError(`A batalha está esperando "${this.state.awaiting}", não "${awaiting}".`);
    }
  }

  protected checkOwner(position: BattlerId, trainerId: string | undefined): void {
    if (trainerId !== undefined && this.controllerOf(position) !== trainerId) {
      throw new BattleError(`A posição ${position} não é do treinador ${trainerId}.`);
    }
  }

  protected refuse(core: BattleCore, key: string, params?: Record<string, string | number>): TrainerTurnResult {
    core.message(key, params);
    return this.result(core);
  }

  protected result(core: BattleCore): TrainerTurnResult {
    const view = this.buildView(core);
    const result: TrainerTurnResult = { events: core.events, view, requests: view.requests };
    if (this.state.outcome) result.outcome = structuredClone(this.state.outcome);
    return result;
  }

  // -------------------------------------------------------------------------
  // Pedidos e validação

  protected pendingRequests(core: BattleCore): BattleRequest[] {
    const state = this.state;
    if (state.awaiting === "finished") return [];
    if (state.awaiting === "switch") {
      return state.switchRequests
        .filter((battler) => state.switchChoices[battler] === undefined)
        .map((battler) => ({
          position: battler,
          trainer: this.controllerOf(battler),
          kind: "switch" as const,
          moves: [],
          switchTo: this.switchCandidates(battler),
          canSwitch: true,
        }));
    }
    return core
      .battlers()
      .filter((battler) => core.hp(battler) > 0 && state.choices[battler] === undefined && !lockedAction(core, battler))
      .map((battler) => ({
        position: battler,
        trainer: this.controllerOf(battler),
        kind: "action" as const,
        moves: this.moveOptions(core, battler),
        switchTo: this.switchCandidates(battler),
        canSwitch: this.switchTrap(core, battler) === null,
      }));
  }

  protected moveOptions(core: BattleCore, battler: BattlerId): MoveOption[] {
    return battleMoves(this.data, this.state, battler).map((slot, moveIndex) => {
      const move = this.data.move(slot.move);
      const targetKind = move?.target ?? "SELECTED";
      return {
        moveIndex,
        move: slot.move,
        pp: slot.pp,
        maxPp: slot.maxPp,
        usable: slot.pp > 0 && selectionBlock(this.data, this.state, battler, moveIndex) === null && !choiceLockedMove(core, battler, slot.move),
        targetKind,
        targets: targetKind === "SELECTED" ? this.selectableTargets(core, battler) : [],
      };
    });
  }

  /** Alvos de MOVE_TARGET_SELECTED: oponentes presentes e o parceiro. */
  protected selectableTargets(core: BattleCore, battler: BattlerId): BattlerId[] {
    const foes = core.foesOf(battler);
    const ally = core.allyOf(battler);
    return ally ? [...foes, ally] : foes;
  }

  /** Índices em campo do dono (e já escolhidos para entrar) não podem ser escolhidos. */
  protected unavailableForSwitch(battler: BattlerId): number[] {
    const state = this.state;
    const owner = state.owners[battler];
    const taken = activePartyIndexes(state, battler);
    for (const [position, choice] of Object.entries(state.choices) as [BattlerId, QueuedAction][]) {
      if (position !== battler && state.owners[position] === owner && choice.kind === "switch") taken.push(choice.partyIndex);
    }
    for (const [position, index] of Object.entries(state.switchChoices) as [BattlerId, number][]) {
      if (position !== battler && state.owners[position] === owner) taken.push(index);
    }
    return taken;
  }

  protected switchCandidates(battler: BattlerId): number[] {
    const party = this.state.trainers[this.state.owners[battler]]!.party;
    const taken = this.unavailableForSwitch(battler);
    return party.map((_, index) => index).filter((index) => !taken.includes(index) && currentHp(this.data, party[index]!) > 0);
  }

  protected allChosen(core: BattleCore): boolean {
    return core.battlers().every((battler) => core.hp(battler) === 0 || this.state.choices[battler] !== undefined || lockedAction(core, battler) !== null);
  }

  protected validate(core: BattleCore, side: BattlerId, action: TrainerBattleAction): QueuedAction | null {
    const state = this.state;
    switch (action.type) {
      case "move": {
        const slot = battleMoves(this.data, state, side)[action.moveIndex];
        if (!slot) throw new BattleError(`Golpe ${action.moveIndex} não existe.`);
        if (!choiceAllowsAnyMove(core, side)) return { side, kind: "move", slot: null, move: STRUGGLE, target: null };
        const choiced = choiceLockedMove(core, side, slot.move);
        if (choiced) {
          core.message("choice-locked", { side, item: core.instance(side).heldItem ?? "choice-band", move: choiced });
          return null;
        }
        if (!hasUsableMove(core, side)) return { side, kind: "move", slot: null, move: STRUGGLE, target: null };
        const encored = encoredSlotOf(this.data, state, side);
        if (encored !== null) {
          return { side, kind: "move", slot: encored, move: battleMoves(this.data, state, side)[encored]!.move, target: null };
        }
        const blocked = selectionBlock(this.data, state, side, action.moveIndex);
        if (blocked) {
          core.message(blocked.key, blocked.params);
          return null;
        }
        if (slot.pp === 0) {
          core.message("no-pp-left", { side, move: slot.move });
          return null;
        }
        const move = requireMove(this.data, slot.move);
        let target: BattlerId | null = null;
        if (action.target !== undefined && move.target === "SELECTED") {
          if (!this.selectableTargets(core, side).includes(action.target)) {
            throw new BattleError(`${action.target} não é um alvo válido para ${slot.move}.`);
          }
          target = action.target;
        }
        return { side, kind: "move", slot: action.moveIndex, move: slot.move, target };
      }
      case "switch": {
        const party = core.party(side);
        const target = party[action.partyIndex];
        if (!target) throw new BattleError(`Não há Pokémon no índice ${action.partyIndex} da equipe.`);
        if (this.unavailableForSwitch(side).includes(action.partyIndex)) {
          core.message("already-in-battle", { side, partyIndex: action.partyIndex });
          return null;
        }
        if (currentHp(this.data, target) === 0) {
          core.message("pokemon-fainted", { side, partyIndex: action.partyIndex });
          return null;
        }
        const trap = this.switchTrap(core, side);
        if (trap) {
          if (trap.ability) core.emit({ type: "ability", side: trap.by, ability: trap.ability, message: "prevents-switching" });
          core.message("cant-switch", { side });
          return null;
        }
        return { side, kind: "switch", partyIndex: action.partyIndex };
      }
      case "item":
        return this.validateItem(core, side, action);
      case "forfeit":
        return { side, kind: "run" };
    }
  }

  protected validateItem(core: BattleCore, side: BattlerId, action: Extract<TrainerBattleAction, { type: "item" }>): QueuedAction | null {
    const state = this.state;
    if (!state.rules.bagItems) {
      core.message("items-not-allowed", { side });
      return null;
    }
    const trainer = state.trainers[state.owners[side]]!;
    const pending = Object.values(state.choices).filter((choice) => choice?.kind === "item" && choice.item === action.item && state.owners[choice.side] === state.owners[side]).length;
    if ((trainer.bag[action.item] ?? 0) - pending < 1) {
      core.message("no-item", { side, item: action.item });
      return null;
    }
    const kind = itemKind(action.item);
    if (kind === "unusable" || kind === "ball" || kind === "escape") {
      core.message("item-not-usable", { side, item: action.item });
      return null;
    }
    if (kind === "flute") return { side, kind: "item", item: action.item, partyIndex: null, moveIndex: null };
    const partyIndex = kind === "battler" ? core.partyIndex(side) : (action.partyIndex ?? core.partyIndex(side));
    const instance = trainer.party[partyIndex];
    if (!instance) throw new BattleError(`Não há Pokémon no índice ${partyIndex} da equipe.`);
    let moveIndex: number | null = null;
    if (itemNeedsMove(action.item)) {
      if (action.moveIndex === undefined || !instance.moves[action.moveIndex]) {
        throw new BattleError(`O item "${action.item}" precisa de um golpe válido.`);
      }
      moveIndex = action.moveIndex;
    }
    if (!itemHasEffect(core, action.item, { partyIndex, moveIndex, user: side })) {
      core.message("item-no-effect", { side, item: action.item });
      return null;
    }
    return { side, kind: "item", item: action.item, partyIndex, moveIndex };
  }

  /**
   * HandleTurnActionSelectionState, B_ACTION_SWITCH: preso (Wrap, Mean Look, Ingrain) vem antes das habilidades;
   * Shadow Tag e Arena Trap olham os oponentes, Magnet Pull (ABILITYEFFECT_CHECK_FIELD_EXCEPT_BATTLER) também o parceiro.
   */
  protected switchTrap(core: BattleCore, side: BattlerId): { ability?: string; by: BattlerId } | null {
    const mon = core.combatant(side);
    if (mon.volatile.wrap || mon.volatile.trappedBy || isRooted(this.state, side)) return { by: side };
    const foes = core.foesOf(side).filter((foe) => core.combatant(foe).hp !== 0);
    const withAbility = (battlers: readonly BattlerId[], ability: string) => battlers.filter((battler) => core.combatant(battler).ability === ability);
    const shadowTag = withAbility(foes, "shadow-tag").at(-1);
    if (shadowTag) return { ability: "shadow-tag", by: shadowTag };
    const arenaTrap = withAbility(foes, "arena-trap").at(-1);
    if (arenaTrap && mon.ability !== "levitate" && !hasType(mon, "flying")) return { ability: "arena-trap", by: arenaTrap };
    if (!hasType(mon, "steel")) return null;
    const ally = core.allyOf(side);
    const allies = ally && core.combatant(ally).hp !== 0 ? [ally] : [];
    const magnetPull = withAbility(foes, "magnet-pull")[0] ?? withAbility(allies, "magnet-pull")[0];
    return magnetPull ? { ability: "magnet-pull", by: magnetPull } : null;
  }

  // -------------------------------------------------------------------------
  // Turno

  /** Roda o turno pronto e os seguintes enquanto ninguém precisar escolher (todos travados). */
  protected runTurns(core: BattleCore, runCurrent = true): void {
    let started = 0;
    if (runCurrent && this.state.awaiting === "action" && this.allChosen(core)) {
      this.runTurn(core);
      started++;
    }
    while (started < MAX_AUTO_TURNS && this.state.awaiting === "action" && this.runsAlone(core)) {
      this.runTurn(core);
      started++;
    }
  }

  protected runsAlone(core: BattleCore): boolean {
    return this.pendingRequests(core).length === 0 && this.allChosen(core);
  }

  protected runTurn(core: BattleCore): void {
    const state = this.state;
    const actions: QueuedAction[] = [];
    const occupants: Partial<Record<BattlerId, string>> = {};
    for (const battler of core.battlers()) {
      const position = positionOf(state, battler);
      occupants[battler] = `${position.trainer}:${position.partyIndex}`;
      if (core.hp(battler) === 0) continue;
      const locked = lockedAction(core, battler);
      const action = locked ? { ...locked, target: state.volatile[battler].moveTarget ?? null } : state.choices[battler];
      if (action) actions.push(action);
    }
    const order = sortTurnOrder(core, actions, state.randomTurnNumber);
    noteChosenSlots(core, order);
    state.choices = {};
    state.progress = { actions: order, next: 0, phase: "actions", occupants };
    beginTurn(core);
    clearRageStatuses(core, order);
    this.continueTurn(core);
  }

  protected continueTurn(core: BattleCore): void {
    const state = this.state;
    const progress = state.progress;
    if (!progress) return;
    core.turnOrder = progress.actions.map((action) => action.side);

    while (progress.phase === "actions" && progress.next < progress.actions.length) {
      const index = progress.next++;
      const action = progress.actions[index]!;
      core.currentAction = index;
      if (action.skipped || !core.isPresent(action.side) || core.isFainted(action.side)) continue;
      const position = positionOf(state, action.side);
      if (progress.occupants && progress.occupants[action.side] !== `${position.trainer}:${position.partyIndex}`) continue;
      this.beforeAction(core, action);
      this.runAction(core, action);
      if (state.outcome) return;
      afterActionEffects(core);
      if (this.handleFaints(core)) return;
      if (state.batonPass && this.requestBatonPass(core, state.batonPass.battler ?? "player")) return;
      if (state.awaiting === "move-learn") return;
    }

    if (progress.phase === "actions") {
      this.beforeEndTurn(core);
      progress.phase = "end-turn";
      runEndTurn(core, endTurnOrder(core, progress.actions));
      progress.phase = "cleanup";
    }

    if (this.handleFaints(core)) return;
    if (runLateEndTurn(core, () => this.handleFaints(core))) return;
    if (this.lateEndTurnPassed(core)) return;
    for (const battler of BATTLER_IDS) {
      const volatile = state.volatile[battler];
      volatile.flinched = false;
      volatile.protected = false;
      volatile.endured = false;
      volatile.helpingHand = false;
      if (volatile.firstTurn > 0) volatile.firstTurn--;
    }
    state.sides.player.followMe = null;
    state.sides.foe.followMe = null;
    this.onTurnPassed(core);
    state.turn++;
    state.progress = null;
    state.awaiting = "action";
    state.randomTurnNumber = core.random();
  }

  /** Baton Pass: pede o substituto de quem passou. true = esperar a escolha. */
  protected requestBatonPass(_core: BattleCore, passer: BattlerId): boolean {
    const state = this.state;
    state.switchRequests = [passer];
    state.switchChoices = {};
    state.awaiting = "switch";
    return true;
  }

  /** Antes de cada ação do turno (HandleAction_*). */
  protected beforeAction(_core: BattleCore, _action: QueuedAction): void {}

  /** Depois da última ação, antes do fim de turno. */
  protected beforeEndTurn(_core: BattleCore): void {}

  /** BattleTurnPassed: o turno acabou. */
  protected onTurnPassed(_core: BattleCore): void {}

  protected runAction(core: BattleCore, action: QueuedAction): void {
    switch (action.kind) {
      case "move":
        executeMove(core, action.side, { slot: action.slot, move: requireMove(this.data, action.move) }, action.target ?? null);
        return;
      case "switch":
      {
        const pursuit = pursuitOnSwitchOut(core, action.side);
        if (pursuit.fainted) this.faintedBeforeSwitch(core, action.side);
        switchBattler(core, action.side, action.partyIndex, { voluntary: true, ...(pursuit.announced ? { announced: true } : {}) });
        return;
      }
      case "item":
        this.useItem(core, action);
        return;
      case "run":
        this.forfeitByAction(core);
        return;
    }
  }

  /** BattleScript_PursuitDmgOnSwitchOut: getexp de quem desmaiou com o Pursuit antes de sair. */
  protected faintedBeforeSwitch(_core: BattleCore, _battler: BattlerId): void {}

  /** HandleAction_Run em link battle: cada lado que escolheu fugir perde; os dois = empate. */
  protected forfeitByAction(core: BattleCore): void {
    const state = this.state;
    const runners = state.progress!.actions.filter((action) => action.kind === "run");
    const sides = new Set<Side>();
    const trainers: string[] = [];
    for (const runner of runners) {
      const trainer = this.controllerOf(runner.side);
      sides.add(sideOf(runner.side));
      if (!trainers.includes(trainer)) {
        trainers.push(trainer);
        core.emit({ type: "forfeit", side: sideOf(runner.side), trainer });
      }
    }
    if (sides.size === 2) this.finish({ type: "draw", reason: "forfeit", forfeitedBy: trainers });
    else this.finish({ type: "won", winner: sides.has("player") ? "foe" : "player", reason: "forfeit", forfeitedBy: trainers });
  }

  protected useItem(core: BattleCore, action: Extract<QueuedAction, { kind: "item" }>): void {
    if (itemKind(action.item) === "flute") {
      clearFuryCutterDestinyBondGrudge(core, action.side);
      usePokeFlute(core);
      return;
    }
    const trainer = this.state.trainers[this.state.owners[action.side]]!;
    const remaining = (trainer.bag[action.item] ?? 0) - 1;
    if (remaining > 0) trainer.bag[action.item] = remaining;
    else delete trainer.bag[action.item];
    trainer.consumed[action.item] = (trainer.consumed[action.item] ?? 0) + 1;
    clearFuryCutterDestinyBondGrudge(core, action.side);
    core.emit({ type: "item-used", item: action.item, partyIndex: action.partyIndex, side: action.side });
    useItemEffect(core, action.item, { partyIndex: action.partyIndex, moveIndex: action.moveIndex, user: action.side });
  }

  /**
   * HandleFaintedMonActions + checkteamslost: marca os desmaios, decide vitória/derrota/empate e pede substitutos.
   * Quem não tem reserva deixa a posição vazia (gAbsentBattlerFlags) e o parceiro continua.
   */
  protected handleFaints(core: BattleCore): boolean {
    const state = this.state;
    const fainted = core.battlers().filter((battler) => core.hp(battler) === 0);
    if (fainted.length === 0) return false;
    for (const battler of fainted) {
      clearFaintedReferences(core, battler);
      core.checkFaint(battler);
      core.noteFainted(battler);
    }

    const lost = (side: Side) => state.trainers.filter((trainer) => trainer.side === side).every((trainer) => trainer.party.every((instance) => currentHp(this.data, instance) === 0));
    if (lost("player") || lost("foe")) this.finishDecidedTurn(core);
    const playerLost = lost("player");
    const foeLost = lost("foe");
    if (playerLost && foeLost) {
      this.finish({ type: "draw", reason: "knockout" });
      return true;
    }
    if (playerLost || foeLost) {
      this.finish({ type: "won", winner: playerLost ? "foe" : "player", reason: "knockout" });
      return true;
    }

    const requests: BattlerId[] = [];
    for (const battler of fainted) {
      const party = core.party(battler);
      const taken = activePartyIndexes(state, battler);
      const reserves = party.filter((instance, index) => !taken.includes(index) && currentHp(this.data, instance) > 0).length;
      const reserved = requests.filter((other) => state.owners[other] === state.owners[battler]).length;
      if (reserves > reserved) requests.push(battler);
      else {
        state.positions[battler] = null;
        core.fainted.delete(battler);
      }
    }
    if (requests.length === 0) return false;
    state.switchRequests = requests;
    state.switchChoices = {};
    state.awaiting = "switch";
    return true;
  }

  /** BattleTurnPassed: decidida no fim do turno, a batalha ainda passa por Future Sight e Perish Song antes de acabar. */
  protected finishDecidedTurn(core: BattleCore): void {
    if (this.state.progress?.phase === "cleanup") runDecidedLateEndTurn(core);
  }

  protected performSwitches(core: BattleCore): void {
    const state = this.state;
    const requests = [...state.switchRequests];
    const choices = { ...state.switchChoices };
    state.switchRequests = [];
    state.switchChoices = {};
    state.awaiting = "action";
    for (const battler of BATTLER_IDS) {
      if (!requests.includes(battler)) continue;
      const passing = state.batonPass && (state.batonPass.battler ?? "player") === battler;
      switchBattler(core, battler, choices[battler]!, { voluntary: !!passing });
    }
  }

  protected finish(outcome: TrainerBattleOutcome): void {
    const state = this.state;
    state.outcome = outcome;
    state.progress = null;
    state.choices = {};
    state.switchRequests = [];
    state.switchChoices = {};
    state.awaiting = "finished";
  }

  // -------------------------------------------------------------------------
  // Visão

  protected buildView(core: BattleCore, perspective?: string): TrainerBattleView {
    const state = this.state;
    const viewer = perspective === undefined ? null : state.trainers.find((trainer) => trainer.id === perspective) ?? null;
    if (perspective !== undefined && !viewer) throw new BattleError(`O treinador ${perspective} não está nesta batalha.`);
    const hidden = (side: Side) => viewer !== null && viewer.side !== side;
    const positions = {} as Record<BattlerId, PositionView | null>;
    for (const battler of BATTLER_IDS) {
      if (!state.positions[battler]) {
        positions[battler] = null;
        continue;
      }
      const view: PositionView = { ...battlerView(this.data, state, battler), trainer: this.controllerOf(battler) };
      if (hidden(sideOf(battler))) {
        view.moves = [];
        view.experience = 0;
      }
      positions[battler] = view;
    }
    const sides = {} as TrainerBattleView["sides"];
    for (const side of ["player", "foe"] as const) {
      const conditions = state.sides[side];
      sides[side] = {
        reflect: conditions.reflect,
        lightScreen: conditions.lightScreen,
        mist: conditions.mist,
        safeguard: conditions.safeguard,
        spikes: conditions.spikes ?? 0,
      };
    }
    const requests = this.pendingRequests(core).filter((request) => !viewer || request.trainer === viewer.id);
    return {
      turn: state.turn + 1,
      format: state.format,
      awaiting: state.awaiting,
      weather: state.weather?.kind ?? null,
      positions,
      sides,
      trainers: state.trainers.map((trainer, index) => this.trainerView(trainer, index, hidden(trainer.side), viewer?.id === trainer.id)),
      requests,
      outcome: state.outcome ? structuredClone(state.outcome) : null,
    };
  }

  protected trainerView(trainer: TrainerSlotState, index: number, hidden: boolean, own: boolean): TrainerView {
    const state = this.state;
    const positions = BATTLER_IDS.filter((battler) => state.owners[battler] === index);
    const active = new Set(positions.map((battler) => state.positions[battler]?.partyIndex).filter((value) => value !== undefined));
    const party = trainer.party.map((instance, partyIndex): PartyMemberView => {
      const hp = currentHp(this.data, instance);
      const base = { partyIndex, status: instance.status, active: active.has(partyIndex), fainted: hp === 0 };
      if (hidden) return base;
      return { ...base, species: instance.species, name: displayName(this.data, instance), level: instance.level, hp, maxHp: maxHpOf(this.data, instance) };
    });
    const view: TrainerView = {
      id: trainer.id,
      name: trainer.name,
      side: trainer.side,
      positions,
      remaining: party.filter((member) => !member.fainted).length,
      party,
    };
    if (own && state.rules.bagItems) view.bag = { ...trainer.bag };
    return view;
  }
}

/** twoOpponents: BATTLE_TYPE_TWO_OPPONENTS, a dupla do jogador contra dois treinadores. */
export function createTrainerState(data: BattleDataSource, input: TrainerBattleInput, twoOpponents = false): TrainerBattleState {
  for (const side of ["player", "foe"] as const) {
    const expected = input.format === "multi" || (twoOpponents && side === "foe") ? 2 : 1;
    if (input[side].length !== expected) {
      throw new BattleError(`O formato "${input.format}" precisa de ${expected} treinador(es) no lado ${side}.`);
    }
  }
  const ids = [...input.player, ...input.foe].map((trainer) => trainer.id);
  if (new Set(ids).size !== ids.length) throw new BattleError("Cada treinador precisa de um id diferente.");
  const alive = (instance: PokemonInstance) => currentHp(data, instance) > 0;
  const trainers: TrainerSlotState[] = [];
  const owners = {} as Record<BattlerId, number>;
  const positions = {} as TrainerBattleState["positions"];
  for (const side of ["player", "foe"] as const) {
    const right = side === "player" ? "player2" : "foe2";
    const slots = input[side].map((trainer) => {
      if (trainer.party.length === 0) throw new BattleError(`A equipe de ${trainer.id} está vazia.`);
      if (!trainer.party.some(alive)) throw new BattleError(`Nenhum Pokémon de ${trainer.id} pode lutar.`);
      const party = structuredClone(trainer.party);
      trainers.push({
        id: trainer.id,
        name: trainer.name ?? trainer.id,
        side,
        party,
        sleepTurns: party.map(() => 0),
        bag: { ...(trainer.bag ?? {}) },
        consumed: {},
      });
      return trainers.length - 1;
    });
    const left = slots[0]!;
    const second = slots[1] ?? left;
    owners[side] = left;
    owners[right] = second;
    const leftParty = trainers[left]!.party;
    const leftLead = leftParty.findIndex(alive);
    positions[side] = { trainer: left, partyIndex: leftLead };
    const rightParty = trainers[second]!.party;
    const rightLead = rightParty.findIndex((instance, index) => alive(instance) && (second !== left || index !== leftLead));
    positions[right] = input.format !== "single" && rightLead >= 0 ? { trainer: second, partyIndex: rightLead } : null;
  }
  const volatile = {} as TrainerBattleState["volatile"];
  for (const battler of BATTLER_IDS) {
    volatile[battler] = freshVolatile();
    volatile[battler].firstTurn = 1;
  }
  return {
    version: 1,
    kind: "trainer",
    format: input.format,
    rules: { bagItems: input.rules?.bagItems ?? false },
    rng: (input.seed ?? randomSeed()) >>> 0,
    randomTurnNumber: 0,
    turn: 0,
    started: false,
    progress: null,
    versionGroup: input.versionGroup,
    environment: input.environment,
    trainers,
    owners,
    positions,
    volatile,
    sides: { player: freshSide(), foe: freshSide() },
    weather: null,
    usedHeldItems: {},
    knockedOff: { player: [], foe: [] },
    batonPass: null,
    choices: {},
    switchRequests: [],
    switchChoices: {},
    awaiting: "action",
    outcome: null,
  };
}
