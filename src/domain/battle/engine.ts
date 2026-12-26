import { isHmMove } from "../evolution/moves.js";
import type { PokemonInstance } from "../pokemon/types.js";
import type { Nature } from "../stats.js";
import { chooseWildMove, endTurnOrder, executeMove, forcedWildMove, hasUsableMove, noteChosenSlots, pursuitOnSwitchOut, whoStrikesFirst, type ChosenMove } from "./actions.js";
import { currentHp, hasType, speciesOf } from "./combatant.js";
import { safariCatchFactor } from "../pokemon/catch.js";
import { BattleCore } from "./core.js";
import { battleData, requireMove, STRUGGLE, type BattleDataSource } from "./data.js";
import { awardExperience } from "./experience.js";
import { itemHasEffect, itemKind, itemNeedsMove, throwBall, useItemEffect, usePokeFlute } from "./items.js";
import { randomSeed } from "./rng.js";
import type { RaidFoe, RaidState } from "./raid.js";
import {
  freshSide,
  freshVolatile,
  openingSleepTurns,
  opposite,
  type BattleState,
  type QueuedAction,
} from "./state.js";
import { resultsOf } from "./results.js";
import type { PyramidRules } from "./state.js";
import type { BattleAction, BattleEvent, BattleOutcome, Pokeblock, SafariAction, Side, TurnResult, WildBattleInput } from "./types.js";
import { battlerView, buildView, displayName } from "./view.js";
import { adoptSleepTurns, battleMoves, hasSubstitute } from "./battlemon.js";
import { beginTurn, onSwitchIn } from "./effects/copy.js";
import { spikesOnSwitchIn } from "./effects/spikes.js";
import { runEndTurn } from "./end-turn.js";
import { battleWonRewards } from "./rewards.js";
import { afterActionEffects, battleStartEffects, switchInEffects, switchOutAbilities } from "./abilities.js";
import { choiceAllowsAnyMove, choiceLockedMove, flavorRelation } from "./held-items.js";
import {
  clearFuryCutterDestinyBondGrudge,
  clearRageStatuses,
  encoredSlotOf,
  isMoveUsable,
  isRooted,
  lockedAction,
  onPlayerSwitchIn,
  runDecidedLateEndTurn,
  runLateEndTurn,
  selectionBlock,
} from "./effects/multiturn.js";

export class BattleError extends Error {
  override name = "BattleError";
}

const SIDES = ["player", "foe"] as const;

/** sGoNearCounterToCatchFactor (pokeemerald battle_util.c:75) */
const GO_NEAR_CATCH_FACTOR = [4, 3, 2, 1] as const;
/** sPkblToEscapeFactor (pokeemerald battle_util.c:52): pelas vezes jogadas e por como ele achou (curioso, adorou, ignorou) */
const POKEBLOCK_ESCAPE_FACTOR = [
  [0, 0, 0],
  [3, 5, 0],
  [2, 3, 0],
  [1, 2, 0],
] as const;

export interface WildBattleStart {
  battle: WildBattle;
  result: TurnResult;
}

export class WildBattle {
  private readonly data: BattleDataSource;

  private constructor(
    data: BattleDataSource,
    private readonly state: BattleState,
  ) {
    this.data = battleData(data, state.versionGroup);
  }

  static start(data: BattleDataSource, input: WildBattleInput): WildBattleStart {
    const battle = new WildBattle(data, createState(data, input));
    return { battle, result: battle.begin() };
  }

  static restore(data: BattleDataSource, serialized: string): WildBattle {
    const state = JSON.parse(serialized) as BattleState;
    if (state.version !== 1) throw new BattleError(`Versão de batalha não suportada: ${String(state.version)}`);
    adoptSleepTurns(state);
    return new WildBattle(data, state);
  }

  serialize(): string {
    return JSON.stringify(this.state);
  }

  view() {
    return buildView(this.data, this.state);
  }

  get awaiting(): BattleState["awaiting"] {
    return this.state.awaiting;
  }

  get outcome(): BattleOutcome | null {
    return this.state.outcome;
  }

  /** Raid do servidor: o id e o HP que este jogador já tirou. */
  get raid(): Readonly<RaidState> | undefined {
    return this.state.raid;
  }

  /** Quem deste jogador já entrou em campo (índices da equipe). */
  get participants(): readonly number[] {
    return this.state.participants;
  }

  /** Como o chefe da raid ficou nesta batalha. */
  raidFoe(): RaidFoe {
    const { wild, raid, sleepTurns } = this.state;
    return { hp: currentHp(this.data, wild), bars: raid?.bars ?? 0, status: wild.status, sleepTurns: wild.status === "sleep" ? sleepTurns.foe : 0 };
  }

  /** Antes de cada turno da raid: o HP, as barras e o status do chefe como as batalhas dos outros deixaram. */
  syncRaid(foe: RaidFoe, dealt: number): void {
    const state = this.state;
    if (!state.raid || state.outcome) return;
    state.raid.bars = foe.bars;
    state.raid.dealt = dealt;
    state.wild.hp = foe.hp;
    if (state.wild.status !== foe.status) state.volatile.foe.toxicCounter = 0;
    state.wild.status = foe.status;
    state.wild.sleepTurns = foe.sleepTurns || null;
    state.sleepTurns.foe = foe.sleepTurns;
    delete state.volatile.foe.partySleepTurns;
  }

  /** O chefe caiu na batalha de outro jogador: esta acaba agora, e quem tirou HP dele ganha a EXP. */
  concludeRaid(dealt: number): TurnResult {
    const core = this.core();
    const state = this.state;
    if (!state.raid || state.outcome) return this.result(core);
    state.raid.bars = 0;
    state.raid.dealt = dealt;
    state.wild.hp = 0;
    core.message("raid-foe-defeated", { side: "foe" });
    core.checkFaint("foe");
    if (dealt > 0) awardExperience(core);
    else core.message("raid-no-share", { side: "foe" });
    this.finish({ type: "foe-fainted" });
    return this.result(core);
  }

  /** O tempo da raid acabou: o chefe vai embora sem dar nada. */
  endRaid(): TurnResult {
    const core = this.core();
    if (!this.state.raid || this.state.outcome) return this.result(core);
    core.message("raid-foe-left", { side: "foe" });
    this.finish({ type: "foe-fled" });
    return this.result(core);
  }

  /** A EXP de quem ajudou e já tinha saído da batalha quando o chefe caiu: vai para quem lutou e está na equipe. */
  static raidReward(data: BattleDataSource, input: WildBattleInput & { raid: RaidState }, participants: number[]): WildBattleStart {
    const battle = new WildBattle(data, createState(data, input));
    battle.state.started = true;
    battle.state.participants = [...participants];
    return { battle, result: battle.concludeRaid(input.raid.dealt) };
  }

  submit(action: BattleAction): TurnResult {
    this.expect("action");
    if (this.state.safari) return this.safariTurn(action);
    const core = this.core();
    const queued = lockedAction(core, "player") ?? this.validate(core, action);
    if (!queued) return this.result(core);
    this.runTurn(core, queued);
    return this.result(core);
  }

  private runTurn(core: BattleCore, queued: QueuedAction): void {
    // AI_Roaming: o cão lendário pode escolher fugir (B_ACTION_RUN), que entra na ordem como um golpe de prioridade 0
    const foe = this.state.roamer || this.state.firstBattle ? scriptedWildChoice(core, this.state.aiAbility) : chooseWildMove(core);
    const foeAction: QueuedAction = foe ? { side: "foe", kind: "move", slot: foe.slot, move: foe.move.name } : { side: "foe", kind: "run" };
    const priorities = {
      player: queued.kind === "move" ? requireMove(this.data, queued.move).priority : 0,
      foe: foe ? foe.move.priority : 0,
    };
    let order: QueuedAction[] = [queued, foeAction];
    if (queued.kind === "move" && whoStrikesFirst(core, this.state.randomTurnNumber, priorities) !== 0) order = [foeAction, queued];
    this.state.progress = { actions: order, next: 0, phase: "actions" };
    noteChosenSlots(core, order);
    beginTurn(core);
    clearRageStatuses(core, order);
    this.continueTurn(core);
  }

  chooseSwitch(partyIndex: number): TurnResult {
    this.expect("switch");
    const instance = this.state.party[partyIndex];
    if (!instance) throw new BattleError(`Não há Pokémon no índice ${partyIndex} da equipe.`);
    const core = this.core();
    if (currentHp(this.data, instance) === 0) return this.refuse(core, "pokemon-fainted", { partyIndex });
    if (this.state.batonPass && partyIndex === this.state.active) return this.refuse(core, "already-in-battle", { partyIndex });
    this.switchIn(core, partyIndex, this.state.batonPass !== null);
    this.continueTurn(core);
    return this.result(core);
  }

  resolveMoveLearn(replaceIndex: number | null): TurnResult {
    this.expect("move-learn");
    const core = this.core();
    const pending = this.state.pendingMoves[0]!;
    const instance = this.state.party[pending.partyIndex]!;
    if (replaceIndex === null) {
      core.message("move-not-learned", { partyIndex: pending.partyIndex, move: pending.move });
    } else {
      const slot = instance.moves[replaceIndex];
      if (!slot) throw new BattleError(`Golpe ${replaceIndex} não existe.`);
      // Cmd_yesnoboxlearnmove (battle_script_commands.c:5210): IsHMMove2, STRINGID_HMMOVESCANTBEFORGOTTEN e escolhe de novo
      if (isHmMove(slot.move)) throw new BattleError("Golpes de HM não podem ser esquecidos agora.");
      const move = requireMove(this.data, pending.move);
      instance.moves[replaceIndex] = { move: move.name, pp: move.pp, ppUps: 0 };
      core.emit({ type: "move-learned", partyIndex: pending.partyIndex, move: move.name, replaced: slot.move });
    }
    this.state.pendingMoves.shift();
    if (this.state.pendingMoves.length === 0) this.state.awaiting = this.state.outcome ? "finished" : "action";
    return this.result(core);
  }

  private begin(): TurnResult {
    const core = this.core();
    const state = this.state;
    core.emit({ type: "battle-start", foe: battlerView(this.data, state, "foe") });
    // BattleIntroPrintPlayerSendsOut: na Safari Zone o jogador não manda Pokémon (gBattleMons do jogador zerados)
    if (state.safari) {
      state.randomTurnNumber = core.random();
      state.started = true;
      return this.result(core);
    }
    // BattleIntroPrintWildMonAttacked: com a Silph Scope o Fantasma é revelado (BattleScript_SilphScopeUnveiled)
    if (state.ghost === "unveiled") {
      core.message("silph-scope-unveiled");
      core.message("ghost-was", { species: state.wild.species });
    }
    core.emit({ type: "send-out", side: "player", partyIndex: state.active, name: displayName(this.data, core.instance("player")) });
    state.party.forEach((instance, index) => {
      state.sleepTurns.party[index] = openingSleepTurns(instance, () => core.random());
    });
    state.sleepTurns.foe = openingSleepTurns(state.wild, () => core.random());
    state.randomTurnNumber = core.random();
    const order: Side[] = whoStrikesFirst(core, state.randomTurnNumber, { player: 0, foe: 0 }) ? ["foe", "player"] : ["player", "foe"];
    battleStartEffects(core, order);
    state.randomTurnNumber = core.random();
    state.started = true;
    return this.result(core);
  }

  /**
   * Turno da Safari Zone (SetActionsAndBattlersTurnOrder: o jogador e depois o selvagem). A IA (AI_Safari) decide
   * fugir na escolha das ações, antes da bola, da isca ou da pedra mexerem nos contadores.
   */
  private safariTurn(action: BattleAction): TurnResult {
    if (action.type !== "safari" && action.type !== "run") throw new BattleError("Na Safari Zone só dá para jogar Safari Ball, isca, pedra ou fugir.");
    const core = this.core();
    const state = this.state;
    const safari = state.safari!;
    const emerald = state.versionGroup === "emerald";
    if (action.type === "safari" && action.action !== "ball" && emerald !== (action.action === "near" || action.action === "pokeblock")) {
      throw new BattleError("Esta Safari Zone não tem essa ação.");
    }
    if (action.type === "safari" && action.action === "pokeblock" && !safari.pokeblocks?.[action.index]) throw new BattleError(`Pokéblock ${action.index} não existe.`);
    // B_ACTION_SAFARI_BALL (battle_main.c:3223): com tudo cheio, BattleScript_PrintFullBox e volta para a escolha
    if (action.type === "safari" && action.action === "ball" && state.boxFull) {
      core.message("box-full-catch");
      return this.result(core);
    }
    // OpponentHandleChooseMove chama a IA na Safari: BattleAI_SetupAIData sorteia os simulatedRNG dos 4 golpes
    // (100 - Random() % 16) antes do script AI_Safari
    for (let slot = 0; slot < 4; slot++) core.random();
    // Cmd_if_random_safari_flee (o Emerald não tem isca nem pedra: vale sempre o safariEscapeFactor)
    const fleeRate = safari.rock ? Math.min(20, safari.escapeFactor * 2) : safari.bait ? Math.max(1, Math.floor(safari.escapeFactor / 4)) : safari.escapeFactor;
    const flees = (core.random() % 100 & 0xff) < fleeRate * 5;
    if (action.type === "run") {
      // HandleAction_SafariZoneRun: sempre dá certo
      core.emit({ type: "run", success: true });
      this.finish({ type: "fled" });
      return this.result(core);
    }
    if (action.action === "pokeblock") this.throwPokeblock(core, action.index);
    else this.safariAction(core, action.action);
    if (state.outcome) {
      this.finish(state.outcome);
      return this.result(core);
    }
    if (flees) {
      core.message("fled-from-battle", { side: "foe" });
      this.finish({ type: "foe-fled" });
      return this.result(core);
    }
    // HandleAction_WatchesCarefully
    let reaction = "safari-watching";
    if (safari.rock) {
      safari.rock--;
      if (safari.rock === 0) safari.catchFactor = safariCatchFactor(speciesOf(this.data, state.wild).catchRate);
      else reaction = "safari-angry";
    } else if (safari.bait) {
      safari.bait--;
      if (safari.bait !== 0) reaction = "safari-eating";
    }
    core.message(reaction, { side: "foe" });
    state.turn++;
    state.randomTurnNumber = core.random();
    return this.result(core);
  }

  private safariAction(core: BattleCore, action: SafariAction): void {
    const state = this.state;
    const safari = state.safari!;
    switch (action) {
      case "ball": {
        // HandleAction_SafariZoneBallThrow: a bola sai do gNumSafariBalls, não da Mochila
        safari.balls--;
        core.emit({ type: "item-used", item: "safari-ball", partyIndex: null });
        const result = throwBall(core, "safari-ball");
        if (result.caught) this.caught("safari-ball");
        else if (safari.balls === 0) {
          core.message("out-of-safari-balls");
          state.outcome = { type: "no-safari-balls" };
        }
        return;
      }
      case "bait":
        // HandleAction_ThrowBait: o selvagem come e foge menos, mas fica mais difícil de pegar
        safari.bait = Math.min(6, safari.bait + (core.random() % 5) + 2);
        safari.rock = 0;
        safari.catchFactor >>= 1;
        if (safari.catchFactor <= 2) safari.catchFactor = 3;
        core.message("threw-bait", { side: "foe" });
        return;
      case "rock":
        // HandleAction_ThrowRock: fica bravo, mais fácil de pegar e foge mais
        safari.rock = Math.min(6, safari.rock + (core.random() % 5) + 2);
        safari.bait = 0;
        safari.catchFactor <<= 1;
        if (safari.catchFactor > 20) safari.catchFactor = 20;
        core.message("threw-rock", { side: "foe" });
        return;
      case "near": {
        // HandleAction_GoNear (pokeemerald battle_util.c:590): mais fácil de pegar, e foge mais
        const near = safari.goNear ?? 0;
        safari.catchFactor = Math.min(20, safari.catchFactor + GO_NEAR_CATCH_FACTOR[near]!);
        safari.escapeFactor = Math.min(20, safari.escapeFactor + 4);
        core.message(near < 3 ? "crept-closer" : "cant-get-closer", { side: "foe" });
        safari.goNear = Math.min(3, near + 1);
        return;
      }
    }
  }

  /**
   * PokeblockAction_UseInBattle e HandleAction_ThrowPokeblock (pokeemerald pokeblock.c:1256 e battle_util.c:561): o Pokéblock sai do
   * estojo e a fuga cai pela natureza do selvagem e pelas vezes jogadas. Sem o BUGFIX, a fuga pode chegar a 0 e ele não foge mais.
   */
  private throwPokeblock(core: BattleCore, index: number): void {
    const { wild, safari } = this.state;
    const [pokeblock] = safari!.pokeblocks!.splice(index, 1);
    const gain = pokeblockGain(wild.nature, pokeblock!);
    const reaction = gain === 0 ? 0 : gain > 0 ? 1 : 2;
    const throws = Math.min(3, (safari!.pokeblockThrows ?? 0) + 1);
    safari!.pokeblockThrows = throws;
    const results = resultsOf(this.state);
    if (results) results.pokeblocks = Math.min(255, (results.pokeblocks ?? 0) + 1);
    if (safari!.escapeFactor > 1) {
      const drop = POKEBLOCK_ESCAPE_FACTOR[throws]![reaction]!;
      safari!.escapeFactor = safari!.escapeFactor < drop ? 1 : safari!.escapeFactor - drop;
    }
    core.message("threw-pokeblock", { side: "foe" });
    core.message((["pokeblock-curious", "pokeblock-enthralled", "pokeblock-ignored"] as const)[reaction]!, { side: "foe", pokeblock: pokeblock!.color });
  }

  private caught(ball: string): void {
    const state = this.state;
    const pokemon = state.wild;
    pokemon.ball = ball;
    pokemon.hp = currentHp(this.data, pokemon);
    if (state.playerOtId !== null) pokemon.otId = state.playerOtId;
    state.outcome = { type: "caught", pokemon: structuredClone(pokemon), ball };
  }

  private core(): BattleCore {
    const core = new BattleCore(this.data, this.state);
    for (const side of SIDES) if (core.isFainted(side)) core.fainted.add(side);
    return core;
  }

  private expect(awaiting: BattleState["awaiting"]): void {
    if (!this.state.started) throw new BattleError("A batalha ainda não começou.");
    if (this.state.awaiting !== awaiting) {
      throw new BattleError(`A batalha está esperando "${this.state.awaiting}", não "${awaiting}".`);
    }
  }

  private refuse(core: BattleCore, key: string, params?: Record<string, string | number>): TurnResult {
    core.message(key, params);
    return this.result(core);
  }

  private result(core: BattleCore): TurnResult {
    // RecordAbilityBattle: a IA guarda a última habilidade do jogador que apareceu. No Emerald, quem entra apaga a que estava
    // guardada (ClearBattlerAbilityHistory em SwitchInClearSetData, pokeemerald battle_main.c:3261)
    if (this.state.roamer) {
      for (const event of core.events) {
        if (event.type === "ability" && event.side === "player") this.state.aiAbility = event.ability;
        else if (event.type === "send-out" && event.side === "player" && this.state.versionGroup === "emerald") delete this.state.aiAbility;
      }
    }
    const result: TurnResult = {
      events: core.events as BattleEvent[],
      view: buildView(this.data, this.state),
      consumedItems: { ...this.state.consumed },
      party: structuredClone(this.state.party),
    };
    if (this.state.outcome) result.outcome = structuredClone(this.state.outcome);
    return result;
  }

  private validate(core: BattleCore, action: BattleAction): QueuedAction | null {
    const state = this.state;
    switch (action.type) {
      case "move": {
        const slot = battleMoves(this.data, state, "player")[action.moveIndex];
        if (!slot) throw new BattleError(`Golpe ${action.moveIndex} não existe.`);
        if (!choiceAllowsAnyMove(core, "player")) return { side: "player", kind: "move", slot: null, move: STRUGGLE };
        const choiced = choiceLockedMove(core, "player", slot.move);
        if (choiced) {
          core.message("choice-locked", { item: core.instance("player").heldItem ?? "choice-band", move: choiced });
          return null;
        }
        if (!hasUsableMove(core, "player")) return { side: "player", kind: "move", slot: null, move: STRUGGLE };
        const encored = encoredSlotOf(this.data, state, "player");
        if (encored !== null) return { side: "player", kind: "move", slot: encored, move: battleMoves(this.data, state, "player")[encored]!.move };
        const blocked = selectionBlock(this.data, state, "player", action.moveIndex);
        if (blocked) {
          core.message(blocked.key, blocked.params);
          return null;
        }
        if (slot.pp === 0) {
          core.message("no-pp-left", { move: slot.move });
          return null;
        }
        return { side: "player", kind: "move", slot: action.moveIndex, move: slot.move };
      }
      case "switch": {
        const target = state.party[action.partyIndex];
        if (!target) throw new BattleError(`Não há Pokémon no índice ${action.partyIndex} da equipe.`);
        if (action.partyIndex === state.active) {
          core.message("already-in-battle", { partyIndex: action.partyIndex });
          return null;
        }
        if (currentHp(this.data, target) === 0) {
          core.message("pokemon-fainted", { partyIndex: action.partyIndex });
          return null;
        }
        const trap = this.switchTrap(core);
        if (trap) {
          if (trap !== "wrap") core.emit({ type: "ability", side: "foe", ability: trap, message: "prevents-switching" });
          core.message("cant-switch");
          return null;
        }
        return { side: "player", kind: "switch", partyIndex: action.partyIndex };
      }
      case "item":
        return this.validateItem(core, action);
      case "run": {
        const check = core.escapeCheck("player");
        if (check.result === "forbidden") {
          core.message("cant-escape");
          return null;
        }
        if (check.result === "failure") {
          if (check.ability) core.emit({ type: "ability", side: check.side, ability: check.ability, message: "prevents-escape" });
          core.message("cant-escape");
          return null;
        }
        // IsRunningFromBattleImpossible (pokeemerald battle_main.c:4078)
        if (state.firstBattle && !check.item && check.ability !== "run-away") {
          core.message("dont-leave-birch");
          return null;
        }
        return { side: "player", kind: "run" };
      }
      case "safari":
        throw new BattleError("Isca, pedra e Safari Ball só existem na Safari Zone.");
    }
  }

  private validateItem(core: BattleCore, action: Extract<BattleAction, { type: "item" }>): QueuedAction | null {
    const state = this.state;
    if ((state.bag[action.item] ?? 0) < 1) {
      core.message("no-item", { item: action.item });
      return null;
    }
    const kind = itemKind(action.item);
    if (kind === "unusable") {
      core.message("item-not-usable", { item: action.item });
      return null;
    }
    // BattleUseFunc_PokeBallEtc (item_use.c:739): equipe e PC cheios, a bola fica na mochila (gText_BoxFull)
    // o chefe da raid não pode ser capturado: a bola nem sai da mochila
    if (kind === "ball" && state.raid) {
      core.message("raid-no-catch");
      return null;
    }
    if (kind === "ball" && state.boxFull) {
      core.message("box-full");
      return null;
    }
    if (kind === "ball" || kind === "escape" || kind === "flute") {
      return { side: "player", kind: "item", item: action.item, partyIndex: null, moveIndex: null };
    }
    const partyIndex = kind === "battler" ? state.active : (action.partyIndex ?? state.active);
    const instance = state.party[partyIndex];
    if (!instance) throw new BattleError(`Não há Pokémon no índice ${partyIndex} da equipe.`);
    let moveIndex: number | null = null;
    if (itemNeedsMove(action.item)) {
      if (action.moveIndex === undefined || !instance.moves[action.moveIndex]) {
        throw new BattleError(`O item "${action.item}" precisa de um golpe válido.`);
      }
      moveIndex = action.moveIndex;
    }
    if (!itemHasEffect(core, action.item, { partyIndex, moveIndex })) {
      core.message("item-no-effect", { item: action.item });
      return null;
    }
    return { side: "player", kind: "item", item: action.item, partyIndex, moveIndex };
  }

  private switchTrap(core: BattleCore): string | null {
    const mon = core.combatant("player");
    const foe = core.combatant("foe");
    if (mon.volatile.wrap || mon.volatile.trappedBy || isRooted(this.state, "player")) return "wrap";
    if (foe.ability === "shadow-tag") return "shadow-tag";
    if (foe.ability === "arena-trap" && mon.ability !== "levitate" && !hasType(mon, "flying")) return "arena-trap";
    if (foe.ability === "magnet-pull" && hasType(mon, "steel")) return "magnet-pull";
    return null;
  }

  private continueTurn(core: BattleCore): void {
    const state = this.state;
    const progress = state.progress;
    if (!progress) return;
    core.turnOrder = progress.actions.map((action) => action.side);

    while (progress.phase === "actions" && progress.next < progress.actions.length) {
      const index = progress.next++;
      const action = progress.actions[index]!;
      core.currentAction = index;
      if (action.skipped || core.isFainted(action.side)) continue;
      this.runAction(core, action);
      if (state.outcome) return this.finish(state.outcome);
      afterActionEffects(core);
      if (this.handleFaints(core)) return;
      if (state.batonPass) {
        state.awaiting = "switch";
        return;
      }
    }

    if (progress.phase === "actions") {
      progress.phase = "end-turn";
      runEndTurn(core, endTurnOrder(core, progress.actions));
      progress.phase = "cleanup";
    }

    if (this.handleFaints(core)) return;
    if (runLateEndTurn(core, () => this.handleFaints(core))) return;
    for (const side of SIDES) {
      const volatile = state.volatile[side];
      volatile.flinched = false;
      volatile.protected = false;
      volatile.endured = false;
      if (volatile.firstTurn > 0) volatile.firstTurn--;
    }
    state.turn++;
    state.progress = null;
    state.awaiting = "action";
    state.randomTurnNumber = core.random();
  }

  private runAction(core: BattleCore, action: QueuedAction): void {
    switch (action.kind) {
      case "move":
        executeMove(core, action.side, { slot: action.slot, move: requireMove(this.data, action.move) });
        return;
      case "switch": {
        const pursuit = pursuitOnSwitchOut(core, "player");
        this.switchIn(core, action.partyIndex, true, pursuit.announced);
        return;
      }
      case "item":
        this.useItem(core, action);
        return;
      case "run":
        if (action.side === "foe") this.foeRun(core);
        else this.tryRun(core);
        return;
    }
  }

  private handleFaints(core: BattleCore): boolean {
    const state = this.state;
    if (core.isFainted("foe")) {
      core.checkFaint("foe");
      // Cmd_getexp: no Battle Frontier ninguém ganha EXP
      if (!state.frontier) awardExperience(core);
      this.finishDecidedTurn(core);
      if (!this.anyAlive()) {
        this.finish({ type: "blackout" });
        return true;
      }
      // a raid só dá EXP: nem o dinheiro do Pay Day nem os itens do Pickup
      if (state.raid) {
        this.finish({ type: "foe-fainted" });
        return true;
      }
      const { money } = battleWonRewards(core);
      this.finish(money > 0 ? { type: "foe-fainted", money } : { type: "foe-fainted" });
      return true;
    }
    if (core.isFainted("player")) {
      core.checkFaint("player");
      if (!this.anyAlive()) {
        this.finishDecidedTurn(core);
        this.finish({ type: "blackout" });
        return true;
      }
      const progress = state.progress;
      if (progress) {
        for (let i = progress.next; i < progress.actions.length; i++) {
          const action = progress.actions[i]!;
          if (action.side === "player") action.skipped = true;
        }
      }
      state.awaiting = "switch";
      return true;
    }
    return false;
  }

  /** BattleTurnPassed: decidida no fim do turno, a batalha ainda passa por Future Sight e Perish Song antes de acabar. */
  private finishDecidedTurn(core: BattleCore): void {
    if (this.state.progress?.phase === "cleanup") runDecidedLateEndTurn(core);
  }

  private anyAlive(): boolean {
    return this.state.party.some((instance) => currentHp(this.data, instance) > 0);
  }

  private finish(outcome: BattleOutcome): void {
    const state = this.state;
    state.outcome = outcome;
    state.progress = null;
    state.awaiting = state.pendingMoves.length > 0 ? "move-learn" : "finished";
  }

  private switchIn(core: BattleCore, partyIndex: number, voluntary: boolean, announced = false): void {
    const state = this.state;
    if (voluntary) {
      const out = core.combatant("player");
      core.emit({ type: "withdraw", side: "player", partyIndex: state.active, name: displayName(this.data, out.instance), ...(announced ? { announced: true as const } : {}) });
      switchOutAbilities(core, "player");
    }
    if (state.volatile.foe.wrap?.by === "player") state.volatile.foe.wrap = null;
    if (state.volatile.foe.trappedBy === "player") state.volatile.foe.trappedBy = null;
    if (state.volatile.foe.infatuatedWith === "player") state.volatile.foe.infatuatedWith = null;
    if (!state.batonPass) onPlayerSwitchIn(core);
    core.restorePartySleep("player");
    state.active = partyIndex;
    const previous = state.volatile.player;
    state.volatile.player = freshVolatile();
    onSwitchIn(core, "player", previous);
    core.fainted.delete("player");
    if (!state.participants.includes(partyIndex)) state.participants.push(partyIndex);
    core.emit({ type: "send-out", side: "player", partyIndex, name: displayName(this.data, core.instance("player")) });
    spikesOnSwitchIn(core, "player");
    this.switchInAbility(core, "player");
  }

  private switchInAbility(core: BattleCore, side: Side): void {
    switchInEffects(core, side, this.state.started);
  }

  private useItem(core: BattleCore, action: Extract<QueuedAction, { kind: "item" }>): void {
    const state = this.state;
    if (itemKind(action.item) === "flute") {
      clearFuryCutterDestinyBondGrudge(core, "player");
      usePokeFlute(core);
      return;
    }
    const remaining = (state.bag[action.item] ?? 0) - 1;
    if (remaining > 0) state.bag[action.item] = remaining;
    else delete state.bag[action.item];
    state.consumed[action.item] = (state.consumed[action.item] ?? 0) + 1;
    clearFuryCutterDestinyBondGrudge(core, "player");
    core.emit({ type: "item-used", item: action.item, partyIndex: action.partyIndex });

    const kind = itemKind(action.item);
    if (kind === "ball") {
      // Cmd_handleballthrow: o Fantasma (com ou sem a Silph Scope) desvia da bola
      if (state.ghost) {
        core.message("ghost-dodged-ball");
        return;
      }
      const result = throwBall(core, action.item);
      if (result.caught) this.caught(action.item);
      return;
    }
    if (kind === "escape") {
      core.message("fled-using-item", { item: action.item });
      state.outcome = { type: "fled" };
      return;
    }
    useItemEffect(core, action.item, { partyIndex: action.partyIndex, moveIndex: action.moveIndex });
  }

  private tryRun(core: BattleCore): void {
    const state = this.state;
    const check = core.escapeCheck("player");
    // TryRunFromBattle na Battle Pyramid: nem quem é mais rápido, nem o Run Away, foge sempre
    const pyramidRun = ({ run }: PyramidRules) => ((Math.trunc((core.combatant("player").stats.speed * run) / core.combatant("foe").stats.speed) + state.runTries * 30) & 0xff) > (core.random() & 0xff);
    let success = false;
    if (check.item) {
      core.emit({ type: "held-item", side: "player", item: check.item, message: "fled-using-item" });
      success = true;
    } else if (check.ability === "run-away" && state.pyramid) {
      state.runTries++;
      success = pyramidRun(state.pyramid);
      if (success) core.emit({ type: "ability", side: "player", ability: "run-away", message: "fled-using" });
    } else if (state.pyramid) {
      success = pyramidRun(state.pyramid);
      state.runTries++;
    } else if (check.ability === "run-away") {
      core.emit({ type: "ability", side: "player", ability: "run-away", message: "fled-using" });
      success = true;
    } else if (state.ghost === "hidden") {
      // TryRunFromBattle: do Fantasma sem identificação sempre dá para fugir
      success = true;
    } else {
      const speed = core.combatant("player").stats.speed;
      const foeSpeed = core.combatant("foe").stats.speed;
      if (speed < foeSpeed) {
        const speedVar = (Math.trunc((speed * 128) / foeSpeed) + state.runTries * 30) & 0xff;
        success = speedVar > (core.random() & 0xff);
      } else {
        success = true;
      }
      state.runTries++;
    }
    if (!success) clearFuryCutterDestinyBondGrudge(core, "player");
    // BattleScript_SmokeBallEscape / BattleScript_RanAwayUsingMonAbility imprimem a própria frase, sem o "Got away safely!"
    core.emit({ type: "run", success, ...(check.item || (success && check.ability === "run-away") ? { quiet: true as const } : {}) });
    if (success) state.outcome = { type: "fled" };
  }

  /** HandleAction_Run do lado do oponente: preso (Wrap, Mean Look) ele não sai; senão B_OUTCOME_MON_FLED. */
  private foeRun(core: BattleCore): void {
    const volatile = this.state.volatile.foe;
    if (volatile.wrap || volatile.trappedBy) {
      core.message("attacker-cant-escape", { side: "foe" });
      return;
    }
    core.message("foe-fled", { side: "foe" });
    this.state.outcome = { type: "foe-fled" };
  }
}

/**
 * OpponentHandleChooseMove com BATTLE_TYPE_ROAMER ou BATTLE_TYPE_FIRST_BATTLE, só quando o golpe não é forçado: BattleAI_SetupAIData dá 100 a cada golpe e 0 ao
 * que CheckMoveLimitations barra (e sorteia o simulatedRNG); BattleAI_DoAIProcessing roda AI_Roaming uma vez para cada golpe com PP
 * (o sem PP fica com moveConsidered 0 e não roda o script) até ele fugir; se não fugir, BattleAI_ChooseMoveOrAction sorteia entre
 * os de maior score, contando duas vezes o índice que vira o novo maior (como no FRLG). O Emerald conta uma vez só e pula a posição
 * sem golpe (ChooseMoveOrAction_Singles, pokeemerald battle_ai_script_commands.c:424). null = B_ACTION_RUN.
 */
function scriptedWildChoice(core: BattleCore, recorded: string | undefined): ChosenMove | null {
  const forced = forcedWildMove(core);
  if (forced) return forced;
  const scores = [0, 1, 2, 3].map((slot) => {
    core.random();
    return isMoveUsable(core, "foe", slot) ? 100 : 0;
  });
  const slots = battleMoves(core.data, core.state, "foe");
  for (let slot = 0; slot < 4; slot++) {
    const entry = slots[slot];
    if (!entry?.move || entry.pp === 0) continue;
    if (core.wildState.firstBattle ? firstBattleFlees(core) : roamingFlees(core, recorded)) return null;
  }
  let best = scores[0]!;
  const considered = [0];
  const emerald = core.state.versionGroup === "emerald";
  for (let i = 1; i < 4; i++) {
    if (emerald && !slots[i]) continue;
    if (emerald && best === scores[i]) considered.push(i);
    if (best < scores[i]!) {
      best = scores[i]!;
      considered.length = 0;
      considered.push(i);
    }
    if (!emerald && best === scores[i]) considered.push(i);
  }
  const slot = considered[core.random() % considered.length]!;
  return { slot, move: requireMove(core.data, battleMoves(core.data, core.state, "foe")[slot]!.move) };
}

/** AI_FirstBattle (pokeemerald battle_ai_scripts.s:3233): foge quando o Pokémon do jogador está com 20% do HP ou menos. */
function firstBattleFlees(core: BattleCore): boolean {
  const player = core.combatant("player");
  return Math.trunc((100 * player.hp) / player.maxHp) <= 20;
}

/** AI_Roaming: foge, a não ser que esteja preso ou que a habilidade que a IA atribui ao jogador seja Shadow Tag ou Arena Trap (e ele não levite). */
function roamingFlees(core: BattleCore, recorded: string | undefined): boolean {
  const foe = core.combatant("foe");
  if (foe.volatile.wrap || foe.volatile.trappedBy) return false;
  if (targetAbility(core, recorded) === "shadow-tag") return false;
  if (foe.ability === "levitate") return true;
  return targetAbility(core, recorded) !== "arena-trap";
}

/** Cmd_get_ability AI_TARGET no FRLG: a registrada no BATTLE_HISTORY; senão a real se prender (Shadow Tag, Magnet Pull, Arena Trap); senão um palpite entre as duas da espécie. */
function targetAbility(core: BattleCore, recorded: string | undefined): string | null {
  if (recorded) return recorded;
  const player = core.combatant("player");
  if (player.ability === "shadow-tag" || player.ability === "magnet-pull" || player.ability === "arena-trap") return player.ability;
  const [first, second] = player.species.abilities;
  if (!first) return second ?? null;
  if (!second) return first;
  return core.random() % 2 ? first : second;
}

const FLAVORS = ["spicy", "dry", "sweet", "bitter", "sour"] as const;

/** PokeblockGetGain (pokeemerald pokeblock.c:1407): quanto a natureza gosta (positivo) ou não gosta (negativo) dos sabores. */
export function pokeblockGain(nature: Nature, pokeblock: Pokeblock): number {
  return FLAVORS.reduce((total, flavor) => total + pokeblock[flavor] * flavorRelation(nature, flavor), 0);
}

/** BattleStartClearSetData: safariCatchFactor e safariEscapeFactor saem da espécie (catchRate e safariZoneFleeRate * 100 / 1275); no Emerald a fuga começa sempre em 3 (battle_main.c:3116). */
function safariState(data: BattleDataSource, wild: PokemonInstance, input: WildBattleInput): NonNullable<BattleState["safari"]> {
  const species = speciesOf(data, wild);
  if (input.versionGroup === "emerald") {
    const { balls, pokeblocks = [] } = input.safari!;
    return { balls, catchFactor: safariCatchFactor(species.catchRate), escapeFactor: 3, rock: 0, bait: 0, goNear: 0, pokeblockThrows: 0, pokeblocks: structuredClone(pokeblocks) };
  }
  const flee = Math.floor(((species.safariFleeRate?.[input.versionGroup] ?? 0) * 100) / 1275);
  return { balls: input.safari!.balls, catchFactor: safariCatchFactor(species.catchRate), escapeFactor: flee <= 1 ? 2 : flee, rock: 0, bait: 0 };
}

function createState(data: BattleDataSource, input: WildBattleInput): BattleState {
  if (input.party.length === 0) throw new BattleError("A equipe está vazia.");
  const party: PokemonInstance[] = structuredClone(input.party);
  const wild: PokemonInstance = structuredClone(input.wild);
  const alive = (instance: PokemonInstance) => currentHp(data, instance) > 0;
  const active = input.activeIndex ?? party.findIndex(alive);
  if (active < 0 || !party[active] || !alive(party[active]!)) {
    throw new BattleError("Nenhum Pokémon da equipe pode lutar.");
  }
  if (!alive(wild)) throw new BattleError("O Pokémon selvagem já está desmaiado.");
  const player = freshVolatile();
  const foe = freshVolatile();
  player.firstTurn = 1;
  foe.firstTurn = 1;
  return {
    version: 1,
    rng: (input.seed ?? randomSeed()) >>> 0,
    randomTurnNumber: 0,
    turn: 0,
    started: false,
    progress: null,
    expGiven: false,
    versionGroup: input.versionGroup,
    ...(input.rubySapphire ? { rubySapphire: true as const } : {}),
    environment: input.environment,
    playerOtId: input.playerOtId ?? null,
    ...(input.expBonus && input.expBonus > 1 ? { expBonus: input.expBonus } : {}),
    ...(input.location ? { location: input.location } : {}),
    ...(input.weather ? { fieldWeather: input.weather } : {}),
    ...(input.playerBadges ? { playerBadges: [...input.playerBadges] } : {}),
    wildAlreadyCaught: input.alreadyCaught(wild.species),
    ...(input.ghost ? { ghost: input.ghost } : {}),
    ...(input.safari ? { safari: safariState(data, wild, input) } : {}),
    ...(input.boxFull ? { boxFull: true as const } : {}),
    ...(input.roamer ? { roamer: true as const } : {}),
    ...(input.firstBattle ? { firstBattle: true as const } : {}),
    ...(input.frontier ? { frontier: input.frontier } : {}),
    ...(input.pyramid ? { pyramid: input.pyramid } : {}),
    ...(input.sighting ? { sighting: input.sighting } : {}),
    ...(input.raid ? { raid: { ...input.raid } } : {}),
    party,
    active,
    wild,
    bag: { ...input.bag },
    consumed: {},
    sleepTurns: { party: party.map(() => 0), foe: 0 },
    volatile: { player, foe } as BattleState["volatile"],
    sides: { player: freshSide(), foe: freshSide() },
    weather: null,
    participants: [active],
    runTries: 0,
    awaiting: "action",
    pendingMoves: [],
    outcome: null,
    usedHeldItems: { player: null, foe: null },
    knockedOff: { player: [], foe: [] },
    batonPass: null,
  };
}
