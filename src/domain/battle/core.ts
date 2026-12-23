import type { MajorStatus, PokemonInstance, Rng } from "../pokemon/types.js";
import type { PokemonType } from "../types.js";
import { battleMoves, battlerInstance, battlerParty, battlerPartyIndex, isKnockedOff, hasSubstitute, positionOf } from "./battlemon.js";
import { buildCombatant, currentHp, hasType, speciesOf, type Combatant } from "./combatant.js";
import { NO_HOLD_EFFECT, type BattleDataSource } from "./data.js";
import { adjustFriendship } from "./friendship.js";
import { isRooted, onMajorStatusSet, recordBideDamage, uproarKeepsAwake } from "./effects/multiturn-state.js";
import { scatterPayDay } from "./rewards.js";
import { BattleRng } from "./rng.js";
import { noteEvent, resultsOf } from "./results.js";
import {
  battlersOf,
  frontierOf,
  isTrainerState,
  MAX_STAT_STAGE,
  MIN_STAT_STAGE,
  opposite,
  partnerOf,
  raidOf,
  sharesSide,
  sideOf,
  type AnyBattleState,
  type BattleState,
  type Weather,
} from "./state.js";
import type { BattlerId, BattleStat, FieldEvent, Side } from "./types.js";


export type DamageCause = Extract<FieldEvent, { type: "damage" }>["cause"];

export type MoveEffect =
  | { type: "status"; status: MajorStatus }
  | { type: "confusion" }
  | { type: "flinch" }
  | { type: "wrap" }
  | { type: "stat"; stat: BattleStat; stages: number }
  | { type: "all-stats-up" }
  | { type: "tri-attack" }
  | { type: "recoil"; divisor: number }
  | { type: "remove-paralysis" }
  | { type: "rapid-spin" }
  | { type: "payday" }
  | { type: "stats"; changes: readonly { stat: BattleStat; stages: number }[] };

export interface MoveEffectOptions {
  attacker: BattlerId;
  target: BattlerId;
  primary: boolean;
  certain: boolean;
  affectsUser: boolean;
  fromAbility?: boolean;
  statusCause?: string;
  move?: string;
  hpDealt?: number;
}

export interface MoveEffectOutcome {
  applied: boolean;
  doesntAffect: boolean;
}

export interface EscapeCheck {
  result: "success" | "failure" | "forbidden";
  side: BattlerId;
  ability?: string;
  item?: string;
}

export interface StatChangeOptions {
  certain?: boolean;
  allowMessages?: boolean;
  notProtectAffected?: boolean;
  byOpponent?: boolean;
  /** a frase sai em outro evento (Intimidate, Speed Boost, berry); o stat-change só anima */
  quiet?: boolean;
}

const SHIELD_DUST_BLOCKS = new Set<MoveEffect["type"]>(["status", "confusion", "flinch", "tri-attack"]);
const SAFEGUARD_BLOCKS = new Set<MoveEffect["type"]>(["status", "confusion"]);

export class BattleCore {
  readonly events: FieldEvent[] = [];
  readonly rng: BattleRng;
  readonly fainted = new Set<BattlerId>();
  turnOrder: BattlerId[] = [];
  currentAction = 0;
  /** gBattlerAttacker da ação em andamento (para o alvo do Bide). */
  currentAttacker: BattlerId | null = null;

  constructor(
    readonly data: BattleDataSource,
    readonly state: AnyBattleState,
  ) {
    this.rng = new BattleRng(state.rng);
    resultsOf(state);
  }

  random(): number {
    const value = this.rng.random();
    this.state.rng = this.rng.state;
    return value;
  }

  emit(event: FieldEvent): void {
    this.events.push(event);
    noteEvent(this, event);
  }

  message(key: string, params?: Record<string, string | number>): void {
    this.emit(params ? { type: "message", key, params } : { type: "message", key });
  }

  instance(side: BattlerId): PokemonInstance {
    return battlerInstance(this.state, side);
  }

  partyIndex(side: BattlerId): number {
    return battlerPartyIndex(this.state, side);
  }

  /** Equipe do treinador que controla a posição. */
  party(side: BattlerId): PokemonInstance[] {
    return battlerParty(this.state, side);
  }

  /** Estado da batalha selvagem (erro em batalha entre treinadores). */
  get wildState(): BattleState {
    if (isTrainerState(this.state)) throw new Error("Esta operação só existe na batalha selvagem.");
    return this.state;
  }

  /** Contadores de sono da equipe de quem controla a posição. */
  partySleepTurns(side: BattlerId): number[] {
    const state = this.state;
    if (isTrainerState(state)) return state.trainers[state.owners[side]]!.sleepTurns;
    return side === "player" ? state.sleepTurns.party : [state.sleepTurns.foe];
  }

  /**
   * gPlayerParty/gEnemyParty do lado (Beat Up, Assist, Heal Bell, Aromatherapy): contra dois treinadores ou com parceiro,
   * as equipes dos dois. Entre jogadores, só a de quem controla a posição.
   */
  sideParty(side: BattlerId): { instance: PokemonInstance; battler: BattlerId | null; sleepTurns: number[]; partyIndex: number }[] {
    const state = this.state;
    const other: BattlerId = sideOf(side) === "player" ? "player2" : "foe2";
    const owners: BattlerId[] = isTrainerState(state) && state.npc && sharesSide(state, side) ? [sideOf(side), other] : [side];
    return owners.flatMap((owner) =>
      this.party(owner).map((instance, partyIndex) => ({ instance, battler: isTrainerState(state) ? this.battlerHolding(owner, partyIndex) : partyIndex === this.partyIndex(owner) ? owner : null, sleepTurns: this.partySleepTurns(owner), partyIndex })),
    );
  }

  /** Posição em campo do membro partyIndex da equipe de side (null se estiver no banco). */
  battlerHolding(side: BattlerId, partyIndex: number): BattlerId | null {
    const state = this.state;
    if (!isTrainerState(state)) return side === "player" && partyIndex === state.active ? "player" : null;
    const owner = state.owners[side];
    return this.battlers().find((battler) => state.owners[battler] === owner && state.positions[battler]?.partyIndex === partyIndex) ?? null;
  }

  /** BATTLE_TYPE_DOUBLE */
  get isDouble(): boolean {
    return isTrainerState(this.state) && this.state.format !== "single";
  }

  /** BATTLE_TYPE_TRAINER (estado por posições: link battle ou treinador NPC). */
  get isTrainer(): boolean {
    return isTrainerState(this.state);
  }

  /** BATTLE_TYPE_LINK: batalha entre treinadores sem NPC. */
  get isLink(): boolean {
    return isTrainerState(this.state) && !this.state.npc;
  }

  /** Batalhadores presentes (sem as posições vazias), na ordem de índice. */
  battlers(): BattlerId[] {
    return battlersOf(this.state);
  }

  /** Presente na batalha (gAbsentBattlerFlags não marcado). */
  isPresent(side: BattlerId): boolean {
    return this.battlers().includes(side);
  }

  /** Oponentes presentes, na ordem de índice. */
  foesOf(side: BattlerId): BattlerId[] {
    return this.battlers().filter((other) => sideOf(other) !== sideOf(side));
  }

  /** Parceiro presente (só em dupla). */
  allyOf(side: BattlerId): BattlerId | null {
    if (!this.isDouble) return null;
    const partner = partnerOf(side);
    return this.isPresent(partner) ? partner : null;
  }

  /** Alvo padrão: o oponente em frente, ou o outro se a posição estiver vazia. */
  defaultTarget(side: BattlerId): BattlerId {
    const front = opposite(side);
    if (!this.isDouble || this.isPresent(front)) return front;
    const other = partnerOf(front);
    return this.isPresent(other) ? other : front;
  }

  /** CountAliveMonsInBattle(BATTLE_ALIVE_DEF_SIDE): batalhadores presentes no lado de quem defende. */
  aliveOnSide(side: BattlerId): number {
    return this.battlers().filter((other) => sideOf(other) === sideOf(side)).length;
  }

  combatant(side: BattlerId): Combatant {
    const mon = buildCombatant(this.data, side, this.instance(side), this.state.volatile[side], { link: this.isLink });
    if (isKnockedOff(this.state, side)) mon.hold = NO_HOLD_EFFECT;
    return mon;
  }

  name(side: BattlerId): string {
    const instance = this.instance(side);
    return instance.nickname ?? speciesOf(this.data, instance).displayName;
  }

  /** gBattleMons[battler].hp: uma posição vazia guarda o Pokémon desmaiado, logo 0. */
  hp(side: BattlerId): number {
    if (!this.isPresent(side)) return 0;
    return this.combatant(side).hp;
  }

  isFainted(side: BattlerId): boolean {
    return this.hp(side) === 0;
  }

  abilityOnField(ability: string, requireAlive: boolean): boolean {
    return this.battlers().some((side) => {
      const mon = this.combatant(side);
      return mon.ability === ability && (!requireAlive || mon.hp > 0);
    });
  }

  weather(requireAlive = true): Weather | null {
    const current = this.state.weather;
    if (!current) return null;
    if (this.abilityOnField("cloud-nine", requireAlive) || this.abilityOnField("air-lock", requireAlive)) return null;
    return current.kind;
  }

  setHp(side: BattlerId, hp: number): void {
    this.instance(side).hp = hp;
  }

  damage(side: BattlerId, amount: number, cause: DamageCause, extra: { effectiveness?: number; critical?: boolean; quiet?: boolean } = {}): number {
    const mon = this.combatant(side);
    const dealt = Math.min(Math.max(amount, 0), mon.hp);
    const hp = mon.hp - dealt;
    recordBideDamage(this.state, side, amount, this.isDouble ? this.currentAttacker : null);
    this.setHp(side, hp);
    this.emit({
      type: "damage",
      side,
      amount: dealt,
      hp,
      maxHp: mon.maxHp,
      effectiveness: extra.effectiveness ?? 1,
      critical: extra.critical ?? false,
      cause,
      ...(extra.quiet ? { quiet: true as const } : {}),
    });
    if (side === "foe") this.breakRaidBar(dealt, hp, mon.maxHp);
    return dealt;
  }

  /** Raid (SlideDex): soma o que o jogador tirou e, com a barra vazia, põe a próxima no lugar (o chefe só desmaia na última). */
  private breakRaidBar(dealt: number, hp: number, maxHp: number): void {
    const raid = raidOf(this.state);
    if (!raid) return;
    raid.dealt += dealt;
    if (hp > 0 || raid.bars === 0) return;
    raid.bars--;
    this.setHp("foe", maxHp);
    this.emit({ type: "heal", side: "foe", amount: maxHp, hp: maxHp, maxHp, cause: "raid", quiet: true });
    this.message(raid.bars ? "raid-bar-broken" : "raid-last-bar", { side: "foe", bars: raid.bars + 1 });
  }

  heal(side: BattlerId, amount: number, cause: string, quiet = false): number {
    const mon = this.combatant(side);
    if (mon.hp === 0 && cause !== "revive") return 0;
    const healed = Math.min(Math.max(amount, 0), mon.maxHp - mon.hp);
    const hp = mon.hp + healed;
    this.setHp(side, hp);
    this.emit({ type: "heal", side, amount: healed, hp, maxHp: mon.maxHp, cause, ...(quiet ? { quiet: true as const } : {}) });
    return healed;
  }

  checkFaint(side: BattlerId): boolean {
    if (this.fainted.has(side) || !this.isPresent(side) || !this.isFainted(side)) return this.fainted.has(side);
    this.fainted.add(side);
    this.releaseHeldBy(side);
    const instance = this.instance(side);
    instance.status = null;
    this.setSleepTurns(side, 0);
    // ShouldSkipFriendshipChange: no Battle Frontier a amizade não muda
    const friendly = !frontierOf(this.state);
    if (friendly && side === "player" && !isTrainerState(this.state)) {
      const foeLevel = this.state.wild.level;
      adjustFriendship(this.data, instance, foeLevel > instance.level && foeLevel - instance.level > 29 ? "faint-large" : "faint-small");
    }
    const state = this.state;
    if (isTrainerState(state) && state.npc && sideOf(side) === "player") {
      // Cmd_tryfaintmon: HITMARKER_PLAYER_FAINTED + AdjustFriendshipOnBattleFaint (nível do oponente da esquerda, ou o maior dos dois na dupla).
      state.npc.playerFainted = true;
      const foes = (this.isDouble ? (["foe", "foe2"] as const) : (["foe"] as const)).filter((foe) => this.isPresent(foe));
      const foeLevel = Math.max(0, ...foes.map((foe) => this.instance(foe).level));
      if (friendly) adjustFriendship(this.data, instance, foeLevel > instance.level && foeLevel - instance.level > 29 ? "faint-large" : "faint-small");
    }
    this.emit({ type: "faint", side, partyIndex: this.partyIndex(side) });
    return true;
  }

  /** FaintClearSetData (battle_main.c:2444-2452): quem estava preso, apaixonado ou enrolado por este batalhador fica livre. */
  releaseHeldBy(side: BattlerId): void {
    for (const other of this.battlers()) {
      if (other === side) continue;
      const volatile = this.state.volatile[other];
      if (volatile.trappedBy === side) volatile.trappedBy = null;
      if (volatile.infatuatedWith === side) volatile.infatuatedWith = null;
      if (volatile.wrap?.by === side) volatile.wrap = null;
    }
  }

  /** Na dupla, guarda o que gBattleMons ainda terá se a posição de quem desmaiou ficar vazia. cleared = o Cmd_getexp apagou habilidade e item. */
  noteFainted(side: BattlerId, cleared = true): void {
    if (!this.isDouble) return;
    const mon = this.combatant(side);
    const moves = battleMoves(this.data, this.state, side).map((slot) => slot.move);
    this.state.absent = { ...this.state.absent, [side]: { speed: mon.stats.speed, moves, kept: cleared ? null : { ability: mon.ability, hold: mon.hold } } };
  }

  /** Cmd_checkteamslost: algum dos lados não tem mais ninguém de pé. */
  teamsLost(): boolean {
    return this.teamLost("player") || this.teamLost("foe");
  }

  /** Na batalha com o Steven, os Pokémon dele não contam; o parceiro do Battle Frontier segue sozinho. */
  teamLost(side: Side): boolean {
    const state = this.state;
    const wiped = (party: readonly PokemonInstance[]) => party.every((instance) => currentHp(this.data, instance) === 0);
    if (!isTrainerState(state)) return wiped(side === "player" ? state.party : [state.wild]);
    return state.trainers.every((trainer, index) => trainer.side !== side || (index === state.npc?.partner && !state.npc.frontier) || wiped(trainer.party));
  }

  asRng(): Rng {
    return {
      next32: () => (this.random() << 16) >>> 0,
    };
  }

  sleepTurns(side: BattlerId): number {
    const state = this.state;
    if (isTrainerState(state)) {
      const position = positionOf(state, side);
      return state.trainers[position.trainer]!.sleepTurns[position.partyIndex] ?? 0;
    }
    return side === "foe" ? state.sleepTurns.foe : (state.sleepTurns.party[state.active] ?? 0);
  }

  /** saved = false: o desconto fica só em campo (gBattleMons) e a equipe guarda a contagem anterior. */
  setSleepTurns(side: BattlerId, turns: number, saved = true): void {
    const state = this.state;
    const volatile = state.volatile[side];
    if (saved) {
      delete volatile.partySleepTurns;
      this.instance(side).sleepTurns = turns || null;
    } else volatile.partySleepTurns ??= this.sleepTurns(side);
    if (isTrainerState(state)) {
      const position = positionOf(state, side);
      state.trainers[position.trainer]!.sleepTurns[position.partyIndex] = turns;
      return;
    }
    if (side === "foe") state.sleepTurns.foe = turns;
    else state.sleepTurns.party[state.active] = turns;
  }

  /** Quem sai de campo volta à contagem de sono da equipe. */
  restorePartySleep(side: BattlerId): void {
    const turns = this.state.volatile[side].partySleepTurns;
    if (turns !== undefined && this.instance(side).status === "sleep") this.setSleepTurns(side, turns);
  }

  setStatus(side: BattlerId, status: MajorStatus, cause?: string, quiet = false): void {
    const instance = this.instance(side);
    instance.status = status;
    if (status === "sleep") this.setSleepTurns(side, (this.random() & 3) + 2);
    if (status === "toxic") this.state.volatile[side].toxicCounter = 0;
    this.emit({ type: "status", side, status, ...(cause ? { cause } : {}), ...(quiet ? { quiet: true as const } : {}) });
  }

  cureStatus(side: BattlerId, quiet = false): MajorStatus | null {
    const instance = this.instance(side);
    const status = instance.status;
    if (!status) return null;
    instance.status = null;
    if (status === "sleep") this.setSleepTurns(side, 0);
    if (status === "toxic") this.state.volatile[side].toxicCounter = 0;
    this.emit({ type: "status-cured", side, status, ...(quiet ? { quiet: true as const } : {}) });
    return status;
  }

  setMoveEffect(effect: MoveEffect, options: MoveEffectOptions): MoveEffectOutcome {
    const none: MoveEffectOutcome = { applied: false, doesntAffect: false };
    const effectSide = options.affectsUser ? options.attacker : options.target;
    const mon = this.combatant(effectSide);
    const forced = options.primary || options.certain;

    if (mon.ability === "shield-dust" && !options.fromAbility && !options.primary && SHIELD_DUST_BLOCKS.has(effect.type)) return none;
    if (
      this.state.sides[sideOf(effectSide)].safeguard > 0 &&
      !options.fromAbility &&
      !options.primary &&
      SAFEGUARD_BLOCKS.has(effect.type)
    ) {
      return none;
    }
    if (mon.hp === 0 && effect.type !== "payday") return none;
    if (!options.affectsUser && hasSubstitute(this.state, effectSide)) return none;

    switch (effect.type) {
      case "payday": {
        scatterPayDay(this, options.attacker);
        this.message("coins-scattered", { side: options.attacker });
        return { applied: true, doesntAffect: false };
      }
      case "remove-paralysis": {
        if (mon.instance.status !== "paralysis") return none;
        this.cureStatus(effectSide);
        return { applied: true, doesntAffect: false };
      }
      case "rapid-spin": {
        // Cmd_rapidspinfree volta para si mesmo (BattleScriptPushCursor) depois de cada script: solta Wrap, Leech Seed e Spikes, nessa ordem.
        const volatile = mon.volatile;
        const side = this.state.sides[sideOf(effectSide)];
        let applied = false;
        if (volatile.wrap) {
          this.message("freed-from-wrap", { side: effectSide, move: volatile.wrap.move });
          volatile.wrap = null;
          applied = true;
        }
        if (volatile.seededBy) {
          volatile.seededBy = null;
          this.message("freed-from-leech-seed", { side: effectSide });
          applied = true;
        }
        if (side.spikes) {
          side.spikes = 0;
          this.message("spikes-blown-away", { side: effectSide });
          applied = true;
        }
        return applied ? { applied: true, doesntAffect: false } : none;
      }
      case "status":
        return this.applyMajorStatus(effect.status, effectSide, mon, forced, options);
      case "confusion": {
        if (mon.ability === "own-tempo" || mon.volatile.confusion > 0) return none;
        mon.volatile.confusion = (this.random() % 4) + 2;
        this.emit({ type: "confused", side: effectSide });
        return { applied: true, doesntAffect: false };
      }
      case "flinch": {
        if (mon.ability === "inner-focus") {
          if (forced) this.emit({ type: "ability", side: effectSide, ability: mon.ability, message: "flinch-prevented" });
          return none;
        }
        if (this.turnOrder.indexOf(effectSide) > this.currentAction) {
          mon.volatile.flinched = true;
        }
        return { applied: true, doesntAffect: false };
      }
      case "wrap": {
        if (mon.volatile.wrap) return none;
        mon.volatile.wrap = { turns: (this.random() & 3) + 3, move: options.move ?? "wrap", by: options.attacker };
        this.message("wrap-start", { move: options.move ?? "wrap" });
        return { applied: true, doesntAffect: false };
      }
      case "stat": {
        const applied = this.changeStat(effectSide, effect.stat, effect.stages, {
          certain: options.certain,
          allowMessages: false,
          notProtectAffected: true,
          byOpponent: !options.affectsUser,
        });
        return { applied, doesntAffect: false };
      }
      case "tri-attack": {
        if (mon.instance.status) return none;
        const status = (["burn", "freeze", "paralysis"] as const)[this.random() % 3]!;
        return this.setMoveEffect({ type: "status", status }, { ...options, primary: false, certain: false });
      }
      case "stats": {
        let applied = false;
        for (const change of effect.changes) {
          applied =
            this.changeStat(effectSide, change.stat, change.stages, {
              certain: options.certain,
              allowMessages: true,
              notProtectAffected: true,
              byOpponent: !options.affectsUser,
            }) || applied;
        }
        return { applied, doesntAffect: false };
      }
      case "all-stats-up": {
        // BattleScript_AllStatsUp: com os cinco no máximo não faz nada; senão cada um tem a sua frase, até "não pode aumentar mais"
        if ((["attack", "defense", "speed", "spAttack", "spDefense"] as const).every((stat) => mon.volatile.stages[stat] === MAX_STAT_STAGE)) return none;
        for (const stat of ["attack", "defense", "speed", "spAttack", "spDefense"] as const) {
          this.changeStat(effectSide, stat, 1, { certain: true, allowMessages: true, notProtectAffected: true });
        }
        return { applied: true, doesntAffect: false };
      }
      case "recoil": {
        const attacker = this.combatant(options.attacker);
        const recoil = Math.max(Math.trunc((options.hpDealt ?? 0) / effect.divisor), 1);
        if (options.move !== "struggle" && attacker.ability === "rock-head") return { applied: false, doesntAffect: false };
        this.damage(options.attacker, recoil, "recoil");
        this.checkFaint(options.attacker);
        return { applied: true, doesntAffect: false };
      }
    }
  }

  private applyMajorStatus(
    status: MajorStatus,
    side: BattlerId,
    mon: Combatant,
    forced: boolean,
    options: MoveEffectOptions,
  ): MoveEffectOutcome {
    const none: MoveEffectOutcome = { applied: false, doesntAffect: false };
    const holder = options.affectsUser ? options.target : options.attacker;
    const ability = options.statusCause ?? "synchronize";
    const blocked = (reason: string): MoveEffectOutcome => {
      this.emit({ type: "status-blocked", side, status, reason, ...(options.fromAbility ? { source: { side: holder, ability } } : {}) });
      return none;
    };
    const current = mon.instance.status;
    switch (status) {
      case "sleep":
        if (uproarKeepsAwake(this.state, mon.ability)) return none;
        if (current) return none;
        if (mon.ability === "vital-spirit" || mon.ability === "insomnia") return none;
        break;
      case "poison":
        if (mon.ability === "immunity" && forced) return blocked("immunity");
        if ((hasType(mon, "poison") || hasType(mon, "steel")) && options.fromAbility && forced) return blocked("type");
        if (hasType(mon, "poison") || hasType(mon, "steel") || current || mon.ability === "immunity") return none;
        break;
      case "burn":
        if (mon.ability === "water-veil" && forced) return blocked("water-veil");
        if (hasType(mon, "fire") && options.fromAbility && forced) return blocked("type");
        if (hasType(mon, "fire") || mon.ability === "water-veil" || current) return none;
        break;
      case "freeze":
        if (this.weather() === "sun" || hasType(mon, "ice") || current || mon.ability === "magma-armor") return none;
        break;
      case "paralysis":
        if (mon.ability === "limber") return forced ? blocked("limber") : none;
        if (current) return none;
        break;
      case "toxic":
        if (mon.ability === "immunity" && forced) return blocked("immunity");
        if ((hasType(mon, "poison") || hasType(mon, "steel")) && options.fromAbility && forced) return blocked("type");
        if (current) return none;
        if (hasType(mon, "poison") || hasType(mon, "steel")) return { applied: false, doesntAffect: true };
        if (mon.ability === "immunity") return none;
        break;
    }
    this.setStatus(side, status, options.fromAbility ? ability : undefined, options.fromAbility);
    // gGotPoisonedStringIds etc. com B_MSG_STATUSED_BY_ABILITY: "X's STATIC paralyzed Y!" no lugar da frase do status
    if (options.fromAbility) this.emit({ type: "ability", side: holder, ability, message: "status-inflicted", target: side, status });
    onMajorStatusSet(this.state, side, status);
    if (
      !options.fromAbility &&
      !options.affectsUser &&
      (status === "poison" || status === "toxic" || status === "paralysis" || status === "burn") &&
      mon.ability === "synchronize"
    ) {
      this.setMoveEffect(
        { type: "status", status: status === "toxic" ? "poison" : status },
        { attacker: side, target: options.attacker, primary: true, certain: false, affectsUser: false, fromAbility: true },
      );
    }
    return { applied: true, doesntAffect: false };
  }

  changeStat(side: BattlerId, stat: BattleStat, delta: number, options: StatChangeOptions = {}): boolean {
    const mon = this.combatant(side);
    const stages = mon.volatile.stages;
    if (delta < 0) {
      const byOpponent = options.byOpponent ?? true;
      if (byOpponent && this.state.sides[sideOf(side)].mist > 0 && !options.certain) {
        if (options.allowMessages) this.message("mist-protected", { side });
        return false;
      }
      if (byOpponent && !options.notProtectAffected && mon.volatile.protected) {
        if (options.allowMessages) this.message("protected", { side });
        return false;
      }
      if (byOpponent && (mon.ability === "clear-body" || mon.ability === "white-smoke") && !options.certain) {
        if (options.allowMessages) this.emit({ type: "ability", side, ability: mon.ability, message: "stat-loss-prevented" });
        return false;
      }
      if (byOpponent && mon.ability === "keen-eye" && !options.certain && stat === "accuracy") {
        if (options.allowMessages) this.emit({ type: "ability", side, ability: mon.ability, message: "stat-loss-prevented", stat });
        return false;
      }
      if (byOpponent && mon.ability === "hyper-cutter" && !options.certain && stat === "attack") {
        if (options.allowMessages) this.emit({ type: "ability", side, ability: mon.ability, message: "stat-loss-prevented", stat });
        return false;
      }
      if (byOpponent && mon.ability === "shield-dust" && !options.allowMessages) return false;
    }
    const before = stages[stat];
    const capped = delta < 0 ? before === MIN_STAT_STAGE : before === MAX_STAT_STAGE;
    stages[stat] = Math.min(Math.max(before + delta, MIN_STAT_STAGE), MAX_STAT_STAGE);
    if (capped && delta > 0 && !options.allowMessages) return false;
    this.emit({ type: "stat-change", side, stat, stages: delta, capped, ...(options.quiet ? { quiet: true as const } : {}) });
    return !capped;
  }

  escapeCheck(side: BattlerId): EscapeCheck {
    const mon = this.combatant(side);
    const other = this.combatant(opposite(side));
    if (mon.hold.effect === "CAN_ALWAYS_RUN") return { result: "success", side, item: mon.instance.heldItem ?? undefined };
    if (mon.ability === "run-away") return { result: "success", side, ability: "run-away" };
    if (other.ability === "shadow-tag") return { result: "failure", side: other.side, ability: "shadow-tag" };
    if (other.ability === "arena-trap" && mon.ability !== "levitate" && !hasType(mon, "flying")) {
      return { result: "failure", side: other.side, ability: "arena-trap" };
    }
    if (other.ability === "magnet-pull" && hasType(mon, "steel")) return { result: "failure", side: other.side, ability: "magnet-pull" };
    if (mon.volatile.wrap || mon.volatile.trappedBy || isRooted(this.state, side)) return { result: "forbidden", side };
    return { result: "success", side };
  }

  typeOf(side: BattlerId): [PokemonType, PokemonType] {
    return this.combatant(side).types;
  }
}
