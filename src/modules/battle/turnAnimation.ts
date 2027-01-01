import sharp from "sharp";
import type { Container } from "../../core/container.js";
import type { BattleStat, BattlerId, FieldEvent } from "../../domain/battle/types.js";
import type { MajorStatus } from "../../domain/pokemon/types.js";
import { ballItemId, castformFormIndex, type AnimationStep, type PartySummaryInput, type StatName, type StatusAnimation } from "../battle-anim/index.js";
import { animationWaitMs, renderSequenceOffThread } from "../battle-anim/pool.js";
import type { BattleScene, DoubleBattleScene, SceneMon } from "../battle-render/index.js";
import type { BallStatus, PartnerTrainer, SceneTrainer } from "../battle-render/trainer.js";
import { battleLines, type TextContext } from "./battleText.js";

type AnyScene = BattleScene | DoubleBattleScene;
type SideEvent = Extract<FieldEvent, { side: BattlerId }>;

/** Golpes e animações gerais por turno no máximo (cada um leva de 0,3 a 1,8 s para rodar). */
const MAX_ANIMATED = 16;
/**
 * Quadros do jogo com uma mensagem na caixa de texto (golpe crítico, efetividade, desmaio): B_WAIT_TIME_LONG, a
 * espera do waitmessage depois desses textos nos scripts de batalha.
 */
const MESSAGE_FRAMES = 64;
/** BattleScript_Pausex20: pause B_WAIT_TIME_SHORT (include/constants/battle.h:310) */
const B_WAIT_TIME_SHORT = 32;
/**
 * A cena final fica parada no fim do GIF por esse tempo (quadros do jogo). Se algum cliente do Discord repetir o GIF
 * mesmo com loop = 1, a repetição só começaria depois disso, e até lá a mensagem já trocou para a imagem parada.
 */
const FINAL_HOLD_FRAMES = 180;
/** Tempo da parada final em ms, para descontar da duração do GIF. */
export const TURN_GIF_HOLD_MS = Math.round((FINAL_HOLD_FRAMES * 1000) / 60);

const STAT_ANIM: Record<BattleStat, StatName> = {
  attack: "attack",
  defense: "defense",
  speed: "speed",
  spAttack: "sp-attack",
  spDefense: "sp-defense",
  accuracy: "accuracy",
  evasion: "evasion",
};

const STATUS_ANIM: Record<MajorStatus | "confusion", StatusAnimation> = {
  sleep: "sleep",
  poison: "poison",
  toxic: "poison",
  paralysis: "paralysis",
  burn: "burn",
  freeze: "freeze",
  confusion: "confusion",
};

/** B_ANIM_RAIN_CONTINUES, B_ANIM_SUN_CONTINUES, B_ANIM_SANDSTORM_CONTINUES, B_ANIM_HAIL_CONTINUES */
const WEATHER_ANIM: Record<NonNullable<Extract<FieldEvent, { type: "weather" }>["weather"]>, string> = {
  rain: "Rain",
  sun: "Sun",
  sandstorm: "Sandstorm",
  hail: "Hail",
};

/** Mensagens do motor que o jogo acompanha com uma animação geral no próprio Pokémon (playanimation BS_ATTACKER). */
const MESSAGE_ANIM: Record<string, string> = {
  "ingrain-heal": "IngrainHeal",
  "wish-came-true": "WishHeal",
  "tightening-focus": "FocusPunchSetUp",
  "snatched-move": "SnatchMove",
  "knocked-off": "ItemKnockoff",
  "stole-item": "ItemSteal",
  "wrap-damage": "TurnTrap",
  // BattleScript_WatchesCarefully: B_ANIM_SAFARI_REACTION no selvagem
  "safari-watching": "SafariReaction",
  "safari-angry": "SafariReaction",
  "safari-eating": "SafariReaction",
  // BattleScript_TooScaredToMove / BattleScript_GhostGetOutGetOut
  "ghost-too-scared": "MonScared",
  "ghost-get-out": "GhostGetOut",
};
/** BattleScript_ThrowRock/ThrowBait: o treinador joga do lado do jogador (playanimation BS_ATTACKER), mesmo sem Pokémon em campo */
const THROW_ANIM: Record<string, string> = { "threw-rock": "SafariRockThrow", "threw-bait": "BaitThrow", "threw-pokeblock": "PokeblockThrow" };
/** B_ANIM_STATUS_* tocadas junto com mensagens (paixão, Curse, Nightmare) */
const MESSAGE_STATUS: Record<string, StatusAnimation> = {
  "in-love": "infatuation",
  "curse-damage": "curse",
  "nightmare-damage": "nightmare",
};
/** Mensagens que não aparecem na caixa de texto do turno (abertura e fim já têm a tela própria). */
const SILENT_MESSAGES = new Set(["trainer-battle-start", "npc-battle-start", "two-trainers-battle-start", "effect-not-implemented"]);

/** As falas do árbitro da Battle Arena, na caixa dele. */
const REFEREE_LINE = /^arena-(commence|thats-it|mind|skill|body|judged)/;

/** battle_controllers.h BALL_3_SHAKES_SUCCESS (BALL_NO_SHAKES..BALL_3_SHAKES_FAIL = número de balançadas) */
const BALL_3_SHAKES_SUCCESS = 4;


const POSITIONS: BattlerId[] = ["player", "foe", "player2", "foe2"];

function isDouble(scene: AnyScene): scene is DoubleBattleScene {
  return "mons" in scene;
}

function monAt(scene: AnyScene, side: BattlerId): SceneMon | null | undefined {
  if (isDouble(scene)) return scene.mons[side];
  return side === "player" ? scene.player : side === "foe" ? scene.foe : undefined;
}

function withMon(scene: AnyScene, side: BattlerId, mon: (SceneMon & { exp?: { current: number; levelStart: number; nextLevel: number } }) | null): AnyScene {
  if (isDouble(scene)) return { ...scene, mons: { ...scene.mons, [side]: mon } };
  if (side === "player") return { ...scene, player: mon && { ...scene.player, ...mon } };
  if (side === "foe") return { ...scene, foe: mon };
  return scene;
}

function opposite(side: BattlerId): BattlerId {
  return side === "player" || side === "player2" ? "foe" : "player";
}

function playerSide(side: BattlerId): boolean {
  return side === "player" || side === "player2";
}

function plain(line: string | undefined): string | undefined {
  return line?.replace(/\*\*/g, "").replace(/<@!?\d+>/g, "").replace(/<a?:\w+:\d+>\s?/g, "").trim() || undefined;
}

export interface TurnAnimationInput {
  container: Container;
  /** Cena no começo do turno (os mesmos Pokémon e HP de antes das ações). */
  before: AnyScene;
  /** Cena parada do fim do turno (a mesma da imagem estática); sem ela, o GIF para em como a cena ficou depois dos eventos. */
  after?: AnyScene;
  /**
   * Os Pokémon em campo no fim do turno, inclusive os desmaiados (a cena parada esconde esses): de onde vem quem
   * entra numa troca.
   */
  roster?: AnyScene;
  events: FieldEvent[];
  context: TextContext;
  /**
   * Abertura da batalha: o jogador (back = treinador de costas) joga a bola do primeiro Pokémon; contra treinador o
   * oponente (fronts) sai de cena mandando o dele. Contra selvagem o Pokémon já está lá e só a healthbox entra.
   */
  intro?: {
    back: string;
    /** batalha multi: o parceiro de costas ao lado do jogador */
    partner?: PartnerTrainer;
    fronts?: SceneTrainer[];
    partyStatus?: { player?: BallStatus[]; foe?: BallStatus[] };
    /** contra treinador, a abertura (HandleIntroSlide) e as barras entrando também vão no GIF (sem card de desafio) */
    slide?: boolean;
  };
  /** OPTION Cena de batalha DESLIGADA (HITMARKER_NO_ANIMATIONS): sem as animações dos golpes e dos status. */
  sceneOff?: boolean;
}

/** Tudo o que acontece no turno, em ordem, como passos de animação: nada aparece pronto de uma vez. */
/** playanimation (battle_script_commands.c:3855): estas tocam mesmo com a cena desligada; docastformchangeanimation não olha a opção. */
const SCENE_OFF_GENERAL = new Set(["SubstituteFade", "SnatchMove", "SilphScoped", "CastformChange"]);

/**
 * Cena desligada (battle_main.c:2259, HITMARKER_NO_ANIMATIONS): Cmd_attackanimation (battle_script_commands.c:1667)
 * troca o golpe por BattleScript_Pausex20, menos Transform e Substitute; Cmd_playanimation (3849) faz o mesmo com as
 * gerais, menos B_ANIM_STATS_CHANGE, SNATCH_MOVE, SUBSTITUTE_FADE e SILPH_SCOPED; Cmd_statusanimation e
 * Cmd_status2animation (5495-5539) não tocam nada, e a mensagem que vem depois fica na caixa. As animações dos
 * controladores (bola, Substitute saindo e voltando), as barras de HP e de EXP, as trocas e os desmaios continuam.
 */
function withoutScene(steps: AnimationStep[]): AnimationStep[] {
  return steps.map((step): AnimationStep => {
    if (step.kind === "move") return step.move === "transform" || step.move === "substitute" ? step : { kind: "still", scene: step.scene, frames: B_WAIT_TIME_SHORT };
    if (step.kind !== "general") return step;
    if (step.animation.kind === "status") return { kind: "still", scene: step.scene, frames: MESSAGE_FRAMES };
    if (step.animation.kind === "general" && !SCENE_OFF_GENERAL.has(step.animation.name)) return { kind: "still", scene: step.scene, frames: B_WAIT_TIME_SHORT };
    return step;
  });
}

export function turnAnimationSteps(input: TurnAnimationInput): AnimationStep[] {
  const steps = sceneSteps(input);
  return input.sceneOff ? withoutScene(steps) : steps;
}

function sceneSteps({ container, before, after, roster, events, context, intro }: TurnAnimationInput): AnimationStep[] {
  const steps: AnimationStep[] = [];
  let scene: AnyScene = { ...before, textbox: { mode: "empty" } };
  // abertura: quem ainda vai ser mandado fica fora de campo e os treinadores aparecem no lugar
  const pending = { player: !!intro, foe: !!intro?.fronts };
  if (intro) {
    for (const side of POSITIONS) if (pending[playerSide(side) ? "player" : "foe"]) scene = withMon(scene, side, null);
    scene = isDouble(scene)
      ? { ...scene, playerTrainer: intro.back, ...(intro.partner ? { partnerTrainer: intro.partner } : {}), ...(intro.fronts ? { foeTrainers: intro.fronts } : {}) }
      : { ...scene, playerTrainer: intro.back, ...(intro.fronts ? { foeTrainer: intro.fronts[0] ?? null } : {}), healthboxes: { player: true, foe: true } };
    // as barras de Poké Balls do desafio continuam na tela até cada treinador jogar a bola
    if (intro.partyStatus) scene = { ...scene, partyStatus: intro.partyStatus };
    // selvagem: a abertura (HandleIntroSlide) vem antes de tudo; contra treinador ela fica no card do desafio, a não
    // ser na multi, que abre direto no GIF (BattleIntroDrawPartySummaryScreens: as barras entram antes da mensagem)
    if (!intro.fronts || intro.slide) steps.push({ kind: "intro-slide", scene, back: intro.back, ...(intro.partner ? { partnerBack: intro.partner } : {}), ...(intro.fronts ? { fronts: intro.fronts } : {}) });
    if (intro.fronts && intro.slide && scene.partyStatus) steps.push({ kind: "party-summary", scene: { ...scene, partyStatus: null }, summaries: summariesOf(scene, intro.fronts, !!intro.partner) });
  }
  let final: AnyScene | undefined = after;
  let animated = 0;
  const live = structuredClone(context);
  const lines = (event: FieldEvent) => battleLines(container, [event], live).filter((line) => !line.startsWith("-# ")).map(plain).filter((line): line is string => !!line);
  const text = (event: FieldEvent) => lines(event).at(-1);
  const show = (line: string | undefined): AnyScene => {
    if (line) scene = { ...scene, textbox: { mode: "message", text: line } };
    return scene;
  };
  // a última mensagem continua na caixa de texto durante as animações seguintes, como no jogo
  const say = (event: FieldEvent): AnyScene => show(text(event));
  const message = (line: string | undefined) => {
    if (!line) return;
    show(line);
    steps.push({ kind: "still", scene, frames: MESSAGE_FRAMES });
  };
  // BattleScript_ArenaTurnBeginning e ArenaDoJudgment: cada categoria é anunciada e só depois as notas dela aparecem
  const marks: number[] = [];
  let score: [number, number] = [0, 0];
  const referee = (line: string, key: string, params: Record<string, string | number>) => {
    if (isDouble(scene)) return;
    const { player, foe } = scene;
    const speak = (judging: boolean, frames = MESSAGE_FRAMES) => {
      const judgment = judging && player && foe ? { names: [player.name, foe.name] as [string, string], marks: [...marks], score } : undefined;
      steps.push({ kind: "still", scene: { ...scene, textbox: { mode: "empty" }, referee: { text: line, ...(judgment ? { judgment } : {}) } } as BattleScene, frames });
    };
    if (key === "arena-commence" || key === "arena-thats-it") return speak(false);
    speak(true);
    if (key.startsWith("arena-judged")) return;
    marks.push(Number(params.mark));
    score = [Number(params.ours), Number(params.theirs)];
    speak(true);
  };
  const general = (step: Omit<Extract<AnimationStep, { kind: "general" }>, "kind" | "scene">) => {
    steps.push({ kind: "general", scene, ...step });
    animated++;
  };
  const anyone = (): BattlerId | undefined => POSITIONS.find((side) => monAt(scene, side));
  // Substitute: quem está atrás do boneco (behindSubstitute) e o que o sprite mostra agora (scene: boneco ou Pokémon)
  const behind = new Set<BattlerId>(POSITIONS.filter((side) => monAt(scene, side)?.substitute));
  const setSubstitute = (side: BattlerId, value: boolean) => {
    const mon = monAt(scene, side);
    if (mon) scene = withMon(scene, side, { ...mon, substitute: value });
  };
  // Special_SubstituteToMon: o boneco sai de lado e o Pokémon volta (antes do golpe, da troca ou do desmaio)
  const unveil = (side: BattlerId) => {
    if (!monAt(scene, side)?.substitute) return;
    general({ animation: { kind: "special", name: "SubstituteToMon" }, attacker: side });
    setSubstitute(side, false);
  };
  // Special_MonToSubstitute: o Pokémon sai de lado e o boneco volta
  const veil = (side: BattlerId) => {
    const mon = monAt(scene, side);
    if (!behind.has(side) || !mon || mon.substitute) return;
    general({ animation: { kind: "special", name: "MonToSubstitute" }, attacker: side });
    setSubstitute(side, true);
  };
  // Quem entra numa troca: o Pokémon desse lado no fim do turno, com o HP e o status de antes do que veio depois.
  const arriving = (index: number, side: BattlerId): SceneMon | undefined => {
    const mon = roster && monAt(roster, side);
    if (!mon) return undefined;
    let hp = mon.hp;
    let status = mon.status;
    for (const later of events.slice(index + 1)) {
      if (!("side" in later) || later.side !== side) continue;
      if (later.type === "send-out") break;
      if (later.type === "damage") hp = later.hp + later.amount;
      else if (later.type === "heal") hp = later.hp - later.amount;
      else if (later.type === "status") status = null;
      else continue;
      if (later.type !== "status") break;
    }
    return { ...mon, hp: Math.max(0, Math.min(mon.maxHp, hp)), status };
  };
  const activePlayer = (partyIndex: number) => {
    if (isDouble(scene)) return undefined;
    const mon = scene.player;
    return mon && mon.partyIndex === partyIndex && mon.exp ? { ...mon, exp: mon.exp } : undefined;
  };
  let expTarget = 0;
  let lastTarget: BattlerId | undefined;
  const fillExp = () => {
    const mon = isDouble(scene) ? undefined : scene.player;
    const exp = mon?.exp;
    if (!mon || !exp) return;
    const to = Math.min(expTarget, exp.nextLevel);
    if (to <= exp.current) return;
    steps.push({ kind: "exp", scene: scene as BattleScene, from: exp.current, to });
    scene = withMon(scene, "player", { ...mon, exp: { ...exp, current: to } });
  };

  for (let i = 0; i < events.length && animated < MAX_ANIMATED; i++) {
    const event = events[i]!;
    switch (event.type) {
      case "move-used": {
        const attacker = event.side;
        if (!monAt(scene, attacker)) break;
        const rest = events.slice(i + 1);
        const nextMove = rest.findIndex((entry) => entry.type === "move-used");
        const own = nextMove < 0 ? rest : rest.slice(0, nextMove);
        // Errou ou falhou: o jogo não toca a animação (só a mensagem).
        if (own.some((entry) => (entry.type === "move-missed" || entry.type === "move-failed" || entry.type === "no-pp") && entry.side === attacker)) {
          message(text(event));
          break;
        }
        const hit = own.find((entry): entry is SideEvent => "side" in entry && entry.side !== attacker && (entry.type === "damage" || entry.type === "status" || entry.type === "stat-change" || entry.type === "effectiveness"));
        const target = hit?.side && monAt(scene, hit.side) ? hit.side : opposite(attacker);
        const damage = own.find((entry): entry is Extract<FieldEvent, { type: "damage" }> => entry.type === "damage" && entry.side === target);
        say(event);
        unveil(attacker);
        steps.push({ kind: "move", scene: say(event), move: event.move, attacker, target: monAt(scene, target) ? target : attacker, damage: damage?.amount ?? 0, turn: 1 });
        lastTarget = monAt(scene, target) ? target : undefined;
        animated++;
        veil(attacker);
        // Transform: dali em diante o atacante aparece com a pic do alvo (HandleSpeciesGfxDataChange).
        const user = monAt(scene, attacker);
        const copied = monAt(scene, target);
        if (event.move === "transform" && user && copied && target !== attacker) {
          scene = withMon(scene, attacker, { ...user, species: copied.species, form: copied.form, ...(copied.personality !== undefined ? { personality: copied.personality } : {}) });
        }
        break;
      }
      case "damage":
      case "heal": {
        const mon = monAt(scene, event.side);
        if (!mon) break;
        // BattleScript_LeechSeedTurnDrain: playanimation B_ANIM_LEECH_SEED_DRAIN do semeado para quem plantou
        if (event.type === "damage" && event.cause === "leech-seed") {
          const drain = events.slice(i + 1).find((entry): entry is Extract<FieldEvent, { type: "heal" }> => entry.type === "heal" && entry.side !== event.side);
          const seeder = drain?.side && monAt(scene, drain.side) ? drain.side : opposite(event.side);
          // ENDTURN_LEECH_SEED: animArg1 = quem plantou (atacante da animação), animArg2 = o semeado; as bolinhas vão do semeado para quem plantou
          if (monAt(scene, seeder)) general({ animation: { kind: "general", name: "LeechSeedDrain" }, attacker: seeder, target: event.side });
        }
        // hitanimation (o alvo pisca) só no dano de golpe; depois healthbarupdate leva a barra até o HP novo
        const blink = event.type === "damage" && (event.cause === "move" || event.cause === "confusion" || event.cause === "disobedient") && event.amount > 0;
        if (mon.hp !== event.hp) steps.push({ kind: "hp", scene, side: event.side, from: mon.hp, to: event.hp, blink });
        scene = withMon(scene, event.side, { ...mon, hp: event.hp });
        if (event.type === "damage" && event.critical) message("Um golpe crítico!");
        break;
      }
      case "move-missed":
      case "move-failed":
        message(text(event));
        break;
      case "effectiveness":
        if (monAt(scene, event.side)) message(text(event));
        break;
      case "stat-change": {
        if (!monAt(scene, event.side)) break;
        // "não vai mais subir/descer": só a mensagem
        if (event.capped) {
          message(text(event));
          break;
        }
        const same = [event];
        while (events[i + 1]?.type === "stat-change") {
          const next = events[i + 1] as Extract<FieldEvent, { type: "stat-change" }>;
          if (next.side !== event.side || next.capped || Math.sign(next.stages) !== Math.sign(event.stages)) break;
          same.push(next);
          i++;
        }
        const stages = (event.stages > 0 ? 1 : -1) * (Math.abs(event.stages) >= 2 ? 2 : 1);
        const stat = same.length > 1 ? "multiple" : STAT_ANIM[event.stat];
        say(same.at(-1)!);
        general({ animation: { kind: "stat", stat, stages: stages as 1 | 2 | -1 | -2 }, attacker: event.side });
        break;
      }
      case "status": {
        const mon = monAt(scene, event.side);
        if (!mon) break;
        scene = withMon(scene, event.side, { ...mon, status: event.status });
        say(event);
        general({ animation: { kind: "status", status: STATUS_ANIM[event.status] }, attacker: event.side });
        break;
      }
      case "status-cured": {
        const mon = monAt(scene, event.side);
        if (mon) scene = withMon(scene, event.side, { ...mon, status: null });
        message(text(event));
        break;
      }
      case "status-tick": {
        if (!monAt(scene, event.side)) break;
        say(event);
        general({ animation: { kind: "status", status: STATUS_ANIM[event.status] }, attacker: event.side });
        break;
      }
      case "faint": {
        if (!monAt(scene, event.side)) break;
        unveil(event.side);
        behind.delete(event.side);
        steps.push({ kind: "faint", scene, side: event.side });
        scene = withMon(scene, event.side, null);
        message(text(event));
        break;
      }
      case "withdraw": {
        // Special_SwitchOut*Mon: o Pokémon volta para a bola (raio vermelho e encolhe); a healthbox some junto
        say(event);
        unveil(event.side);
        behind.delete(event.side);
        if (monAt(scene, event.side)) general({ animation: { kind: "special", name: playerSide(event.side) ? "SwitchOutPlayerMon" : "SwitchOutOpponentMon" }, attacker: event.side });
        scene = withMon(scene, event.side, null);
        break;
      }
      case "send-out": {
        say(event);
        const mon = arriving(i, event.side);
        if (!mon) break;
        const team = playerSide(event.side) ? "player" : "foe";
        // abertura de dupla: Task_StartSendOutAnim manda os dois do mesmo lado juntos
        const next = events[i + 1];
        const partner = pending[team] && next?.type === "send-out" && next.side !== event.side && playerSide(next.side) === playerSide(event.side) ? next : undefined;
        const covered = !!mon.substitute;
        // sText_TwoTrainersSentPkmn: a frase do segundo treinador é outra página, e os dois mandam juntos depois dela
        const paged = !!partner && team === "foe" && !!context.field?.foeSpeaker;
        if (paged) message(text(event));
        scene = withMon(scene, event.side, { ...mon, substitute: false });
        if (partner) {
          const second = arriving(i + 1, partner.side);
          if (second) scene = withMon(scene, partner.side, second);
          show(paged ? text(partner) : [text(event), text(partner)].filter(Boolean).join(" "));
          i++;
        }
        if (!isDouble(scene) && scene.healthboxes) scene = { ...scene, healthboxes: { ...scene.healthboxes, [event.side]: true } };
        const trainer = pending[team] ? (team === "player" ? { back: intro!.back, ...(intro!.partner ? { partnerBack: intro!.partner } : {}) } : intro?.fronts ? { fronts: intro.fronts } : undefined) : undefined;
        // o treinador vira sprite no passo (sai de cena jogando a bola) e não volta mais; a barra de Poké Balls
        // desse lado sai junto (Task_HidePartyStatusSummary) e a do outro lado continua parada na cena
        const statuses = pending[team] ? scene.partyStatus?.[team] : null;
        const multi = team === "foe" ? (intro?.fronts?.length ?? 0) === 2 : !!intro?.partner;
        const summary: PartySummaryInput | undefined = statuses ? { side: team, statuses, ...(multi ? { multi: true } : {}) } : undefined;
        const partyStatus = scene.partyStatus ? { ...scene.partyStatus, [team]: null } : null;
        if (team === "player") scene = isDouble(scene) ? { ...scene, playerTrainer: null, partnerTrainer: null, partyStatus } : { ...scene, playerTrainer: null, partyStatus };
        else scene = isDouble(scene) ? { ...scene, foeTrainers: null, partyStatus } : { ...scene, foeTrainer: null, partyStatus };
        pending[team] = false;
        // com o Steven de parceiro, ele é anunciado primeiro (sText_InGamePartnerSentOutZGoN), mas a esquerda continua sendo a do jogador
        const [first, second] = partner && event.side === "player2" ? [partner.side, event.side] : [event.side, partner?.side];
        steps.push({ kind: "send-out", scene, side: first, ...(second ? { partner: second } : {}), ...(trainer ? { trainer } : {}), ...(summary ? { summary } : {}) });
        if (covered) {
          behind.add(event.side);
          veil(event.side);
        }
        break;
      }
      case "battle-start": {
        // Pokémon selvagem: a healthbox entra (SpriteCB_WildMonShowHealthbox) e a mensagem fica na tela
        const line = text(event);
        if (!intro || !monAt(scene, "foe")) {
          message(line);
          break;
        }
        show(line);
        steps.push({ kind: "send-out", scene, side: "foe", healthboxOnly: true });
        steps.push({ kind: "still", scene, frames: MESSAGE_FRAMES });
        break;
      }
      case "item-used": {
        const line = text(event);
        // a Poké Ball é jogada com essa mensagem na caixa de texto
        if (events[i + 1]?.type === "ball-thrown") show(line);
        else message(line);
        break;
      }
      case "ball-thrown": {
        const said = lines(event);
        if (scene.textbox?.mode !== "message") show(said[0]);
        if (!monAt(scene, "foe")) {
          message(said.at(-1));
          break;
        }
        // PlayerHandleBallThrowAnim: Special_BallThrow com ballThrowCaseId = balançadas ou BALL_3_SHAKES_SUCCESS
        // no Safari do Emerald (B_ANIM_BALL_THROW_WITH_TRAINER) quem joga é o treinador, que está em campo
        const withTrainer = scene.versionGroup === "emerald" && !!scene.playerTrainer;
        general({ animation: { kind: "special", name: withTrainer ? "BallThrowWithTrainer" : "BallThrow", ball: ballItemId(event.ball), ballCase: event.caught ? BALL_3_SHAKES_SUCCESS : event.shakes }, attacker: "player", target: "foe" });
        if (event.caught) {
          // a bola fica parada no chão no lugar do Pokémon (a healthbox continua) enquanto a mensagem aparece
          const landed = (target: AnyScene): AnyScene => (isDouble(target) ? withMon(target, "foe", null) : { ...target, ball: { item: event.ball, state: "landed" } });
          scene = landed(scene);
          if (final) final = landed(final);
        }
        message(said.at(-1));
        break;
      }
      case "weather": {
        const line = text(event);
        // Chuva/sol/tempestade/granizo continuando no fim do turno ou trazidos por habilidade (Drizzle...): o jogo
        // toca B_ANIM_*_CONTINUES, e também com o clima do mapa no começo. Vindo de golpe, a animação já foi a do golpe; no fim do clima só a mensagem.
        const play = event.weather && (event.state === "continue" || event.state === "field" || (event.state === "start" && events[i - 1]?.type === "ability"));
        const at = anyone();
        if (!play || !at) {
          message(line);
          break;
        }
        show(line);
        general({ animation: { kind: "general", name: WEATHER_ANIM[event.weather!] }, attacker: at, target: at });
        break;
      }
      case "held-item": {
        const line = text(event);
        if (event.message === "fled-using-item") {
          // BattleScript_SmokeBallEscape: B_ANIM_SMOKEBALL_ESCAPE
          if (monAt(scene, event.side)) {
            show(line);
            general({ animation: { kind: "general", name: "SmokeballEscape" }, attacker: event.side });
          }
          break;
        }
        if (!monAt(scene, event.side)) break;
        // B_ANIM_FOCUS_BAND na Focus Band; os outros itens segurados (frutas, Leftovers, Shell Bell, ervas) tocam
        // B_ANIM_HELD_ITEM_EFFECT antes da mensagem
        show(line);
        general({ animation: { kind: "general", name: event.message === "hung-on" ? "FocusBand" : "HeldItemEffect" }, attacker: event.side });
        break;
      }
      case "ability": {
        // Drizzle/Drought/Sand Stream: a frase fica na caixa durante o B_ANIM_*_CONTINUES do evento de clima seguinte
        if (events[i + 1]?.type === "weather") {
          show(text(event));
          break;
        }
        message(text(event));
        break;
      }
      case "run":
      case "forfeit":
        message(text(event));
        break;
      case "message": {
        // abertura no próprio GIF (multi): BattleIntroPrintTrainerWantsToBattle depois das barras
        if (event.key === "trainer-battle-start" && intro?.slide) {
          message(text(event));
          break;
        }
        if (SILENT_MESSAGES.has(event.key)) break;
        const line = text(event);
        const params = event.params ?? {};
        if (REFEREE_LINE.test(event.key) && line) {
          referee(line, event.key, params);
          break;
        }
        const side = typeof params.side === "string" && POSITIONS.includes(params.side as BattlerId) ? (params.side as BattlerId) : undefined;
        // Move_SUBSTITUTE já terminou com o boneco no lugar (AnimTask_MonToSubstitute)
        if (event.key === "made-substitute" && side) {
          behind.add(side);
          setSubstitute(side, true);
          message(line);
          break;
        }
        // BattleScript_SubstituteFade: playanimation B_ANIM_SUBSTITUTE_FADE e depois a mensagem
        if (event.key === "substitute-faded" && side) {
          behind.delete(side);
          if (monAt(scene, side)?.substitute) {
            general({ animation: { kind: "general", name: "SubstituteFade" }, attacker: side });
            setSubstitute(side, false);
          }
          message(line);
          break;
        }
        // BattleScript_CastformChange: docastformchangeanimation (animArg = forma nova) e depois a mensagem
        if (event.key === "castform-transformed" && side && monAt(scene, side)) {
          const form = String(params.form ?? "normal");
          general({ animation: { kind: "general", name: "CastformChange", arg: castformFormIndex(form === "normal" ? "default" : form) }, attacker: side });
          scene = withMon(scene, side, { ...monAt(scene, side)!, form: form === "normal" ? "default" : form });
          message(line);
          break;
        }
        if (THROW_ANIM[event.key]) {
          show(line);
          general({ animation: { kind: "general", name: THROW_ANIM[event.key]! }, attacker: "player", target: "foe" });
          break;
        }
        // Future Sight/Doom Desire caem no alvo; Knock Off toca no Pokémon que perdeu o item (playanimation BS_TARGET)
        const at = event.key === "knocked-off" ? (lastTarget ?? (side && opposite(side))) : side;
        const name =
          event.key === "took-future-attack" ? (params.move === "doom-desire" ? "DoomDesireHit" : "FutureSightHit") : MESSAGE_ANIM[event.key];
        const status = MESSAGE_STATUS[event.key];
        // o Emerald não tem B_ANIM_SAFARI_REACTION: o selvagem observando é só a mensagem
        if (!at || !monAt(scene, at) || (!name && !status) || (name === "SafariReaction" && scene.versionGroup === "emerald")) {
          message(line);
          break;
        }
        show(line);
        if (status) {
          general({ animation: { kind: "status", status }, attacker: at });
          break;
        }
        // General_TurnTrap escolhe Bind/Fire Spin/Whirlpool/Clamp/Sand Tomb pelo golpe (AnimTask_GetTrappedMoveAnimId)
        const arg = event.key === "wrap-damage" ? container.gameData.move(String(params.move ?? ""))?.id : undefined;
        general({ animation: { kind: "general", name: name!, ...(arg !== undefined ? { arg } : {}) }, attacker: at });
        break;
      }
      case "exp-gained": {
        message(text(event));
        const mon = activePlayer(event.partyIndex);
        if (!mon) break;
        // Task_GiveExpWithExpBar: a barra anda até a EXP nova ou até encher (aí vem o level up)
        expTarget = mon.exp.current + event.amount;
        fillExp();
        break;
      }
      case "level-up": {
        const mon = activePlayer(event.partyIndex);
        if (mon) {
          // Special_LevelUp e Task_UpdateLvlInHealthbox: nível, HP e barra de EXP novos na healthbox
          steps.push({ kind: "level-up", scene, side: "player" });
          const growth = container.gameData.species(mon.species)?.growthRate;
          const levelStart = growth ? container.gameData.experienceForLevel(growth, event.level) : mon.exp.nextLevel;
          const nextLevel = growth ? container.gameData.experienceForLevel(growth, Math.min(100, event.level + 1)) : levelStart;
          const maxHp = event.stats.hp;
          scene = withMon(scene, "player", { ...mon, level: event.level, maxHp, hp: Math.max(0, Math.min(maxHp, mon.hp + maxHp - mon.maxHp)), exp: { current: levelStart, levelStart, nextLevel } });
        }
        message(text(event));
        if (mon) fillExp();
        break;
      }
    }
  }
  if (!steps.length) return [];
  return [...steps, { kind: "still", scene: final ?? scene, frames: FINAL_HOLD_FRAMES }];
}

/**
 * Último quadro do GIF como PNG (a imagem parada fica idêntica ao fim da animação) e o momento em que a animação
 * acaba: soma dos delays dos quadros menos a parada final.
 */
export async function gifEnding(gif: Buffer): Promise<{ png: Buffer; durationMs: number }> {
  const { delay, pages } = await sharp(gif, { pages: -1, limitInputPixels: false }).metadata();
  const png = await sharp(gif, { page: Math.max(0, (pages ?? 1) - 1) }).png().toBuffer();
  const total = (delay ?? []).reduce((sum, ms) => sum + ms, 0);
  return { png, durationMs: Math.max(0, total - TURN_GIF_HOLD_MS) };
}

/**
 * Atraso entre a edição confirmada e o GIF começar a tocar no Discord: entrega do evento mais o download do arquivo.
 * Errar para mais não aparece (o fim do GIF e a imagem parada são o mesmo quadro); errar para menos cortaria a animação.
 */
export const playbackStartDelay = (bytes: number) => 300 + Math.round(bytes / 1500);

/** As barras de Poké Balls da cena (oponente primeiro, como em BattleIntroDrawPartySummaryScreens). */
function summariesOf(scene: AnyScene, fronts: SceneTrainer[], multiPlayer = false): PartySummaryInput[] {
  const party = scene.partyStatus;
  const list: PartySummaryInput[] = [];
  if (party?.foe) list.push({ side: "foe", statuses: party.foe, ...(fronts.length === 2 ? { multi: true } : {}) });
  if (party?.player) list.push({ side: "player", statuses: party.player, ...(multiPlayer ? { multi: true } : {}) });
  return list;
}

/**
 * Card do desafio de um treinador: a abertura (HandleIntroSlide) traz o treinador e o jogador, e o GIF para na cena
 * com a mensagem e as Poké Balls de cada lado.
 */
export function renderTrainerIntroAnimation(input: { slide: AnyScene; still: AnyScene; back: string; partnerBack?: PartnerTrainer; fronts: SceneTrainer[] }): Promise<Buffer> {
  return renderSequenceOffThread(
    [
      { kind: "intro-slide", scene: input.slide, back: input.back, ...(input.partnerBack ? { partnerBack: input.partnerBack } : {}), fronts: input.fronts },
      // BattleIntroDrawPartySummaryScreens: as barras entram junto com a mensagem do desafio
      { kind: "party-summary", scene: { ...input.still, partyStatus: null }, summaries: summariesOf(input.still, input.fronts, !!input.partnerBack) },
      { kind: "still", scene: input.still, frames: FINAL_HOLD_FRAMES },
    ],
    { scale: 3, loop: 1 },
  );
}

/**
 * O outro lado da batalha entre jogadores: cada posição vira a do lado oposto (B_POSITION_OPPONENT_LEFT <->
 * B_POSITION_PLAYER_LEFT, como o SWAPPED de battle-render/view.ts), para o turno ser animado com o time de quem vê
 * de costas. Os textos continuam os mesmos (os nomes trocam de posição junto em mirroredContext).
 */
const MIRRORED: Record<BattlerId, BattlerId> = { player: "foe", foe: "player", player2: "foe2", foe2: "player2" };

function isBattler(value: unknown): value is BattlerId {
  return typeof value === "string" && value in MIRRORED;
}

function mirroredKeys<T>(record: Partial<Record<BattlerId, T>> | undefined): Partial<Record<BattlerId, T>> | undefined {
  return record && Object.fromEntries(Object.entries(record).map(([position, value]) => [isBattler(position) ? MIRRORED[position] : position, value]));
}

export function mirroredEvents(events: FieldEvent[]): FieldEvent[] {
  const mirrored = events.map((event) => {
    const copy = { ...event } as Record<string, unknown>;
    if (isBattler(copy.side)) copy.side = MIRRORED[copy.side];
    if (isBattler(copy.target)) copy.target = MIRRORED[copy.target];
    if (event.type === "battle-start") copy.foe = { ...event.foe, side: MIRRORED[event.foe.side] };
    if (event.type === "message" && event.params) {
      const params = Object.fromEntries(Object.entries(event.params).map(([key, value]) => [key, isBattler(value) ? MIRRORED[value] : value]));
      // sText_LinkTrainerWantsToBattle: cada console mostra o nome de quem está do outro lado
      if (event.key === "trainer-battle-start") Object.assign(params, { player: event.params.foe ?? "", foe: event.params.player ?? "" });
      copy.params = params;
    }
    return copy as FieldEvent;
  });
  // abertura: cada console mostra primeiro o oponente mandando os Pokémon dele e depois os seus
  // (BattleIntroOpponent1SendsOutMonAnimation antes de BattleIntroPlayer1SendsOutMonAnimation)
  const start = mirrored.findIndex((event) => event.type === "message" && event.key === "trainer-battle-start") + 1;
  if (start > 0) {
    let end = start;
    while (mirrored[end]?.type === "send-out") end++;
    const sent = mirrored.slice(start, end) as Extract<FieldEvent, { type: "send-out" }>[];
    mirrored.splice(start, sent.length, ...sent.filter((event) => !playerSide(event.side)), ...sent.filter((event) => playerSide(event.side)));
  }
  return mirrored;
}

export function mirroredContext(context: TextContext): TextContext {
  const field = context.field;
  if (!field) return context;
  return {
    ...context,
    field: { ...field, names: mirroredKeys(field.names)!, trainers: mirroredKeys(field.trainers)!, ...(field.suffix ? { suffix: mirroredKeys(field.suffix) } : {}) },
  };
}

/** Com a fila das animações maior que isto, o turno sai na hora com a cena parada. */
const TURN_PATIENCE_MS = 6_000;

/** GIF do turno (toca uma vez e para na cena final) ou undefined: nada para animar, ou gente demais na fila. */
export async function renderTurnAnimation(input: TurnAnimationInput): Promise<Buffer | undefined> {
  const steps = turnAnimationSteps(input);
  if (!steps.length || animationWaitMs() > TURN_PATIENCE_MS) return undefined;
  return renderSequenceOffThread(steps, { scale: 3, loop: 1 });
}
