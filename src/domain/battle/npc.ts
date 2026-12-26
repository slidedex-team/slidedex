import { isHmMove } from "../evolution/moves.js";
import type { SpriteVersionGroup } from "../games.js";
import type { PokemonInstance } from "../pokemon/types.js";
import { hasUsableMove } from "./actions.js";
import { aiChooseMove } from "./ai/index.js";
import { adoptSleepTurns, battleMoves } from "./battlemon.js";
import { aiDialectOf, aiFlagsValue, moveId, PARTY_SIZE, type AiDialect } from "./ai/constants.js";
import { aiTrySwitchOrUseItem, opponentChoosePokemon } from "./ai/switch-items.js";
import { AiWorld, BATTLER_AT, BATTLER_INDEX } from "./ai/view.js";
import { currentHp, speciesOf } from "./combatant.js";
import type { BattleCore } from "./core.js";
import { requireMove, STRUGGLE, type BattleDataSource } from "./data.js";
import { clearFuryCutterDestinyBondGrudge, encoredSlotOf, isRooted, lockedAction } from "./effects/multiturn.js";
import { BattleError } from "./engine.js";
import { distributeExperience, expMember } from "./experience.js";
import { itemKind, useItemEffect } from "./items.js";
import { arenaJudgment, arenaStart, arenaTurnPassed } from "./arena.js";
import { choosePalaceMove, palaceTurnStart, palaceUnable } from "./palace.js";
import { opponentResetSentPokes, recordAiHistory, resetSentPokes, sentPokesFor } from "./npc-state.js";
import { pickup } from "./rewards.js";
import { BATTLER_IDS, MULTI_PARTY_SIZE, partySlot, sideOf, type FrontierFacility, type NpcState, type PyramidRules, type QueuedAction, type TrainerBattleOutcome, type TrainerBattleState } from "./state.js";
import { clearFaintedReferences, switchBattler } from "./switching.js";
import {
  createTrainerState,
  TrainerBattle,
  type BattleRequest,
  type TrainerBattleAction,
  type TrainerBattleView,
  type TrainerInput,
  type TrainerTurnResult,
} from "./trainer.js";
import type { BattleEnvironment, BattlerId, FieldWeather } from "./types.js";
import { displayName } from "./view.js";

/** Treinador NPC (gTrainers[]). */
export interface NpcTrainerInput {
  id: string;
  name?: string;
  party: PokemonInstance[];
  /** gTrainers[].aiFlags: bits do dialeto ou nomes ("AI_SCRIPT_CHECK_BAD_MOVE" ou "CHECK_BAD_MOVE"). */
  aiFlags: number | readonly string[];
  /** gTrainers[].items (até 4); vazios são pulados como em BattleAI_HandleItemUseBeforeAISetup. */
  items?: readonly (string | null)[];
}

export interface NpcPlayerInput extends TrainerInput {
  /** OT ID do jogador: Pokémon de outro OT ganham EXP x1,5 (IsTradedMon). */
  otId?: number | null;
  /** insígnias: Pokémon de outro treinador acima do nível permitido podem desobedecer (IsMonDisobedient) */
  badges?: boolean[];
}

export interface NpcBattleInput {
  format: "single" | "double";
  player: NpcPlayerInput;
  trainer: NpcTrainerInput;
  /**
   * gTrainerBattleOpponent_B (BATTLE_TYPE_TWO_OPPONENTS, só no Emerald): cada um manda no máximo três Pokémon, os scripts de
   * IA dos dois se somam e só os itens do primeiro valem. O prêmio é a soma dos dois, sem o dobro da dupla.
   */
  trainer2?: NpcTrainerInput;
  /**
   * gPartnerTrainerId (BATTLE_TYPE_INGAME_PARTNER, só no Emerald): o Steven no Centro Espacial ou o parceiro do Multi da
   * Battle Tower, com até três Pokémon, que a IA controla. O jogador leva até três; quando eles caem, com o Steven a
   * batalha está perdida, e na Battle Tower o parceiro continua sozinho.
   */
  partner?: Omit<NpcTrainerInput, "aiFlags" | "items">;
  versionGroup: SpriteVersionGroup;
  /** O save é de Ruby ou Sapphire (o Pickup). */
  rubySapphire?: boolean;
  environment: BattleEnvironment;
  /** Prêmio base sem Amulet Coin (Cmd_getmoneyreward: 4 x nível do último Pokémon x (dupla ? 2 : 1) x gTrainerMoneyTable). */
  prizeMoney: number;
  /** OPTIONS_BATTLE_STYLE: "shift" (padrão) pergunta se o jogador quer trocar quando o NPC vai mandar outro Pokémon. */
  battleStyle?: "shift" | "set";
  seed?: number;
  /** BATTLE_TYPE_TRAINER_TOWER (trainer_tower.c DoTrainerTowerBattle); no Emerald, BATTLE_TYPE_TRAINER_HILL. */
  trainerTower?: boolean;
  /** BATTLE_TYPE_EREADER_TRAINER (battle_tower.c:933): as insígnias não aumentam o dano. */
  eReader?: boolean;
  /** BATTLE_TYPE_SECRET_BASE: o dono de uma Secret Base do Emerald. */
  secretBase?: boolean;
  /**
   * BATTLE_TYPE_FRONTIER (Emerald): sem EXP, prêmio, itens da mochila nem a pergunta de troca do estilo SHIFT; os dois lados
   * roubam itens. As insígnias não valem, e quem monta a batalha não as passa.
   */
  frontier?: FrontierFacility;
  pyramid?: PyramidRules;
  /** EXP em Dobro (evento do SlideDex): toda EXP da batalha vale isto vezes (ausente = 1). */
  expBonus?: number;
  /** GetCurrentRegionMapSectionId: o lugar da batalha (metLocation igual soma +1 nos ganhos de amizade). */
  location?: string;
  /** GetCurrentWeather: o clima do mapa, que vale a batalha inteira. */
  weather?: FieldWeather;
}

export interface NpcBattleStart {
  battle: NpcBattle;
  result: TrainerTurnResult;
}

/** Índice de gBattleStruct->AI_monToSwitchIntoId: Emerald usa o batalhador, FRLG a posição >> 1. */
function aiSwitchKey(dialect: AiDialect, index: number): number {
  return dialect === "emerald" ? index : index >> 1;
}

/**
 * Batalha simples ou dupla contra um treinador NPC da Gen 3 (BATTLE_TYPE_TRAINER sem LINK): o lado "foe" é controlado pela
 * IA do decomp (AI_TrySwitchOrUseItem, scripts de battle_ai_scripts.s, OpponentHandleChoosePokemon), o jogador ganha EXP
 * (Cmd_getexp com x1,5 de treinador), dinheiro (Cmd_getmoneyreward, givepaydaymoney) e Pickup; não há fuga nem captura.
 */
export class NpcBattle extends TrainerBattle {
  private readonly cursors = new WeakMap<BattleCore, number>();

  protected constructor(data: BattleDataSource, state: TrainerBattleState) {
    super(data, state);
  }

  static create(data: BattleDataSource, input: NpcBattleInput): NpcBattleStart {
    if (input.format !== "single" && input.format !== "double") throw new BattleError(`Formato inválido contra NPC: ${String(input.format)}`);
    const dialect = aiDialectOf(input.versionGroup);
    const { trainer2, partner } = input;
    if (trainer2 && (dialect !== "emerald" || input.format !== "double")) throw new BattleError("Só a batalha dupla do Emerald tem dois treinadores.");
    if (partner && !trainer2) throw new BattleError("A batalha com parceiro é contra dois treinadores.");
    if (partner && input.player.party.length > MULTI_PARTY_SIZE) throw new BattleError(`Com parceiro, o jogador leva até ${MULTI_PARTY_SIZE} Pokémon.`);
    const foes = trainer2 ? [input.trainer, trainer2].map((trainer) => ({ ...trainer, party: trainer.party.slice(0, MULTI_PARTY_SIZE) })) : [input.trainer];
    const state = createTrainerState(data, {
      format: partner ? "multi" : input.format,
      player: [
        { id: input.player.id, name: input.player.name ?? input.player.id, party: input.player.party, bag: input.player.bag ?? {} },
        ...(partner ? [{ id: partner.id, name: partner.name ?? partner.id, party: partner.party.slice(0, MULTI_PARTY_SIZE) }] : []),
      ],
      foe: foes.map((trainer) => ({ id: trainer.id, name: trainer.name ?? trainer.id, party: trainer.party })),
      versionGroup: input.versionGroup,
      environment: input.environment,
      ...(input.seed !== undefined ? { seed: input.seed } : {}),
      rules: { bagItems: !input.frontier || input.frontier === "pyramid" },
    }, !!trainer2);
    if (input.rubySapphire) state.rubySapphire = true;
    // BattleAI_HandleItemUseBeforeAISetup: só os itens de gTrainerBattleOpponent_A, e nenhum com BATTLE_TYPE_INGAME_PARTNER
    const items = partner ? [] : (input.trainer.items ?? []).slice(0, 4).filter((item): item is string => !!item);
    const foe = partner ? 2 : 1;
    state.npc = {
      player: 0,
      trainer: foe,
      ...(trainer2 ? { trainer2: foe + 1 } : {}),
      ...(partner ? { partner: 1 } : {}),
      dialect,
      aiFlags: (aiFlagsValue(dialect, input.trainer.aiFlags) | (trainer2 ? aiFlagsValue(dialect, trainer2.aiFlags) : 0)) >>> 0,
      history: {
        usedMoves: new Array<number>(32).fill(0),
        abilities: [0, 0, 0, 0],
        itemEffects: [0, 0, 0, 0],
        trainerItems: [0, 1, 2, 3].map((i) => items[i] ?? null),
        itemsNo: items.length,
      },
      monToSwitchInto: {},
      aiMonToSwitchInto: {},
      currentMove: 0,
      lastActor: null,
      sentPokes: [0, 0],
      expGiven: [],
      playerFainted: false,
      pendingMoves: [],
      faint: null,
      aiItems: {},
      faintSwitch: null,
      shift: null,
      battleStyle: input.battleStyle ?? "shift",
      prizeMoney: Math.max(0, Math.trunc(input.prizeMoney)),
      moneyMultiplier: 1,
      paydayMoney: 0,
      playerOtId: input.player.otId ?? null,
      ...(input.expBonus && input.expBonus > 1 ? { expBonus: input.expBonus } : {}),
      ...(input.location ? { location: input.location } : {}),
      ...(input.player.badges ? { playerBadges: [...input.player.badges] } : {}),
      ...(input.trainerTower ? { trainerTower: true } : {}),
      ...(input.eReader ? { eReader: true } : {}),
      ...(input.secretBase ? { secretBase: true } : {}),
      ...(input.frontier ? { frontier: input.frontier } : {}),
      ...(input.pyramid ? { pyramid: input.pyramid } : {}),
      result: null,
    };
    if (input.weather) state.fieldWeather = input.weather;
    const battle = new NpcBattle(data, state);
    return { battle, result: battle.begin() };
  }

  static override restore(data: BattleDataSource, serialized: string): NpcBattle {
    const state = JSON.parse(serialized) as TrainerBattleState;
    if (state.version !== 1) throw new BattleError(`Versão de batalha não suportada: ${String(state.version)}`);
    if (state.kind !== "trainer" || !state.npc) throw new BattleError("O estado salvo não é de uma batalha contra treinador NPC.");
    adoptSleepTurns(state);
    return new NpcBattle(data, state);
  }

  /** Resultado (vitória, prêmio, Pay Day) depois de "finished". */
  get npcResult(): NpcState["result"] {
    return this.npc.result ? { ...this.npc.result } : null;
  }

  /** O último golpe de cada lado, que o Battle Dome mostra na chave. */
  get lastUsedMoves(): { player?: string; foe?: string } {
    return { ...this.npc.lastUsed };
  }

  /** O número do último Pokémon de cada lado (gBattlerPartyIndexes no fim da batalha), que o repórter da Battle Tower cita. */
  get lastSpecies(): { player?: number; foe?: number } {
    const { trainers, owners, positions } = this.state;
    const species = (side: "player" | "foe") => trainers[owners[side]]!.party[positions[side]?.partyIndex ?? this.npc.lastOut?.[side] ?? 0]?.species;
    const [player, foe] = [species("player"), species("foe")];
    return { ...(player ? { player } : {}), ...(foe ? { foe } : {}) };
  }

  /** Golpe que o jogador decide aprender agora (awaiting "move-learn"). */
  get pendingMoveLearn(): { partyIndex: number; move: string } | null {
    const pending = this.npc.pendingMoves[0];
    return pending ? { ...pending } : null;
  }

  /**
   * Resposta à pergunta de troca (STRINGID_ENEMYABOUTTOSWITCHPKMN): null = "não"; um índice = trocar antes do NPC mandar
   * o próximo (BattleScript_HandleFaintedMon, openpartyscreen PARTY_SCREEN_OPTIONAL).
   */
  answerShift(partyIndex: number | null, trainerId?: string): TrainerTurnResult {
    this.expect("shift");
    const state = this.state;
    const npc = this.npc;
    const shift = npc.shift!;
    this.checkOwner("player", trainerId);
    const core = this.core();
    if (partyIndex !== null) {
      const instance = core.party("player")[partyIndex];
      if (!instance) throw new BattleError(`Não há Pokémon no índice ${partyIndex} da equipe.`);
      if (currentHp(this.data, instance) === 0) return this.refuse(core, "pokemon-fainted", { partyIndex, side: "player" });
      if (this.unavailableForSwitch("player").includes(partyIndex)) return this.refuse(core, "already-in-battle", { partyIndex, side: "player" });
      // switchoutabilities, getswitchedmondata, switchindataupdate, switchineffects, resetsentmonsvalue
      switchBattler(core, "player", partyIndex, { voluntary: true });
      resetSentPokes(core);
    }
    npc.shift = null;
    state.awaiting = "action";
    this.sendOutReplacement(core, shift.battler, shift.partyIndex);
    if (npc.faint) npc.faint.index++;
    this.resume(core);
    return this.result(core);
  }

  /** Aprende (replaceIndex = golpe esquecido) ou desiste (null) do golpe pendente; a batalha continua depois do último. */
  resolveMoveLearn(replaceIndex: number | null, trainerId?: string): TrainerTurnResult {
    this.expect("move-learn");
    this.checkOwner("player", trainerId);
    const core = this.core();
    const state = this.state;
    const npc = this.npc;
    const pending = npc.pendingMoves[0]!;
    const instance = expMember(this.expParties(), pending.partyIndex);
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
    npc.pendingMoves.shift();
    if (npc.pendingMoves.length === 0) {
      state.awaiting = "action";
      this.resume(core);
    }
    return this.result(core);
  }

  override chooseSwitch(position: BattlerId, partyIndex: number, trainerId?: string): TrainerTurnResult {
    if (this.npc.faintSwitch === null) return super.chooseSwitch(position, partyIndex, trainerId);
    this.expect("switch");
    const state = this.state;
    if (!state.switchRequests.includes(position) || state.switchChoices[position] !== undefined) {
      throw new BattleError(`A posição ${position} não precisa trocar agora.`);
    }
    this.checkOwner(position, trainerId);
    const core = this.core();
    const instance = core.party(position)[partyIndex];
    if (!instance) throw new BattleError(`Não há Pokémon no índice ${partyIndex} da equipe.`);
    if (currentHp(this.data, instance) === 0) return this.refuse(core, "pokemon-fainted", { partyIndex, side: position });
    if (this.unavailableForSwitch(position).includes(partyIndex)) return this.refuse(core, "already-in-battle", { partyIndex, side: position });
    state.switchChoices[position] = partyIndex;
    this.resume(core);
    return this.result(core);
  }

  /** Abandono fora das regras do jogo (não existe fuga de treinador): conta como derrota, sem prêmio. */
  override forfeit(trainerId: string): TrainerTurnResult {
    if (this.state.outcome) throw new BattleError("A batalha já terminou.");
    const player = this.state.trainers[this.npc.player]!;
    if (trainerId !== player.id) throw new BattleError(`Só o jogador (${player.id}) pode abandonar a batalha.`);
    const core = this.core();
    core.emit({ type: "forfeit", side: "player", trainer: player.id });
    this.finish({ type: "won", winner: "foe", reason: "forfeit", forfeitedBy: [player.id] });
    return this.result(core);
  }

  // -------------------------------------------------------------------------

  private get npc(): NpcState {
    return this.state.npc!;
  }

  /** Lado do oponente e, com BATTLE_TYPE_INGAME_PARTNER, o Pokémon do parceiro. */
  private isNpcBattler(battler: BattlerId): boolean {
    return sideOf(battler) === "foe" || (battler === "player2" && this.npc.partner !== undefined);
  }

  /** gPlayerParty: a equipe do jogador e, com parceiro, a dele na metade de trás. */
  private expParties(): { party: PokemonInstance[]; partner?: PokemonInstance[] } {
    const { trainers, npc } = this.state;
    const party = trainers[npc!.player]!.party;
    return npc!.partner === undefined ? { party } : { party, partner: trainers[npc!.partner]!.party };
  }

  protected override openingOrder(): readonly BattlerId[] {
    // sText_InGamePartnerSentOutZGoN: "<parceiro> sent out X! Go, Y!"
    return this.npc.partner === undefined ? super.openingOrder() : ["foe", "foe2", "player2", "player"];
  }

  protected override announce(core: BattleCore): void {
    const trainer = this.state.trainers[this.npc.trainer]!;
    if (this.npc.trainer2 !== undefined) {
      // sText_TwoTrainersWantToBattle
      core.message("two-trainers-battle-start", { trainer: trainer.name, trainer2: this.state.trainers[this.npc.trainer2]!.name });
      return;
    }
    // STRINGID_INTROMSG: "<classe> <nome> would like to battle!"
    core.message("npc-battle-start", { format: this.state.format, trainer: trainer.name, trainerId: trainer.id });
  }

  protected override begin(): TrainerTurnResult {
    // SetUpBattleVars -> BattleAI_HandleItemUseBeforeAISetup -> BattleAI_SetupAIData: 4 sorteios de simulatedRNG
    // (+1 do alvo na dupla) antes da introdução.
    const core = this.core();
    for (let i = 0; i < 4; i++) core.random();
    if (core.isDouble) core.random();
    return super.begin();
  }

  protected override beforeFirstTurn(core: BattleCore): void {
    // TryDoEventsBeforeFirstTurn: ResetSentPokesToOpponentValue
    resetSentPokes(core);
    if (this.npc.frontier === "arena") arenaStart(core, this.npc);
  }

  /** Na Battle Arena ninguém sai até a luta ser decidida. */
  protected override switchTrap(core: BattleCore, side: BattlerId): { ability?: string; by: BattlerId } | null {
    return this.npc.frontier === "arena" ? { by: side } : super.switchTrap(core, side);
  }

  protected override lateEndTurnPassed(core: BattleCore): boolean {
    return arenaJudgment(core, this.npc) && this.handleFaints(core);
  }

  protected override result(core: BattleCore): TrainerTurnResult {
    this.syncHistory(core);
    return super.result(core);
  }

  protected override buildView(core: BattleCore, perspective?: string): TrainerBattleView {
    const state = this.state;
    const npc = this.npc;
    const view = super.buildView(core, perspective ?? state.trainers[npc.player]!.id);
    const shift = npc.shift;
    view.npc = {
      trainer: state.trainers[npc.trainer]!.id,
      ...(npc.trainer2 !== undefined ? { trainer2: state.trainers[npc.trainer2]!.id } : {}),
      ...(npc.partner !== undefined ? { partner: state.trainers[npc.partner]!.id } : {}),
      shift: shift
        ? {
            position: shift.battler,
            partyIndex: shift.partyIndex,
            name: displayName(this.data, state.trainers[npc.trainer]!.party[shift.partyIndex]!),
            switchTo: this.switchCandidates("player"),
          }
        : null,
      pendingMove: npc.pendingMoves[0] ? { ...npc.pendingMoves[0], known: expMember(this.expParties(), npc.pendingMoves[0].partyIndex).moves.map((slot) => slot.move) } : null,
      result: npc.result ? { ...npc.result } : null,
      ...(npc.pyramid ? { pyramid: npc.pyramid } : {}),
    };
    return view;
  }

  /** Só o jogador escolhe; o lado do NPC (e o parceiro) é decidido pela IA no começo do turno. */
  protected override pendingRequests(core: BattleCore): BattleRequest[] {
    const awaiting = this.state.awaiting;
    if (awaiting === "shift" || awaiting === "move-learn") return [];
    return super.pendingRequests(core).filter((request) => !this.isNpcBattler(request.position));
  }

  protected override allChosen(core: BattleCore): boolean {
    const state = this.state;
    return core.battlers().every((battler) => this.isNpcBattler(battler) || core.hp(battler) === 0 || state.choices[battler] !== undefined || lockedAction(core, battler) !== null);
  }

  /** Os Pokémon do jogador caíram e o parceiro segue sozinho: os turnos rodam um por vez (watch). */
  protected override runsAlone(core: BattleCore): boolean {
    return super.runsAlone(core) && !this.partnerAlone(core);
  }

  private partnerAlone(core: BattleCore): boolean {
    return this.npc.partner !== undefined && this.state.awaiting === "action" && core.hp("player") === 0;
  }

  /** O próximo turno do parceiro que ficou sozinho. */
  watch(): TrainerTurnResult {
    const core = this.core();
    if (!this.partnerAlone(core)) throw new BattleError("O parceiro não está lutando sozinho.");
    this.runTurn(core);
    return this.result(core);
  }

  /** "forfeit" vira a tentativa de fuga: BattleScript_PrintCantRunFromTrainer, sem gastar o turno. */
  protected override validate(core: BattleCore, side: BattlerId, action: TrainerBattleAction): QueuedAction | null {
    if (action.type === "forfeit") {
      core.message("no-running-from-trainer", { side });
      return null;
    }
    // PlayerHandleChooseMove no Battle Palace: não há menu de golpes, o Pokémon escolhe quando o turno roda
    if (this.npc.frontier === "palace" && action.type === "move" && hasUsableMove(core, side) && encoredSlotOf(this.data, this.state, side) === null) {
      return { side, kind: "move", slot: 0, move: battleMoves(this.data, this.state, side)[0]!.move, target: null };
    }
    return super.validate(core, side, action);
  }

  /** Poké Ball é aceita (e gasta) para o treinador bloquear (Cmd_handleballthrow: BattleScript_TrainerBallBlock). */
  protected override validateItem(core: BattleCore, side: BattlerId, action: Extract<TrainerBattleAction, { type: "item" }>): QueuedAction | null {
    if (itemKind(action.item) !== "ball" || !this.state.rules.bagItems) return super.validateItem(core, side, action);
    const state = this.state;
    const trainer = state.trainers[state.owners[side]]!;
    const pending = Object.values(state.choices).filter((choice) => choice?.kind === "item" && choice.item === action.item).length;
    if ((trainer.bag[action.item] ?? 0) - pending < 1) {
      core.message("no-item", { side, item: action.item });
      return null;
    }
    return { side, kind: "item", item: action.item, partyIndex: null, moveIndex: null };
  }

  protected override runTurn(core: BattleCore): void {
    this.syncHistory(core);
    this.chooseNpcActions(core);
    super.runTurn(core);
  }

  /**
   * HandleTurnActionSelectionState para os batalhadores do NPC, em ordem de índice (o da direita espera o da esquerda), com
   * o do parceiro entre os dois (PlayerPartnerHandleChooseAction e PlayerPartnerHandleChooseMove usam a mesma IA):
   * OpponentHandleChooseAction (AI_TrySwitchOrUseItem) e, se for golpe, Struggle / Encore / OpponentHandleChooseMove.
   * Travados (STATUS2_MULTIPLETURNS / RECHARGE) não chamam o controlador.
   */
  private chooseNpcActions(core: BattleCore): void {
    const state = this.state;
    const npc = this.npc;
    for (const [battler, choice] of Object.entries(state.choices) as [BattlerId, QueuedAction][]) {
      if (sideOf(battler) === "player" && choice.kind === "switch") npc.monToSwitchInto[battler] = choice.partyIndex;
    }
    let currentMove = npc.currentMove;
    const palace = npc.frontier === "palace";
    for (const battler of BATTLER_AT) {
      const choice = state.choices[battler];
      if (palace && !this.isNpcBattler(battler) && choice?.kind === "move" && !lockedAction(core, battler) && choice.slot !== null && encoredSlotOf(this.data, state, battler) === null) {
        state.choices[battler] = choosePalaceMove(core, npc, battler, currentMove);
        continue;
      }
      if (!this.isNpcBattler(battler) || !core.isPresent(battler) || core.hp(battler) === 0) continue;
      if (lockedAction(core, battler)) continue;
      const index = BATTLER_INDEX[battler];
      const action = aiTrySwitchOrUseItem(new AiWorld(core, npc), index, currentMove);
      if (action.kind === "switch") {
        state.choices[battler] = { side: battler, kind: "switch", partyIndex: action.partyIndex };
        npc.monToSwitchInto[battler] = action.partyIndex;
        npc.aiMonToSwitchInto[aiSwitchKey(npc.dialect, index)] = action.partyIndex;
        continue;
      }
      if (action.kind === "item") {
        state.choices[battler] = { side: battler, kind: "item", item: action.item, partyIndex: core.partyIndex(battler), moveIndex: null };
        npc.aiItems[battler] = { type: action.itemType, flags: action.flags };
        continue;
      }
      if (!hasUsableMove(core, battler)) {
        state.choices[battler] = { side: battler, kind: "move", slot: null, move: STRUGGLE, target: null };
        continue;
      }
      const encored = encoredSlotOf(this.data, state, battler);
      if (encored !== null) {
        state.choices[battler] = { side: battler, kind: "move", slot: encored, move: battleMoves(this.data, state, battler)[encored]?.move ?? STRUGGLE, target: null };
        continue;
      }
      if (palace) {
        state.choices[battler] = choosePalaceMove(core, npc, battler, currentMove);
        continue;
      }
      const chosen = aiChooseMove(new AiWorld(core, npc), battler, currentMove);
      currentMove = chosen.currentMove;
      const { choice: decided } = chosen;
      if (decided.kind === "move") state.choices[battler] = { side: battler, kind: "move", slot: decided.slot, move: decided.move, target: decided.target };
      else if (decided.kind === "flee") state.choices[battler] = { side: battler, kind: "run" };
      // AI_CHOICE_WATCH (B_ACTION_SAFARI_WATCH_CAREFULLY) só imprime "está observando": o batalhador não age.
      else core.message("watching-carefully", { side: battler });
    }
    npc.currentMove = currentMove;
  }

  protected override beforeAction(core: BattleCore, action: QueuedAction): void {
    this.actionFinished();
    this.npc.lastActor = action.side;
    this.syncHistory(core);
  }

  protected override beforeEndTurn(core: BattleCore): void {
    this.actionFinished();
    this.syncHistory(core);
  }

  /** HandleAction_ActionFinished: monToSwitchIntoId de quem agiu volta a PARTY_SIZE e gCurrentMove a 0. */
  private actionFinished(): void {
    const npc = this.npc;
    if (npc.lastActor) delete npc.monToSwitchInto[npc.lastActor];
    npc.lastActor = null;
    npc.currentMove = 0;
  }

  protected override onTurnPassed(core: BattleCore): void {
    const npc = this.npc;
    // BattleTurnPassed: monToSwitchIntoId[] = PARTY_SIZE
    npc.monToSwitchInto = {};
    npc.lastActor = null;
    npc.currentMove = 0;
    if (npc.frontier === "palace") palaceTurnStart(core, npc);
    if (npc.arena) arenaTurnPassed(core, npc.arena);
    this.syncHistory(core);
  }

  protected override runAction(core: BattleCore, action: QueuedAction): void {
    if (action.kind === "run" && sideOf(action.side) === "foe") {
      this.npcFlee(core, action.side);
      return;
    }
    if (action.kind === "move" && action.unable) {
      palaceUnable(core, action.side, action.unable);
      return;
    }
    super.runAction(core, action);
  }

  /** HandleAction_Run do oponente fora de link: STATUS2_ESCAPE_PREVENTION falha; senão B_OUTCOME_MON_FLED (sem prêmio). */
  private npcFlee(core: BattleCore, battler: BattlerId): void {
    if (this.state.volatile[battler].trappedBy) {
      core.message("cant-escape", { side: battler });
      return;
    }
    core.message("foe-fled", { side: battler });
    const npc = this.npc;
    npc.result = { victory: false, drew: false, prizeMoney: 0, paydayMoney: 0 };
    this.finish({ type: "won", winner: "player", reason: "forfeit", forfeitedBy: [this.state.trainers[npc.trainer]!.id] });
  }

  protected override useItem(core: BattleCore, action: Extract<QueuedAction, { kind: "item" }>): void {
    if (sideOf(action.side) === "foe") {
      this.npcUseItem(core, action);
      return;
    }
    if (itemKind(action.item) !== "ball") {
      super.useItem(core, action);
      return;
    }
    const trainer = this.state.trainers[this.state.owners[action.side]]!;
    const remaining = (trainer.bag[action.item] ?? 0) - 1;
    if (remaining > 0) trainer.bag[action.item] = remaining;
    else delete trainer.bag[action.item];
    trainer.consumed[action.item] = (trainer.consumed[action.item] ?? 0) + 1;
    clearFuryCutterDestinyBondGrudge(core, action.side);
    core.emit({ type: "item-used", item: action.item, partyIndex: null, side: action.side });
    // STRINGID_TRAINERBLOCKEDBALL + STRINGID_DONTBEATHIEF
    core.message("trainer-blocked-ball", { side: action.side });
  }

  /**
   * HandleAction_UseItem do oponente: Cmd_useitemonopponent aplica PokemonUseItemEffects no Pokémon em campo
   * (BattleScript_AIUseFullRestoreOrHpHeal / AICureStatus / AIUseXstat / AIUseGuardSpec).
   */
  private npcUseItem(core: BattleCore, action: Extract<QueuedAction, { kind: "item" }>): void {
    const npc = this.npc;
    clearFuryCutterDestinyBondGrudge(core, action.side);
    const partyIndex = core.partyIndex(action.side);
    core.emit({ type: "item-used", item: action.item, partyIndex, side: action.side });
    useItemEffect(core, action.item, { partyIndex, moveIndex: null, user: action.side });
    delete npc.aiItems[action.side];
  }

  /** Baton Pass do NPC: openpartyscreen BS_ATTACKER chama OpponentHandleChoosePokemon com gCurrentMove = MOVE_BATON_PASS. */
  protected override requestBatonPass(core: BattleCore, passer: BattlerId): boolean {
    if (!this.isNpcBattler(passer)) {
      this.npc.faintSwitch = null;
      return super.requestBatonPass(core, passer);
    }
    const chosen = this.npcChoosePokemon(core, passer, moveId(this.data, "baton-pass"));
    this.state.switchRequests = [passer];
    this.state.switchChoices = { [passer]: chosen };
    this.performSwitches(core);
    return false;
  }

  // -------------------------------------------------------------------------
  // Desmaios (HandleFaintedMonActions)

  /**
   * HandleFaintedMonActions: primeiro EXP de cada batalhador desmaiado (BattleScript_GiveExp + OpponentSwitchInResetSentPokesToOpponentValue),
   * depois BattleScript_HandleFaintedMon em ordem de índice (checkteamslost, substituto, pergunta de troca).
   * true = esperando o jogador (troca, pergunta ou golpe novo) ou batalha encerrada.
   */
  protected override handleFaints(core: BattleCore): boolean {
    const state = this.state;
    const npc = this.npc;
    if (state.outcome) return true;
    if (!npc.faint) {
      const fainted = core.battlers().filter((battler) => core.hp(battler) === 0);
      // case 0: posição vazia (gAbsentBattlerFlags) volta se o dono tiver reserva de novo (ex.: Revive).
      const returning = core.isDouble ? BATTLER_IDS.filter((battler) => !state.positions[battler] && this.switchCandidates(battler).length > 0) : [];
      if (fainted.length === 0 && returning.length === 0) return false;
      for (const battler of fainted) {
        clearFaintedReferences(core, battler);
        core.checkFaint(battler);
      }
      npc.faint = { stage: "exp", index: 0 };
    }
    this.syncHistory(core);
    return this.runFaintPipeline(core);
  }

  private runFaintPipeline(core: BattleCore): boolean {
    const state = this.state;
    const npc = this.npc;
    const progress = npc.faint!;
    const count = core.isDouble ? 4 : 2;
    if (progress.stage === "exp") {
      while (progress.index < count) {
        const battler = BATTLER_AT[progress.index]!;
        progress.index++;
        const position = state.positions[battler];
        if (!position || core.hp(battler) > 0) continue;
        // HandleFaintedMonActions (battle_util.c:1167): givenExpMons só guarda o índice, então o do jogador igual ao de um oponente que já deu EXP pula o Cmd_getexp
        const slot = partySlot(state, battler, position.partyIndex);
        core.noteFainted(battler, sideOf(battler) === "foe" || Boolean(npc.trainerTower || npc.frontier) || !npc.expGiven.includes(slot));
        // Cmd_getexp: o lado do jogador não dá EXP nem marca givenExpMons.
        if (sideOf(battler) !== "foe" || npc.expGiven.includes(slot)) continue;
        npc.expGiven.push(slot);
        this.giveExperience(core, battler);
        opponentResetSentPokes(core, battler);
        if (npc.pendingMoves.length > 0) {
          state.awaiting = "move-learn";
          return true;
        }
      }
      progress.stage = "handle";
      progress.index = 0;
    }
    while (progress.index < count) {
      const battler = BATTLER_AT[progress.index]!;
      const position = state.positions[battler];
      const candidates = this.switchCandidates(battler);
      const needs = position ? core.hp(battler) === 0 : core.isDouble && candidates.length > 0;
      if (!needs) {
        progress.index++;
        continue;
      }
      if (this.checkTeamsLost(core)) return true;
      if (candidates.length === 0) {
        // openpartyscreen sem reserva (HasNoMonsToSwitch): a posição fica vazia.
        if (position && battler !== "player2" && battler !== "foe2") (npc.lastOut ??= {})[battler] = position.partyIndex;
        state.positions[battler] = null;
        core.fainted.delete(battler);
        progress.index++;
        continue;
      }
      // PlayerHandleChoosePokemon e GetMostSuitableMonToSwitchInto na Battle Arena: entra sempre o próximo da equipe
      if (npc.frontier === "arena") {
        this.sendOutReplacement(core, battler, candidates[0]!);
        progress.index++;
        continue;
      }
      if (!this.isNpcBattler(battler)) {
        const choice = state.switchChoices[battler];
        if (choice === undefined) {
          npc.faintSwitch = battler;
          state.switchRequests = [battler];
          state.switchChoices = {};
          state.awaiting = "switch";
          return true;
        }
        this.sendOutReplacement(core, battler, choice);
        progress.index++;
        continue;
      }
      const chosen = this.npcChoosePokemon(core, battler, 0);
      if (this.canAskShift(core)) {
        npc.shift = { battler, partyIndex: chosen };
        state.awaiting = "shift";
        const trainer = state.trainers[npc.trainer]!;
        core.message("enemy-about-to-switch", { trainer: trainer.name, name: displayName(this.data, trainer.party[chosen]!), partyIndex: chosen });
        return true;
      }
      this.sendOutReplacement(core, battler, chosen);
      progress.index++;
    }
    npc.faint = null;
    return false;
  }

  /**
   * Pergunta de troca: só na simples, sem HITMARKER_PLAYER_FAINTED, estilo SHIFT e jumpifcantswitch BS_PLAYER1 falso
   * (sem Wrap / Mean Look / Ingrain e com outro Pokémon vivo).
   */
  private canAskShift(core: BattleCore): boolean {
    const npc = this.npc;
    // BattleScript_FaintedMonTryChoose: no Battle Frontier o próximo entra sem a pergunta
    if (core.isDouble || npc.frontier || npc.playerFainted || npc.battleStyle !== "shift") return false;
    if (!core.isPresent("player") || core.hp("player") === 0) return false;
    const volatile = this.state.volatile.player;
    if (volatile.wrap || volatile.trappedBy || isRooted(this.state, "player")) return false;
    return this.switchCandidates("player").length > 0;
  }

  /** BattleScript_FaintedMonSendOutNew: entra o substituto, resetplayerfainted e, na simples, cancelallactions. */
  private sendOutReplacement(core: BattleCore, battler: BattlerId, partyIndex: number): void {
    const state = this.state;
    const npc = this.npc;
    delete state.switchChoices[battler];
    state.switchRequests = [];
    state.awaiting = "action";
    npc.faintSwitch = null;
    const other = sideOf(battler) === "player" ? "foe" : "player";
    const resetFainted = !core.isDouble && core.hp(other) > 0;
    switchBattler(core, battler, partyIndex, { voluntary: false });
    // VARIOUS_RESET_PLAYER_FAINTED (antes de switchineffects): simples, os dois em campo com HP.
    if (resetFainted) npc.playerFainted = false;
    // cancelallactions: na simples, o resto das ações do turno é cancelado.
    const progress = state.progress;
    if (!core.isDouble && progress && progress.phase === "actions") progress.next = progress.actions.length;
  }

  /**
   * OpponentHandleChoosePokemon: usa AI_monToSwitchIntoId se ainda houver um (e o zera); senão GetMostSuitableMonToSwitchInto
   * e o primeiro vivo fora de campo. Aproximação: se o índice guardado for de um Pokémon desmaiado ou em campo (o decomp
   * mandaria um Pokémon com 0 HP e o substituiria logo depois), escolhe de novo como se não houvesse índice.
   * PlayerPartnerHandleChoosePokemon não olha AI_monToSwitchIntoId.
   */
  private npcChoosePokemon(core: BattleCore, battler: BattlerId, currentMove: number): number {
    const npc = this.npc;
    const index = BATTLER_INDEX[battler];
    const key = aiSwitchKey(npc.dialect, index);
    delete npc.monToSwitchInto[battler];
    const candidates = this.switchCandidates(battler);
    const stale = sideOf(battler) === "foe" ? npc.aiMonToSwitchInto[key] : undefined;
    let chosen: number = PARTY_SIZE;
    if (stale !== undefined && stale !== PARTY_SIZE) {
      delete npc.aiMonToSwitchInto[key];
      if (candidates.includes(stale)) chosen = stale;
    }
    if (chosen === PARTY_SIZE) chosen = opponentChoosePokemon(new AiWorld(core, npc), index, currentMove);
    if (!candidates.includes(chosen)) chosen = candidates[0]!;
    npc.monToSwitchInto[battler] = chosen;
    return chosen;
  }

  /** BattleScript_PursuitDmgOnSwitchOut: getexp BS_TARGET quando o Pursuit derruba o Pokémon do NPC que ia sair. */
  protected override faintedBeforeSwitch(core: BattleCore, battler: BattlerId): void {
    const npc = this.npc;
    const position = this.state.positions[battler];
    if (sideOf(battler) !== "foe" || !position) return;
    const slot = partySlot(this.state, battler, position.partyIndex);
    if (npc.expGiven.includes(slot)) return;
    npc.expGiven.push(slot);
    this.giveExperience(core, battler);
    opponentResetSentPokes(core, battler);
    if (npc.pendingMoves.length > 0) this.state.awaiting = "move-learn";
  }

  /** Cmd_getexp para o Pokémon do NPC que desmaiou: participantes vêm de gSentPokesToOpponent[flanco]. */
  private giveExperience(core: BattleCore, battler: BattlerId): void {
    const npc = this.npc;
    // Cmd_getexp: BATTLE_TYPE_TRAINER_TOWER pula direto para o fim (nem EXP nem EVs)
    if (npc.trainerTower || npc.frontier) return;
    const instance = core.instance(battler);
    distributeExperience(
      core,
      { ...this.expParties(), pendingMoves: npc.pendingMoves, playerOtId: npc.playerOtId, ...(npc.expBonus ? { expBonus: npc.expBonus } : {}) },
      speciesOf(this.data, instance),
      instance.level,
      sentPokesFor(npc, battler),
      true,
    );
  }

  /** Cmd_checkteamslost: B_OUTCOME_LOST / WON / DREW (empate conta como derrota em HandleEndTurn_BattleLost). */
  private checkTeamsLost(core: BattleCore): boolean {
    if (!core.teamsLost()) return false;
    this.finishDecidedTurn(core);
    const playerLost = core.teamLost("player");
    const foeLost = core.teamLost("foe");
    let outcome: TrainerBattleOutcome;
    if (playerLost && foeLost) outcome = { type: "draw", reason: "knockout" };
    else outcome = { type: "won", winner: playerLost ? "foe" : "player", reason: "knockout" };
    this.endBattle(core, outcome);
    return true;
  }

  /**
   * HandleEndTurn_BattleWon (BattleScript_LocalTrainerBattleWon: getmoneyreward, givepaydaymoney, pickup) ou
   * HandleEndTurn_BattleLost (BattleScript_LocalBattleLost). A perda de dinheiro da derrota fica fora do motor.
   */
  private endBattle(core: BattleCore, outcome: TrainerBattleOutcome): void {
    const state = this.state;
    const npc = this.npc;
    const trainer = state.trainers[npc.trainer]!;
    const victory = outcome.type === "won" && outcome.winner === "player";
    let prizeMoney = 0;
    let paydayMoney = 0;
    if (npc.frontier) {
      // BattleScript_FrontierTrainerBattleWon e BattleScript_LocalBattleLostPrintTrainersWinText: na derrota só a fala do treinador
      if (victory && npc.trainer2 !== undefined) core.message("two-trainers-defeated", { trainer: trainer.name, trainer2: state.trainers[npc.trainer2]!.name });
      else if (victory) core.message("npc-trainer-defeated", { trainer: trainer.name });
      if (victory && npc.frontier === "pyramid") pickup(core, state.trainers[npc.player]!.party);
    } else if (npc.trainerTower && state.versionGroup === "emerald") {
      // BATTLE_TYPE_TRAINER_HILL: as mesmas falas do Battle Frontier, sem o Pickup
      if (victory && npc.trainer2 !== undefined) core.message("two-trainers-defeated", { trainer: trainer.name, trainer2: state.trainers[npc.trainer2]!.name });
      else if (victory) core.message("npc-trainer-defeated", { trainer: trainer.name });
    } else if (victory && npc.trainerTower) {
      // BattleScript_BattleTowerTrainerBattleWon: só a mensagem e o Pickup (sem getmoneyreward nem givepaydaymoney)
      core.message("npc-trainer-defeated", { trainer: trainer.name });
      pickup(core, state.trainers[npc.player]!.party);
    } else if (victory) {
      // BattleScript_LocalTrainerBattleWon / BattleScript_LocalTwoTrainersDefeated
      if (npc.trainer2 === undefined) core.message("npc-trainer-defeated", { trainer: trainer.name });
      else core.message("two-trainers-defeated", { trainer: trainer.name, trainer2: state.trainers[npc.trainer2]!.name });
      prizeMoney = npc.prizeMoney * npc.moneyMultiplier;
      if (prizeMoney > 0) core.message("prize-money", { amount: prizeMoney, trainer: trainer.name });
      if (npc.paydayMoney > 0) {
        paydayMoney = npc.paydayMoney * npc.moneyMultiplier;
        core.message("payday-money", { amount: paydayMoney });
      }
      pickup(core, state.trainers[npc.player]!.party);
    } else {
      core.message("npc-battle-lost", { trainer: trainer.name });
    }
    npc.result = { victory, drew: outcome.type === "draw", prizeMoney, paydayMoney };
    this.finish(outcome);
  }

  protected override finish(outcome: TrainerBattleOutcome): void {
    super.finish(outcome);
    const npc = this.npc;
    npc.result ??= { victory: outcome.type === "won" && outcome.winner === "player", drew: outcome.type === "draw", prizeMoney: 0, paydayMoney: 0 };
    npc.faint = null;
    npc.shift = null;
    npc.faintSwitch = null;
  }

  /** Continua depois de uma resposta do jogador: termina HandleFaintedMonActions e segue o turno. */
  private resume(core: BattleCore): void {
    if (this.npc.faint && this.runFaintPipeline(core)) return;
    if (this.state.outcome) return;
    this.continueTurn(core);
    this.runTurns(core, false);
  }

  private syncHistory(core: BattleCore): void {
    const npc = this.npc;
    const start = this.cursors.get(core) ?? 0;
    const events = core.events;
    for (let i = start; i < events.length; i++) recordAiHistory(npc, this.data, events[i]!);
    this.cursors.set(core, events.length);
  }
}
