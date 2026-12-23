import { aiScript, itemHoldEffectById, type AiDialect } from "./constants.js";
import { BATTLER_AT, type AiWorld } from "./view.js";
import { judgedOut } from "../arena.js";
import { compareBattlers } from "../actions.js";
import { choiceLockedMove } from "../held-items.js";
import { isMoveUsable } from "../effects/multiturn.js";
import { battleMoves } from "../battlemon.js";

/** battle_ai_script_commands.c */
const AI_ACTION_DONE = 1 << 0;
const AI_ACTION_FLEE = 1 << 1;
const AI_ACTION_WATCH = 1 << 2;
const AI_ACTION_DO_NOT_ATTACK = 1 << 3;
export const AI_CHOICE_FLEE = 4;
export const AI_CHOICE_WATCH = 5;

const AI_TARGET = 0;
const AI_USER = 1;
const AI_TARGET_PARTNER = 2;
const AI_USER_PARTNER = 3;

/**
 * Limite de comandos por golpe considerado. Os nops (0x2A, 0x2B, 0x32, 0x33, 0x52..0x57) não avançam o ponteiro e
 * travariam o jogo; aqui a avaliação daquele golpe termina (aproximação documentada, nenhum script vanilla os usa).
 */
const MAX_STEPS = 100_000;

/** struct AI_ThinkingStruct */
export interface AiThinking {
  movesetIndex: number;
  moveConsidered: number;
  /** s8 */
  score: number[];
  /** u32 */
  funcResult: number;
  aiFlags: number;
  aiAction: number;
  aiLogicId: number;
  simulatedRNG: number[];
}

function s8(value: number): number {
  return (value << 24) >> 24;
}

/** Contexto de uma chamada da IA: sBattler_AI, gBattlerTarget, gCurrentMove e a pilha AI_ScriptsStack. */
export class AiScriptRunner {
  readonly dialect: AiDialect;
  readonly bytes: Uint8Array;
  readonly table: readonly number[];
  thinking: AiThinking = { movesetIndex: 0, moveConsidered: 0, score: [0, 0, 0, 0], funcResult: 0, aiFlags: 0, aiAction: 0, aiLogicId: 0, simulatedRNG: [0, 0, 0, 0] };
  /** gBattlerTarget */
  target = 0;
  /** gCurrentMove: os comandos de dano o sobrescrevem (o Emerald restaura no fim de BattleAI_ChooseMoveOrAction, o FRLG não). */
  currentMove: number;
  private ptr = 0;
  private stack: number[] = [];

  constructor(
    readonly world: AiWorld,
    /** sBattler_AI (Emerald) / gBattlerAttacker (FRLG) = gActiveBattler */
    readonly ai: number,
  ) {
    this.dialect = world.dialect;
    const script = aiScript(this.dialect);
    this.bytes = script.bytes;
    this.table = script.table;
    this.currentMove = world.npc.currentMove;
  }

  private random(): number {
    return this.world.core.random();
  }

  private u8(offset: number): number {
    return this.bytes[offset] ?? 0;
  }

  /** T1_READ_16 (leitura byte a byte, sem alinhamento). */
  private u16(offset: number): number {
    return this.u8(offset) | (this.u8(offset + 1) << 8);
  }

  /** T1_READ_32 / T1_READ_PTR: os ponteiros do script são offsets dentro dos bytes montados. */
  private u32(offset: number): number {
    return (this.u8(offset) | (this.u8(offset + 1) << 8) | (this.u8(offset + 2) << 16) | (this.u8(offset + 3) << 24)) >>> 0;
  }

  /**
   * *(u16 *)(gAIScriptPtr + 2) sem BUGFIX: um LDRH em endereço ímpar no ARM7TDMI lê a meia-palavra alinhada e rotaciona
   * 8 bits, então o valor comparado com o golpe é (h >> 8) | ((h & 0xFF) << 24).
   */
  private unalignedU16(offset: number): number {
    if ((offset & 1) === 0) return this.u16(offset);
    const h = this.u8(offset - 1) | (this.u8(offset) << 8);
    return ((h >>> 8) | ((h & 0xff) << 24)) >>> 0;
  }

  private jump(offset: number): void {
    this.ptr = this.u32(offset);
  }

  private branch(condition: boolean, pointerAt: number, size: number): void {
    if (condition) this.jump(this.ptr + pointerAt);
    else this.ptr += size;
  }

  private battlerFor(code: number): number {
    return code === AI_USER ? this.ai : this.target;
  }

  /** BattleAI_GetWantedBattler (Emerald). */
  private wantedBattler(code: number): number {
    switch (code) {
      case AI_USER:
        return this.ai;
      case AI_USER_PARTNER:
        return this.ai ^ 2;
      case AI_TARGET_PARTNER:
        return this.target ^ 2;
      default:
        return this.target;
    }
  }

  // ---------------------------------------------------------------------------------------------
  // BattleAI_SetupAIData / BattleAI_ChooseMoveOrAction / BattleAI_DoAIProcessing

  /**
   * BattleAI_SetupAIData: score 100 nos golpes (Emerald só nos bits de defaultScoreMoves), zera os que
   * CheckMoveLimitations proíbe, sorteia simulatedRNG (100 - Random() % 16) e o alvo.
   */
  /** defaultScoreMoves: os golpes que podem ser escolhidos (o Battle Palace só passa os do grupo sorteado). */
  setup(aiFlags: number, defaultScoreMoves = 0b1111): void {
    const world = this.world;
    const battler = world.battlerId(this.ai);
    const score = [0, 1, 2, 3].map((slot) => (defaultScoreMoves & (1 << slot) ? 100 : 0));
    const slots = battleMoves(world.core.data, world.core.state, battler);
    const simulatedRNG = [0, 0, 0, 0];
    for (let i = 0; i < 4; i++) {
      const slot = slots[i];
      const limited = !slot || !isMoveUsable(world.core, battler, i) || choiceLockedMove(world.core, battler, slot.move) !== null;
      if (limited) score[i] = 0;
      simulatedRNG[i] = 100 - (this.random() % 16);
    }
    this.thinking = { movesetIndex: 0, moveConsidered: 0, score, funcResult: 0, aiFlags: aiFlags >>> 0, aiAction: 0, aiLogicId: 0, simulatedRNG };
    this.stack = [];
    if (world.isDouble) {
      if (this.dialect === "emerald") this.target = (this.random() & 2) + ((this.ai & 1) ^ 1);
      else this.target = this.random() & 2;
      if (world.isAbsent(this.target)) this.target ^= 2;
    } else {
      this.target = this.ai ^ 1;
    }
  }

  /** RecordLastUsedMoveByTarget */
  recordLastUsedMoveByTarget(): void {
    const history = this.world.npc.history.usedMoves;
    const last = this.world.lastMove(this.target);
    if (this.dialect === "emerald") {
      const base = this.target * 8;
      for (let i = 0; i < 4; i++) {
        if (history[base + i] === last) break;
        if (history[base + i] === 0) {
          history[base + i] = last;
          break;
        }
      }
      return;
    }
    const base = (this.target >> 1) * 8;
    for (let i = 0; i < 8; i++) {
      if (history[base + i] === 0) {
        history[base + i] = last;
        break;
      }
    }
  }

  /** Laço das flags: cada bit ligado roda gBattleAI_ScriptsTable[aiLogicId] para os 4 golpes. */
  runFlags(): void {
    const thinking = this.thinking;
    let flags = thinking.aiFlags >>> 0;
    thinking.aiLogicId = 0;
    thinking.movesetIndex = 0;
    while (flags !== 0) {
      if (flags & 1) this.process();
      flags >>>= 1;
      thinking.aiLogicId++;
      thinking.movesetIndex = 0;
    }
    thinking.aiFlags = 0;
  }

  /** BattleAI_DoAIProcessing */
  private process(): void {
    const thinking = this.thinking;
    const mon = this.world.mon(this.ai);
    for (;;) {
      this.ptr = this.table[thinking.aiLogicId] ?? 0;
      thinking.moveConsidered = mon.pp[thinking.movesetIndex] === 0 ? 0 : (mon.moves[thinking.movesetIndex] ?? 0);
      if (thinking.moveConsidered !== 0) {
        let steps = 0;
        while (!(thinking.aiAction & AI_ACTION_DONE)) {
          if (++steps > MAX_STEPS) {
            thinking.aiAction |= AI_ACTION_DONE;
            break;
          }
          this.step();
        }
      } else {
        thinking.score[thinking.movesetIndex] = 0;
        thinking.aiAction |= AI_ACTION_DONE;
      }
      thinking.movesetIndex++;
      thinking.aiAction &= ~AI_ACTION_DONE;
      if (!(thinking.movesetIndex < 4 && !(thinking.aiAction & AI_ACTION_DO_NOT_ATTACK))) return;
    }
  }

  /** Escolha entre os melhores scores (Emerald testa == antes de <; Ruby/FRLG testam < antes de ==). */
  pickBest(): { index: number; best: number } {
    const thinking = this.thinking;
    const moves = this.world.mon(this.ai).moves;
    const current: number[] = [thinking.score[0]! & 0xff];
    const considered: number[] = [0];
    let count = 1;
    for (let i = 1; i < 4; i++) {
      const score = thinking.score[i]!;
      if (this.dialect === "emerald") {
        if (moves[i] === 0) continue;
        if (current[0] === score) {
          current[count] = score;
          considered[count++] = i;
        }
        if (current[0]! < score) {
          count = 1;
          current[0] = score;
          considered[0] = i;
        }
      } else {
        if (current[0]! < score) {
          count = 1;
          current[0] = score;
          considered[0] = i;
        }
        if (current[0] === score) {
          current[count] = score;
          considered[count++] = i;
        }
      }
    }
    return { index: considered[this.random() % count]!, best: current[0]! };
  }

  get fled(): boolean {
    return (this.thinking.aiAction & AI_ACTION_FLEE) !== 0;
  }

  get watched(): boolean {
    return (this.thinking.aiAction & AI_ACTION_WATCH) !== 0;
  }

  // ---------------------------------------------------------------------------------------------
  // Comandos (sBattleAICmdTable)

  private step(): void {
    const opcode = this.u8(this.ptr);
    const world = this.world;
    const thinking = this.thinking;
    const p = this.ptr;
    const arg = (n: number) => this.u8(p + n);
    switch (opcode) {
      case 0x00: // if_random_less_than
        return this.branch(this.random() % 256 < arg(1), 2, 6);
      case 0x01: // if_random_greater_than
        return this.branch(this.random() % 256 > arg(1), 2, 6);
      case 0x02: // if_random_equal
        return this.branch(this.random() % 256 === arg(1), 2, 6);
      case 0x03: // if_random_not_equal
        return this.branch(this.random() % 256 !== arg(1), 2, 6);
      case 0x04: {
        // score: soma o byte (u8) ao s8 e trava em 0
        const index = thinking.movesetIndex;
        let score = s8(thinking.score[index]! + arg(1));
        if (score < 0) score = 0;
        thinking.score[index] = score;
        this.ptr += 2;
        return;
      }
      case 0x05:
      case 0x06:
      case 0x07:
      case 0x08: {
        const mon = world.mon(this.battlerFor(arg(1)));
        const percent = mon.maxHp === 0 ? 0 : Math.trunc((100 * mon.hp) / mon.maxHp) >>> 0;
        const value = arg(2);
        const ok = opcode === 0x05 ? percent < value : opcode === 0x06 ? percent > value : opcode === 0x07 ? percent === value : percent !== value;
        return this.branch(ok, 3, 7);
      }
      case 0x09:
      case 0x0a:
      case 0x0b:
      case 0x0c:
      case 0x0d:
      case 0x0e: {
        const battler = this.battlerFor(arg(1));
        const mask = this.u32(p + 2);
        const mon = world.mon(battler);
        const status = opcode <= 0x0a ? mon.status1 : opcode <= 0x0c ? mon.status2 : mon.status3;
        const has = (status & mask) !== 0;
        return this.branch(opcode % 2 === 1 ? has : !has, 6, 10);
      }
      case 0x0f:
      case 0x10: {
        const battler = this.battlerFor(arg(1));
        const has = (world.sideStatus(battler) & this.u32(p + 2)) !== 0;
        return this.branch(opcode === 0x0f ? has : !has, 6, 10);
      }
      case 0x11:
        return this.branch(thinking.funcResult < arg(1), 2, 6);
      case 0x12:
        return this.branch(thinking.funcResult > arg(1), 2, 6);
      case 0x13:
        return this.branch(thinking.funcResult === arg(1), 2, 6);
      case 0x14:
        return this.branch(thinking.funcResult !== arg(1), 2, 6);
      case 0x15:
      case 0x16:
      case 0x17:
      case 0x18: {
        const value = this.u8(this.u32(p + 1));
        const r = thinking.funcResult;
        const ok = opcode === 0x15 ? r < value : opcode === 0x16 ? r > value : opcode === 0x17 ? r === value : r !== value;
        return this.branch(ok, 5, 9);
      }
      case 0x19:
        return this.branch(thinking.moveConsidered === this.u16(p + 1), 3, 7);
      case 0x1a:
        return this.branch(thinking.moveConsidered !== this.u16(p + 1), 3, 7);
      case 0x1b:
      case 0x1c: {
        let list = this.u32(p + 1);
        let found = false;
        while (this.u8(list) !== 0xff) {
          if (thinking.funcResult === this.u8(list)) {
            found = true;
            break;
          }
          list++;
        }
        return this.branch(opcode === 0x1b ? found : !found, 5, 9);
      }
      case 0x1d:
      case 0x1e: {
        let list = this.u32(p + 1);
        let found = false;
        while (this.u16(list) !== 0xffff) {
          if (thinking.funcResult === this.u16(list)) {
            found = true;
            break;
          }
          list += 2;
        }
        return this.branch(opcode === 0x1d ? found : !found, 5, 9);
      }
      case 0x1f:
      case 0x20: {
        const moves = world.mon(this.ai).moves;
        const has = moves.some((move) => move !== 0 && world.movePower(move) !== 0);
        return this.branch(opcode === 0x1f ? has : !has, 1, 5);
      }
      case 0x21: // get_turn_count
        thinking.funcResult = world.turnCounter();
        this.ptr += 1;
        return;
      case 0x22: {
        // get_type
        const which = arg(1);
        const c = (name: string) => world.c(name);
        if (which === c("AI_TYPE1_USER")) thinking.funcResult = world.mon(this.ai).types[0];
        else if (which === c("AI_TYPE1_TARGET")) thinking.funcResult = world.mon(this.target).types[0];
        else if (which === c("AI_TYPE2_USER")) thinking.funcResult = world.mon(this.ai).types[1];
        else if (which === c("AI_TYPE2_TARGET")) thinking.funcResult = world.mon(this.target).types[1];
        else if (which === c("AI_TYPE_MOVE")) thinking.funcResult = world.moveType(thinking.moveConsidered);
        this.ptr += 2;
        return;
      }
      case 0x23: // get_considered_move_power
        thinking.funcResult = world.movePower(thinking.moveConsidered);
        this.ptr += 1;
        return;
      case 0x24:
        this.getHowPowerful();
        this.ptr += 1;
        return;
      case 0x25: // get_last_used_battler_move
        thinking.funcResult = world.lastMove(arg(1) === AI_USER ? this.ai : this.target);
        this.ptr += 2;
        return;
      case 0x26: // if_equal_
        return this.branch(arg(1) === thinking.funcResult, 2, 6);
      case 0x27: // if_not_equal_
        return this.branch(arg(1) !== thinking.funcResult, 2, 6);
      case 0x28:
      case 0x29: {
        // if_user_goes / if_user_doesnt_go: GetWhoStrikesFirst(ai, target, TRUE)
        const who = compareBattlers(world.core, world.battlerId(this.ai), world.battlerId(this.target), world.state.randomTurnNumber, 0, 0);
        return this.branch(opcode === 0x28 ? who === arg(1) : who !== arg(1), 2, 6);
      }
      case 0x2c:
        this.countUsablePartyMons(arg(1));
        this.ptr += 2;
        return;
      case 0x2d: // get_considered_move
        thinking.funcResult = thinking.moveConsidered;
        this.ptr += 1;
        return;
      case 0x2e: // get_considered_move_effect
        thinking.funcResult = world.moveEffect(thinking.moveConsidered);
        this.ptr += 1;
        return;
      case 0x2f:
        this.getAbility(arg(1));
        this.ptr += 2;
        return;
      case 0x30:
        this.getHighestTypeEffectiveness();
        this.ptr += 1;
        return;
      case 0x31: {
        const damage = this.effectivenessOf(thinking.moveConsidered) & 0xff;
        return this.branch(damage === arg(1), 2, 6);
      }
      case 0x34:
        return this.statusInParty(false);
      case 0x35:
        return this.statusInParty(true);
      case 0x36: {
        // get_weather: sem clima o funcResult não muda (bug documentado no decomp)
        const weather = world.weatherFlags();
        const c = (name: string) => world.c(name);
        if (weather & c("B_WEATHER_RAIN")) thinking.funcResult = 1;
        if (weather & c("B_WEATHER_SANDSTORM")) thinking.funcResult = 2;
        if (weather & c("B_WEATHER_SUN")) thinking.funcResult = 0;
        if (weather & (this.dialect === "emerald" ? c("B_WEATHER_HAIL") : c("B_WEATHER_HAIL_TEMPORARY"))) thinking.funcResult = 3;
        this.ptr += 1;
        return;
      }
      case 0x37:
        return this.branch(world.moveEffect(thinking.moveConsidered) === arg(1), 2, 6);
      case 0x38:
        return this.branch(world.moveEffect(thinking.moveConsidered) !== arg(1), 2, 6);
      case 0x39:
      case 0x3a:
      case 0x3b:
      case 0x3c: {
        const stage = world.mon(this.battlerFor(arg(1))).statStages[arg(2)] ?? 6;
        const value = arg(3);
        const ok = opcode === 0x39 ? stage < value : opcode === 0x3a ? stage > value : opcode === 0x3b ? stage === value : stage !== value;
        return this.branch(ok, 4, 8);
      }
      case 0x3d:
      case 0x3e:
        return this.canFaint(opcode === 0x3d);
      case 0x3f:
      case 0x40:
        return this.hasMove(opcode === 0x3f);
      case 0x41:
      case 0x42:
        return this.hasMoveWithEffect(opcode === 0x41);
      case 0x43: {
        const disable = world.disable(this.battlerFor(arg(1)));
        if (arg(2) === 0) return this.branch(disable.disabledMove !== 0, 3, 7);
        if (arg(2) !== 1) {
          this.ptr += 7;
          return;
        }
        return this.branch(disable.encoredMove !== 0, 3, 7);
      }
      case 0x44: {
        const disable = world.disable(this.ai);
        if (arg(1) === 0) return this.branch(disable.disabledMove === thinking.moveConsidered, 2, 6);
        if (arg(1) === 1) return this.branch(disable.encoredMove === thinking.moveConsidered, 2, 6);
        this.ptr += 6;
        return;
      }
      case 0x45: // flee
        thinking.aiAction |= AI_ACTION_DONE | AI_ACTION_FLEE | AI_ACTION_DO_NOT_ATTACK;
        return;
      case 0x46: {
        // if_random_safari_flee: safariEscapeFactor = 0 fora da Zona Safári
        const roll = (this.random() % 100) & 0xff;
        return this.branch(roll < 0, 1, 5);
      }
      case 0x47: // watch
        thinking.aiAction |= AI_ACTION_DONE | AI_ACTION_WATCH | AI_ACTION_DO_NOT_ATTACK;
        return;
      case 0x48:
        this.getHoldEffect(arg(1));
        this.ptr += 2;
        return;
      case 0x49: // get_gender
        thinking.funcResult = world.mon(this.battlerFor(arg(1))).gender;
        this.ptr += 2;
        return;
      case 0x4a: // is_first_turn_for
        thinking.funcResult = world.disable(this.battlerFor(arg(1))).isFirstTurn;
        this.ptr += 2;
        return;
      case 0x4b: // get_stockpile_count
        thinking.funcResult = world.disable(this.battlerFor(arg(1))).stockpileCounter;
        this.ptr += 2;
        return;
      case 0x4c: // is_double_battle (BATTLE_TYPE_DOUBLE = 1)
        thinking.funcResult = world.isDouble ? 1 : 0;
        this.ptr += 1;
        return;
      case 0x4d: // get_used_held_item: byte baixo do u16
        thinking.funcResult = world.usedHeldItem(this.battlerFor(arg(1))) & 0xff;
        this.ptr += 2;
        return;
      case 0x4e:
        thinking.funcResult = world.moveType(thinking.funcResult);
        this.ptr += 1;
        return;
      case 0x4f:
        thinking.funcResult = world.movePower(thinking.funcResult);
        this.ptr += 1;
        return;
      case 0x50:
        thinking.funcResult = world.moveEffect(thinking.funcResult);
        this.ptr += 1;
        return;
      case 0x51: // get_protect_count
        thinking.funcResult = world.disable(this.battlerFor(arg(1))).protectUses;
        this.ptr += 2;
        return;
      case 0x58: // call
        this.stack.push(p + 5);
        this.jump(p + 1);
        return;
      case 0x59: // goto
        this.jump(p + 1);
        return;
      case 0x5a: // end
        if (this.stack.length > 0) this.ptr = this.stack.pop()!;
        else thinking.aiAction |= AI_ACTION_DONE;
        return;
      case 0x5b: {
        // if_level_cond / if_level_compare
        const user = world.mon(this.ai).level;
        const target = world.mon(this.target).level;
        if (arg(1) === 0) return this.branch(user > target, 2, 6);
        if (arg(1) === 1) return this.branch(user < target, 2, 6);
        if (arg(1) === 2) return this.branch(user === target, 2, 6);
        return; // outro valor: o decomp não avança (trava)
      }
      case 0x5c: // if_target_taunted
        return this.branch(world.disable(this.target).tauntTimer !== 0, 1, 5);
      case 0x5d: // if_target_not_taunted
        return this.branch(world.disable(this.target).tauntTimer === 0, 1, 5);
    }
    if (this.dialect === "emerald") {
      switch (opcode) {
        case 0x5e: // if_target_is_ally
          return this.branch((this.ai & 1) === (this.target & 1), 1, 5);
        case 0x5f: {
          // is_of_type
          const mon = world.mon(this.wantedBattler(arg(1)));
          thinking.funcResult = mon.types[0] === arg(2) || mon.types[1] === arg(2) ? 1 : 0;
          this.ptr += 3;
          return;
        }
        case 0x60:
          this.checkAbility(arg(1), arg(2));
          this.ptr += 3;
          return;
        case 0x61: // if_flash_fired
          return this.branch(world.flashFire(this.wantedBattler(arg(1))), 2, 6);
        case 0x62: {
          // if_holds_item: (itemLo | itemHi) sem BUGFIX
          const battler = this.wantedBattler(arg(1));
          const item = (battler & 1) === (this.ai & 1) ? world.mon(battler).item : world.npc.history.itemEffects[battler] ?? 0;
          return this.branch((arg(3) | arg(2)) === item, 4, 8);
        }
      }
    }
    // nops (0x2A, 0x2B, 0x32, 0x33, 0x52..0x57) e opcodes fora da tabela: o ponteiro não avança.
  }

  /** Cmd_get_how_powerful_move_is */
  private getHowPowerful(): void {
    const world = this.world;
    const thinking = this.thinking;
    const ignored = this.ignoredPowerfulEffects();
    const considered = thinking.moveConsidered;
    if (world.movePower(considered) > 1 && !ignored.has(world.moveEffect(considered))) {
      const moves = world.mon(this.ai).moves;
      const damages = [0, 0, 0, 0];
      for (let i = 0; i < 4; i++) {
        const move = moves[i]!;
        if (move !== 0 && !ignored.has(world.moveEffect(move)) && world.movePower(move) > 1) {
          this.currentMove = move;
          const base = world.calcDamage(this.ai, this.target, move);
          const typed = world.typeCalc(move, this.ai, this.target, base).damage;
          damages[i] = Math.trunc((typed * thinking.simulatedRNG[i]!) / 100);
          if (damages[i] === 0) damages[i] = 1;
        }
      }
      let i = 0;
      for (; i < 4; i++) if (damages[i]! > damages[thinking.movesetIndex]!) break;
      thinking.funcResult = i === 4 ? world.c("MOVE_MOST_POWERFUL") : world.c("MOVE_NOT_MOST_POWERFUL");
    } else {
      thinking.funcResult = 0;
    }
  }

  /** sIgnoredPowerfulMoveEffects (Emerald) / sDiscouragedPowerfulMoveEffects (FRLG): a mesma lista. */
  private ignoredPowerfulEffects(): Set<number> {
    const c = (name: string) => this.world.c(name);
    return new Set(
      ["EFFECT_EXPLOSION", "EFFECT_DREAM_EATER", "EFFECT_RAZOR_WIND", "EFFECT_SKY_ATTACK", "EFFECT_RECHARGE", "EFFECT_SKULL_BASH", "EFFECT_SOLAR_BEAM", "EFFECT_SPIT_UP", "EFFECT_FOCUS_PUNCH", "EFFECT_SUPERPOWER", "EFFECT_ERUPTION", "EFFECT_OVERHEAT"].map(c),
    );
  }

  /** Cmd_count_usable_party_mons / Cmd_count_alive_pokemon */
  private countUsablePartyMons(code: number): void {
    const world = this.world;
    const battler = code === AI_USER ? this.ai : this.target;
    const onField1 = world.fieldSlot(battler);
    const onField2 = world.isDouble ? world.fieldSlot(battler ^ 2) : onField1;
    let count = 0;
    world.sideParty(battler).forEach(({ slot, mon }) => {
      if (slot !== onField1 && slot !== onField2 && (mon.hp !== 0 || judgedOut(world.core.state, BATTLER_AT[battler]!, slot))) count++;
    });
    this.thinking.funcResult = count;
  }

  /** Cmd_get_ability */
  private getAbility(code: number): void {
    const world = this.world;
    const thinking = this.thinking;
    const battler = code === AI_USER ? this.ai : this.target;
    const mon = world.mon(battler);
    const history = world.npc.history.abilities;
    const guess = (): number => {
      if ([world.c("ABILITY_SHADOW_TAG"), world.c("ABILITY_MAGNET_PULL"), world.c("ABILITY_ARENA_TRAP")].includes(mon.ability)) return mon.ability;
      const [first, second] = mon.speciesAbilities;
      if (first !== 0) {
        if (second !== 0) return this.random() & 1 ? first : second;
        return first;
      }
      return second;
    };
    if (this.dialect === "emerald") {
      if (this.ai !== battler) {
        thinking.funcResult = history[battler] ? history[battler]! : guess();
        return;
      }
      thinking.funcResult = mon.ability;
      return;
    }
    if ((battler & 1) === 0) {
      thinking.funcResult = history[0] ? history[0]! : guess();
      return;
    }
    thinking.funcResult = mon.ability;
  }

  /** Cmd_check_ability (Emerald) */
  private checkAbility(code: number, wanted: number): void {
    const world = this.world;
    const battler = this.wantedBattler(code);
    const mon = world.mon(battler);
    let ability = wanted;
    if (code === AI_TARGET || code === AI_TARGET_PARTNER) {
      const recorded = world.npc.history.abilities[battler] ?? 0;
      if (recorded !== 0) {
        ability = recorded;
        this.thinking.funcResult = ability;
      } else if ([world.c("ABILITY_SHADOW_TAG"), world.c("ABILITY_MAGNET_PULL"), world.c("ABILITY_ARENA_TRAP")].includes(mon.ability)) {
        ability = mon.ability;
      } else if (mon.speciesAbilities[0] !== 0) {
        if (mon.speciesAbilities[1] !== 0) {
          ability = mon.speciesAbilities[0] !== ability && mon.speciesAbilities[1] !== ability ? mon.speciesAbilities[0] : 0;
        } else {
          ability = mon.speciesAbilities[0];
        }
      } else {
        ability = mon.speciesAbilities[1];
      }
    } else {
      ability = mon.ability;
    }
    if (ability === 0) this.thinking.funcResult = 2;
    else if (ability === wanted) this.thinking.funcResult = 1;
    else this.thinking.funcResult = 0;
  }

  /** gBattleMoveDamage = 40 -> TypeCalc -> mapeamento 120/240/30/15 (gMoveResultFlags nunca é atribuído sem BUGFIX). */
  private effectivenessOf(move: number): number {
    const world = this.world;
    this.currentMove = move;
    let damage = world.typeCalc(move, this.ai, this.target, world.c("AI_EFFECTIVENESS_x1")).damage;
    if (damage === 120) damage = world.c("AI_EFFECTIVENESS_x2");
    if (damage === 240) damage = world.c("AI_EFFECTIVENESS_x4");
    if (damage === 30) damage = world.c("AI_EFFECTIVENESS_x0_5");
    if (damage === 15) damage = world.c("AI_EFFECTIVENESS_x0_25");
    return damage;
  }

  /** Cmd_get_highest_type_effectiveness */
  private getHighestTypeEffectiveness(): void {
    const moves = this.world.mon(this.ai).moves;
    this.thinking.funcResult = 0;
    for (let i = 0; i < 4; i++) {
      this.currentMove = moves[i]!;
      if (moves[i] === 0) continue;
      const damage = this.effectivenessOf(moves[i]!);
      if (this.thinking.funcResult < damage) this.thinking.funcResult = damage;
    }
  }

  /** Cmd_if_status_in_party / Cmd_if_status_not_in_party (sem UBFIX: o "not" continua o laço e lê o ponteiro adiante). */
  private statusInParty(negated: boolean): void {
    const world = this.world;
    const code = this.u8(this.ptr + 1);
    let partyOf: number;
    if (this.dialect === "emerald") partyOf = code === AI_USER ? this.ai : this.target;
    else partyOf = code === 1 ? 1 : 0;
    const wanted = this.u32(this.ptr + 2);
    const party = world.sideParty(partyOf).map((entry) => entry.mon);
    if (!negated) {
      for (const mon of party) {
        if (mon.hp !== 0 && mon.status1 === wanted) {
          this.jump(this.ptr + 6);
          return;
        }
      }
      this.ptr += 10;
      return;
    }
    for (const mon of party) {
      if (mon.hp !== 0 && mon.status1 === wanted) this.ptr += 10;
    }
    this.jump(this.ptr + 6);
  }

  /** Cmd_if_can_faint / Cmd_if_cant_faint */
  private canFaint(can: boolean): void {
    const world = this.world;
    const thinking = this.thinking;
    const move = thinking.moveConsidered;
    if (world.movePower(move) < 2) {
      this.ptr += 5;
      return;
    }
    this.currentMove = move;
    const base = world.calcDamage(this.ai, this.target, move);
    let damage = world.typeCalc(move, this.ai, this.target, base).damage;
    damage = Math.trunc((damage * thinking.simulatedRNG[thinking.movesetIndex]!) / 100);
    const hp = world.mon(this.target).hp;
    if (can) {
      if (damage === 0) damage = 1;
      this.branch(hp <= damage, 1, 5);
    } else {
      this.branch(hp > damage, 1, 5);
    }
  }

  /** Cmd_if_has_move / Cmd_if_doesnt_have_move (u16 lido sem alinhamento, ver unalignedU16). */
  private hasMove(wantHas: boolean): void {
    const world = this.world;
    const code = this.u8(this.ptr + 1);
    const move = this.unalignedU16(this.ptr + 2);
    const history = world.npc.history.usedMoves;
    let found: boolean;
    if (code === AI_USER || code === AI_USER_PARTNER) {
      if (this.dialect === "emerald" && wantHas && code === AI_USER_PARTNER) {
        const partner = world.mon(this.ai ^ 2);
        if (partner.hp === 0) {
          this.ptr += 8;
          return;
        }
        found = partner.moves.some((entry) => entry === move);
      } else {
        found = world.mon(this.ai).moves.some((entry) => entry === move);
      }
    } else if (code === AI_TARGET || code === AI_TARGET_PARTNER) {
      if (this.dialect === "emerald") {
        found = [0, 1, 2, 3].some((i) => history[this.target * 8 + i] === move);
      } else {
        found = [0, 1, 2, 3, 4, 5, 6, 7].some((i) => history[(this.target >> 1) * 8 + i] === move);
      }
    } else {
      return;
    }
    this.branch(wantHas ? found : !found, 4, 8);
  }

  /** Cmd_if_has_move_with_effect / Cmd_if_doesnt_have_move_with_effect */
  private hasMoveWithEffect(wantHas: boolean): void {
    const world = this.world;
    const code = this.u8(this.ptr + 1);
    const effect = this.u8(this.ptr + 2);
    const history = world.npc.history.usedMoves;
    const user = world.mon(this.ai).moves;
    if (code === AI_USER || code === AI_USER_PARTNER) {
      const found = user.some((move) => move !== 0 && world.moveEffect(move) === effect);
      return this.branch(wantHas ? found : !found, 3, 7);
    }
    if (code !== AI_TARGET && code !== AI_TARGET_PARTNER) return;
    if (this.dialect === "frlg") {
      // Sem BUGFIX o FRLG nunca confere i: has_move_with_effect sempre salta e doesnt_have nunca salta.
      if (wantHas) this.jump(this.ptr + 3);
      else this.ptr += 7;
      return;
    }
    let found = false;
    for (let i = 0; i < 4; i++) {
      const used = history[this.target * 8 + i]!;
      if (wantHas) {
        // BUG do decomp: confere gBattleMons[sBattler_AI].moves[i] em vez do histórico.
        if (user[i] !== 0 && world.moveEffect(used) === effect) found = true;
      } else if (used !== 0 && world.moveEffect(used) === effect) {
        found = true;
      }
      if (found) break;
    }
    this.branch(wantHas ? found : !found, 3, 7);
  }

  /** Cmd_get_hold_effect */
  private getHoldEffect(code: number): void {
    const world = this.world;
    const battler = code === AI_USER ? this.ai : this.target;
    const history = world.npc.history.itemEffects;
    if (this.dialect === "emerald") {
      // BUG do decomp: GetItemHoldEffect() recebe o efeito gravado no histórico como se fosse um id de item.
      if (this.ai !== battler) this.thinking.funcResult = itemHoldEffectById(this.dialect, world.core.data, history[battler] ?? 0);
      else this.thinking.funcResult = itemHoldEffectById(this.dialect, world.core.data, world.mon(battler).item);
      return;
    }
    if ((battler & 1) === 0) this.thinking.funcResult = history[0] ?? 0;
    else this.thinking.funcResult = itemHoldEffectById(this.dialect, world.core.data, world.mon(battler).item);
  }
}
