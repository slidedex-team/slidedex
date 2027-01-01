import type { Container } from "../../core/container.js";
import type { BattleEvent, BattlerId, BattleStat, BattleView, FieldEvent, PokeblockColor } from "../../domain/battle/types.js";
import type { MajorStatus } from "../../domain/pokemon/types.js";
import type { TrainerBattleView } from "../../domain/battle/index.js";
import type { PokemonType } from "../../domain/types.js";
import { TYPE_LABELS } from "../presentation/labels.js";
import { withMonEmojis } from "../pokemon/monEmoji.js";

const STAT_NAMES: Record<BattleStat, string> = {
  attack: "O Ataque",
  defense: "A Defesa",
  speed: "A Velocidade",
  spAttack: "O Ataque Especial",
  spDefense: "A Defesa Especial",
  accuracy: "A Precisão",
  evasion: "A Evasão",
};

const STATUS_GAINED: Record<MajorStatus, string> = {
  sleep: "{who} adormeceu!",
  poison: "{who} foi envenenado!",
  toxic: "{who} foi gravemente envenenado!",
  burn: "{who} foi queimado!",
  freeze: "{who} foi congelado!",
  paralysis: "{who} ficou paralisado! Talvez não consiga se mover!",
};

const STATUS_CURED: Record<MajorStatus, string> = {
  sleep: "{who} acordou!",
  poison: "{who} foi curado do veneno!",
  toxic: "{who} foi curado do veneno!",
  burn: "A queimadura de {who} foi curada!",
  freeze: "{who} descongelou!",
  paralysis: "{who} foi curado da paralisia!",
};

const STATUS_TICK: Record<MajorStatus | "confusion", string> = {
  sleep: "{who} está dormindo profundamente.",
  poison: "{who} sofreu dano do veneno!",
  toxic: "{who} sofreu dano do veneno!",
  burn: "{who} sofreu dano da queimadura!",
  freeze: "{who} está congelado!",
  paralysis: "{who} está paralisado! Não consegue se mover!",
  confusion: "{who} está confuso!",
};

const WEATHER_TEXT: Record<NonNullable<BattleView["weather"]>, Record<"start" | "continue" | "end" | "field", string>> = {
  rain: { start: "Começou a chover!", continue: "A chuva continua.", end: "A chuva parou.", field: "Está chovendo." },
  sun: { start: "A luz do sol ficou forte!", continue: "A luz do sol está forte.", end: "A luz do sol enfraqueceu.", field: "A luz do sol está forte." },
  sandstorm: { start: "Uma tempestade de areia se formou!", continue: "A tempestade de areia continua.", end: "A tempestade de areia passou.", field: "Uma tempestade de areia está castigando o lugar." },
  hail: { start: "Começou a cair granizo!", continue: "O granizo continua.", end: "O granizo parou.", field: "Está caindo granizo." },
};

const BALL_SHAKES = ["Ah, não! O Pokémon escapou!", "Ahh! Parecia que tinha capturado!", "Argh! Foi por pouco!", "Droga! Quase consegui!"];

const MESSAGES: Record<string, string> = {
  "cant-escape": "Não dá para fugir!",
  "cant-escape-now": "Não dá para fugir!",
  "cant-switch": "{who} não pode ser trocado!",
  "already-in-battle": "{target} já está na batalha!",
  "pokemon-fainted": "{target} não tem energia para lutar!",
  "no-item": "Você não tem esse item.",
  "item-not-usable": "Não dá para usar isso agora.",
  "item-no-effect": "Não teria nenhum efeito.",
  "no-pp-left": "Não há PP restante para esse golpe!",
  "move-not-learned": "{target} não aprendeu {move}.",
  "nothing-happened": "Mas nada aconteceu!",
  "no-target": "Mas não havia alvo…",
  "one-hit-ko": "É um nocaute de um golpe só!",
  protect: "{who} se protegeu!",
  protected: "{who} se protegeu!",
  "endured-hit": "{who} aguentou o golpe!",
  "fled-from-battle": "{who} fugiu!",
  "fled-using-item": "Você fugiu sem problemas!",
  "poke-flute-played": "Você tocou a {item}.",
  "poke-flute-catchy": "Você tocou a {item}. Que música animada!",
  "poke-flute-awoke": "Os Pokémon que ouviram a flauta acordaram!",
  "blown-away": "{who} foi lançado para longe!",
  "woke-up": "{who} acordou!",
  "defrosted": "{who} descongelou!",
  "defrosted-by-move": "{who} descongelou!",
  "getting-pumped": "{who} está se concentrando!",
  "mist-start": "{who} ficou envolto em névoa!",
  "mist-end": "O Mist de {who} acabou!",
  "reflect-start": "O Reflect de {who} aumentou a Defesa!",
  "reflect-end": "O Reflect de {who} acabou!",
  "light-screen-start": "O Light Screen de {who} aumentou a Defesa Especial!",
  "light-screen-end": "O Light Screen de {who} acabou!",
  "safeguard-start": "A equipe de {who} foi coberta por um véu!",
  "safeguard-end": "A equipe de {who} não está mais protegida pelo Safeguard!",
  "mist-protected": "{who} está protegido pela névoa!",
  "leech-seed-start": "{who} foi semeado!",
  "leech-seed-miss": "{who} desviou do ataque!",
  "leech-seed-fail": "Não afeta {who}…",
  "freed-from-leech-seed": "{who} se livrou da Leech Seed!",
  "wrap-start": "{who} ficou preso!",
  "wrap-damage": "{who} está sendo machucado pelo aperto!",
  "wrap-end": "{who} se livrou do aperto!",
  "freed-from-wrap": "{who} se livrou do aperto!",
  "curse-start": "{who} cortou o próprio HP e amaldiçoou o oponente!",
  "curse-damage": "{who} sofre com a maldição!",
  "belly-drum": "{who} cortou o próprio HP e maximizou o Ataque!",
  "shared-pain": "Os Pokémon dividiram a dor!",
  "stat-changes-eliminated": "Todas as mudanças de atributo foram eliminadas!",
  "copied-stat-changes": "{who} copiou as mudanças de atributo do oponente!",
  "screens-shattered": "A barreira foi quebrada!",
  "bell-chimed": "Um sino tocou!",
  "party-healed": "A equipe foi curada!",
  "coins-scattered": "Moedas se espalharam por todo lado!",
  "payday-money": "Você pegou ₽{amount}!",
  "two-trainers-battle-start": "**{trainer}** e **{trainer2}** querem batalhar!",
  "npc-battle-start": "**{trainer}** quer batalhar!",
  "silph-scope-unveiled": "A Silph Scope revelou a identidade do Fantasma!",
  "ghost-was": "O Fantasma era {species}!",
  "ghost-too-scared": "{who} está com medo demais para se mover!",
  "ghost-get-out": "Fantasma: Saia daqui…… Saia daqui……",
  "threw-bait": "Você jogou isca para {who}!",
  "threw-rock": "Você jogou uma pedra em {who}!",
  "safari-watching": "{who} está observando com atenção!",
  "safari-angry": "{who} está furioso!",
  "safari-eating": "{who} está comendo!",
  "crept-closer": "Você se aproximou de {who}!",
  "cant-get-closer": "Você não consegue chegar mais perto!",
  "threw-pokeblock": "Você jogou um Pokéblock em {who}!",
  "pokeblock-curious": "{who} ficou curioso com o {pokeblock}!",
  "pokeblock-enthralled": "{who} adorou o {pokeblock}!",
  "pokeblock-ignored": "{who} nem ligou para o {pokeblock}!",
  "dont-leave-birch": "Prof. Birch: Não me deixe aqui desse jeito!",
  "out-of-safari-balls": "Locutor: Suas Safari Balls acabaram! Fim de jogo!",
  "box-full": "A CAIXA está cheia.",
  "box-full-catch": "A CAIXA está cheia! Você não pode capturar mais!",
  "ghost-dodged-ball": "Desviou da bola! Não dá para capturar este Pokémon!",
  "raid-no-catch": "Não dá para capturar o chefe da raid!",
  "raid-bar-broken": "💥 Uma barra de HP de {who} acabou! Faltam {bars}!",
  "raid-last-bar": "💥 {who} está na última barra de HP!",
  "raid-foe-defeated": "O chefe da raid foi derrotado!",
  "raid-no-share": "Você não tirou HP dele, então não ganhou EXP desta vez.",
  "raid-foe-left": "O tempo da raid acabou e {who} foi embora!",
  "no-running-from-trainer": "Não! Não dá para fugir de uma batalha contra treinador!",
  "trainer-blocked-ball": "O treinador bloqueou a Poké Ball! Não seja ladrão!",
  "enemy-about-to-switch": "{trainer} vai mandar **{name}**. Você vai trocar de Pokémon?",
  "two-trainers-defeated": "Você derrotou **{trainer}** e **{trainer2}**!",
  "npc-trainer-defeated": "Você derrotou **{trainer}**!",
  "prize-money": "Você ganhou ₽{amount} pela vitória!",
  "npc-battle-lost": "Você não tem mais Pokémon em condição de lutar!",
  "watching-carefully": "{who} está observando com atenção!",
  "foe-fled": "{who} fugiu!",
  "attacker-cant-escape": "{who} não consegue fugir!",
  "items-not-allowed": "Não dá para usar itens agora.",
  "picked-up": "{target} encontrou {item} com Pickup!",
  "incapable-of-power": "{who} parece incapaz de usar o próprio poder!",
  "palace-glint": "Um brilho surgiu nos olhos de {who}!",
  "palace-position": "{who} está se posicionando!",
  "palace-growl": "{who} começou a rosnar bem baixo!",
  "palace-eager": "{who} quer mais!",
  "loafing-around": "{who} está enrolando!",
  "ignored-orders-asleep": "{who} ignorou as ordens enquanto dormia!",
  "ignored-orders": "{who} ignorou as ordens!",
  "began-to-nap": "{who} começou a tirar uma soneca!",
  "wont-obey": "{who} não quer obedecer!",
  "turned-away": "{who} virou a cara!",
  "pretended-not-to-notice": "{who} fingiu que não percebeu!",
  "pp-reduced": "O PP de {move} foi reduzido!",
  revived: "{target} foi revivido!",
  "exp-boosted": "{target} ganhou EXP extra!",
  magnitude: "Magnitude {magnitude}!",
  "center-of-attention": "{who} virou o centro das atenções!",
  "nature-power": "Nature Power virou {move}!",
  "castform-transformed": "{who} se transformou!",
  traced: "{who} copiou {ability} de {target} com Trace!",
  "type-changed": "{ability} de {who} o deixou do tipo {type}!",
  "fell-in-love": "{who} se apaixonou!",
  "love-cured": "{who} superou a paixão!",
  "in-love": "{who} está apaixonado por {target}!",
  "immobilized-by-love": "{who} está imobilizado pela paixão!",
  "choice-locked": "A {item} só deixa usar {move}!",
  "pp-restored": "{who} restaurou o PP de {move}!",
  "berry-disliked": "{who} não gostou do sabor da {item}! Ficou confuso!",
  "transformed-into": "{who} se transformou em {species}!",
  "mirror-move-failed": "O Mirror Move falhou!",
  "learned-move": "{who} aprendeu {move}!",
  "sketched-move": "{who} copiou {move} com Sketch!",
  "changed-type": "{who} virou do tipo {type}!",
  "copied-ability": "{who} copiou a habilidade {ability} do oponente!",
  "swapped-abilities": "{who} trocou de habilidade com o oponente!",
  "tightening-focus": "{who} está se concentrando!",
  "lost-focus": "{who} perdeu a concentração e não conseguiu se mover!",
  "stole-item": "{who} roubou a {item} do oponente!",
  "knocked-off": "{who} derrubou a {item} do oponente!",
  "switched-items": "{who} trocou de item com o oponente!",
  "obtained-item": "{who} recebeu {item}.",
  "found-item": "{who} encontrou uma {item}!",
  "has-substitute": "{who} já tem um Substitute!",
  "substitute-too-weak": "Está fraco demais para criar um Substitute!",
  "arena-commence": "Árbitro: {who} contra {foe}! Que comece a batalha!",
  "arena-thats-it": "Árbitro: Tempo esgotado! Agora vamos ao julgamento para definir quem venceu!",
  "arena-mind": "Árbitro: Primeira categoria, Mente! O Pokémon que mostrou mais garra!",
  "arena-skill": "Árbitro: Segunda categoria, Técnica! O Pokémon que melhor usou os golpes!",
  "arena-body": "Árbitro: Terceira categoria, Corpo! O Pokémon com mais vitalidade!",
  "arena-judged-won": "Árbitro: Julgamento: {ours} a {theirs}! A vitória é de {who}, de {trainer}!",
  "arena-judged-lost": "Árbitro: Julgamento: {ours} a {theirs}! A vitória é de {who}, de {trainer}!",
  "arena-judged-tied": "Árbitro: Julgamento: 3 a 3! Temos um empate!",
  "arena-decision-won": "**{who}** derrotou **{foe}** por decisão do árbitro!",
  "arena-decision-lost": "**{who}** perdeu para **{foe}** por decisão do árbitro!",
  "arena-decision-tied": "**{who}** empatou com **{foe}** por decisão do árbitro!",
  "made-substitute": "{who} criou um Substitute!",
  "substitute-damaged": "{critical}O Substitute recebeu o dano no lugar de {who}!",
  "substitute-faded": "O Substitute de {who} sumiu!",
  "beat-up-attack": "Ataque de {name}!",
  "shrouded-magic-coat": "{who} se cobriu com Magic Coat!",
  "move-bounced": "O {move} de {who} foi refletido pelo Magic Coat!",
  "waits-for-target": "{who} espera o oponente fazer um movimento!",
  "snatched-move": "{who} roubou o golpe do oponente!",
  "sport-weakened": "{sport}",
  "but-no-effect": "Mas não teve efeito!",
  "perish-song-start": "Todos os Pokémon que ouviram a canção vão desmaiar em três turnos!",
  "charge-razor-wind": "{who} criou um redemoinho!",
  "charge-solar-beam": "{who} absorveu luz!",
  "charge-skull-bash": "{who} abaixou a cabeça!",
  "charge-sky-attack": "{who} está brilhando!",
  "charge-fly": "{who} voou bem alto!",
  "charge-dig": "{who} cavou um buraco!",
  "charge-dive": "{who} mergulhou!",
  "charge-bounce": "{who} pulou bem alto!",
  "must-recharge": "{who} precisa recarregar!",
  "fatigue-confusion": "{who} ficou confuso de cansaço!",
  "rage-building": "A raiva de {who} está aumentando!",
  "uproar-start": "{who} começou um tumulto!",
  "uproar-continues": "{who} continua fazendo tumulto!",
  "uproar-ends": "{who} se acalmou.",
  "woke-up-uproar": "{who} acordou com o tumulto!",
  "woke-up-in-uproar": "{who} acordou com o tumulto!",
  "cant-sleep-uproar": "Mas {who} não consegue dormir com o tumulto!",
  "uproar-kept-awake": "O tumulto mantém {who} acordado!",
  "bide-storing": "{who} está acumulando energia!",
  "bide-unleashed": "{who} liberou a energia!",
  "foresaw-attack": "{who} previu um ataque!",
  "chose-doom-desire": "{who} escolheu Doom Desire como destino!",
  "hp-full": "O HP de {who} está cheio!",
  "nightmare-start": "{who} começou a ter um pesadelo!",
  "nightmare-damage": "{who} está preso num pesadelo!",
  "planted-roots": "{who} criou raízes!",
  "ingrain-heal": "{who} absorveu nutrientes pelas raízes!",
  "anchored-itself": "{who} está preso pelas raízes!",
  "failed-to-spit-up": "Mas não conseguiu cuspir nada!",
  "failed-to-swallow": "Mas não conseguiu engolir nada!",
  "cant-stockpile": "{who} não consegue acumular mais!",
  "destiny-bond-start": "{who} quer levar o oponente junto!",
  "grudge-start": "{who} quer que o oponente guarde rancor!",
  identified: "{who} foi identificado!",
  "charging-power": "{who} começou a carregar energia!",
  "disable-ended": "{who} não está mais desabilitado!",
  "got-encore": "{who} recebeu um Encore!",
  "encore-ended": "O Encore de {who} acabou!",
  "fell-for-taunt": "{who} caiu na provocação!",
  "subjected-to-torment": "{who} está sendo atormentado!",
  "sealed-moves": "{who} selou os golpes do oponente!",
  "kept-going-and-crashed": "{who} continuou e se espatifou!",
  "took-future-attack": "{who} recebeu o ataque de {move}!",
  "grudge-pp-lost": "O {move} de {who} perdeu todo o PP por causa do rancor!",
  "move-disabled": "O {move} de {who} foi desabilitado!",
  "move-is-disabled": "O {move} de {who} está desabilitado!",
  "cant-use-taunt": "{who} não pode usar {move} depois da provocação!",
  "cant-use-torment": "{who} não pode usar o mesmo golpe duas vezes seguidas!",
  "cant-use-sealed": "{who} não pode usar o golpe selado {move}!",
  "made-drowsy": "{who} deixou {foe} sonolento!",
  "took-aim": "{who} mirou em {foe}!",
  "destiny-bond-took-foe": "{who} levou {foe} junto!",
  stockpiled: "{who} acumulou {count}!",
  "perish-count": "A contagem de Perish Song de {who} caiu para {count}!",
  "wish-came-true": "O desejo de {wisher} se realizou!",
  "spikes-scattered": "Espinhos se espalharam aos pés de {who}!",
  "spikes-hurt": "{who} se machucou nos espinhos!",
  "spikes-blown-away": "{who} se livrou dos espinhos!",
  "protected-itself": "{who} se protegeu!",
  "braced-itself": "{who} se preparou!",
  "dragged-out": "{who} foi arrastado para a batalha!",
  "ready-to-help": "{who} está pronto para ajudar {target}!",
  "soothing-aroma": "Um aroma calmante se espalhou pela área!",
  "intimidate-cut": "{ability} de {who} reduz o Ataque de {target}!",
  "buffeted-by-sandstorm": "{who} é atingido pela tempestade de areia!",
  "pelted-by-hail": "{who} é atingido pelo granizo!",
  "energy-drained": "{who} teve a energia drenada!",
  "dream-eaten": "O sonho de {who} foi devorado!",
};

/** B_BUFF1 dos "cured its X problem" (gStatusConditionString_*). */
const PROBLEMS: Record<string, string> = {
  poison: "o envenenamento",
  toxic: "o envenenamento",
  sleep: "o sono",
  paralysis: "a paralisia",
  burn: "a queimadura",
  freeze: "o congelamento",
  confusion: "a confusão",
  love: "a paixão",
};

/** gGotPoisonedStringIds e os outros com B_MSG_STATUSED_BY_ABILITY. */
const STATUS_BY_ABILITY: Record<MajorStatus, string> = {
  poison: "{ability} de {who} envenenou {target}!",
  toxic: "{ability} de {who} envenenou {target}!",
  paralysis: "{ability} de {who} paralisou {target}! Talvez não consiga se mover!",
  burn: "{ability} de {who} queimou {target}!",
  sleep: "{ability} de {who} fez {target} dormir!",
  freeze: "{ability} de {who} congelou {target}!",
};

/** Frase do jogo depois da etiqueta da habilidade, pela `message` do evento (o printstring do BattleScript da habilidade). */
const ABILITY_TEXT: Record<string, string> = {
  "prevented-intimidate": "{ability} de {who} impediu que o Intimidate de {target} funcionasse!",
  "blocks-move": "{ability} de {who} bloqueia {move}!",
  "fire-power-raised": "{ability} de {who} aumentou o poder do fogo!",
  "made-useless": "{ability} de {who} tornou {move} inútil!",
  "restored-hp": "{who} recuperou HP com {ability}!",
  "hurt-attacker": "{ability} de {who} machucou {target}!",
  infatuated: "{ability} de {who} deixou {target} apaixonado!",
  "cured-problem": "{ability} de {who} curou {problem}!",
  "restored-hp-a-little": "{ability} de {who} restaurou um pouco de HP!",
  "raised-speed": "{ability} de {who} aumentou a Velocidade!",
  "took-attack": "{ability} de {who} atraiu o ataque!",
  "flinch-prevented": "{ability} de {who} impede o recuo!",
  "confusion-prevented": "{ability} de {who} impede a confusão!",
  "sucked-up-ooze": "Absorveu o {ability}!",
  "ohko-prevented": "{who} foi protegido por {ability}!",
  "prevents-escape": "{who} impede a fuga com {ability}!",
  "prevents-switching": "{ability} de {who} impede a troca!",
  "anchors-itself": "{who} se fixou com {ability}!",
  "prevents-romance": "{ability} de {who} impede a paixão!",
  "fled-using": "{who} fugiu usando {ability}!",
  "ground-miss": "{who} faz os golpes de Terra errarem com {ability}!",
  "avoided-damage": "{who} evitou o dano com {ability}!",
};

/** STRINGID_PKMNMADEITRAIN / PKMNSXINTENSIFIEDSUN / PKMNSXWHIPPEDUPSANDSTORM no lugar da frase do clima. */
const WEATHER_ABILITY_TEXT: Record<string, string> = {
  drizzle: "{ability} de {who} fez chover!",
  drought: "{ability} de {who} intensificou a luz do sol!",
  "sand-stream": "{ability} de {who} levantou uma tempestade de areia!",
};

/** Frase do jogo depois da etiqueta do item segurado (BattleScript_ItemHealHP_*, BattleScript_BerryCure*, ervas...). */
const HELD_ITEM_TEXT: Record<string, string> = {
  "hung-on": "{who} aguentou firme usando {item}!",
  "restored-hp-a-little": "{item} de {who} restaurou um pouco de HP!",
  "restored-health": "{item} de {who} restaurou a saúde!",
  "restored-status": "{item} de {who} restaurou os atributos!",
  "cured-infatuation": "{item} de {who} curou a paixão!",
  "cured-problem": "{item} de {who} curou {problem}!",
  "normalized-status": "{item} de {who} normalizou o status!",
  "stat-rose": "Usando {item}, {stat} de {who} aumentou!",
  "stat-rose-sharply": "Usando {item}, {stat} de {who} aumentou muito!",
  "getting-pumped": "{who} usou {item} para se concentrar!",
  "fled-using-item": "{who} fugiu usando {item}!",
};

/** O nome do atributo no meio da frase ("o Ataque"). */
const statName = (stat: BattleStat) => STAT_NAMES[stat].charAt(0).toLowerCase() + STAT_NAMES[stat].slice(1);

function abilityText(event: Extract<FieldEvent, { type: "ability" }>): string | undefined {
  if (event.message === "weather-started") return WEATHER_ABILITY_TEXT[event.ability];
  if (event.message === "status-inflicted") return event.status && event.status !== "confusion" && event.status !== "love" ? STATUS_BY_ABILITY[event.status] : undefined;
  if (event.message === "made-ineffective") return event.move ? "{ability} de {who} tornou {move} ineficaz!" : "{ability} de {who} tornou o golpe ineficaz!";
  if (event.message === "stat-loss-prevented") return event.stat ? "{ability} de {who} impede a perda de {stat}!" : "{ability} de {who} impede a perda de atributos!";
  return event.message ? ABILITY_TEXT[event.message] : undefined;
}

/** status-blocked: STRINGID_PKMNSTAYEDAWAKEUSING, os gPSN/PRLZ/BRNPreventionStringIds e, vindo de habilidade, PKMNSXPREVENTSYSZ / PKMNSXHADNOEFFECTONY. */
function statusBlockedText(event: Extract<FieldEvent, { type: "status-blocked" }>): string {
  if (event.source) return event.reason === "type" ? "{sourceAbility} de {source} não teve efeito em {who}!" : "{ability} de {who} impede que {sourceAbility} de {source} funcione!";
  if (event.reason === "insomnia" || event.reason === "vital-spirit") return "{who} ficou acordado usando {ability}!";
  if (event.reason === "immunity") return "{ability} de {who} impede o envenenamento!";
  if (event.reason === "limber") return "{ability} de {who} impede a paralisia!";
  if (event.reason === "water-veil") return "{ability} de {who} impede queimaduras!";
  return "Não afeta {who}…";
}

/**
 * Frase de cada falha de golpe (o printstring / resultmessage do destino em battle_scripts_1.s). {who} é o `target` do evento
 * (ou quem usou o golpe) e {user}, quem usou o golpe. Sem entrada aqui, STRINGID_BUTITFAILED.
 */
const MOVE_FAILED: Record<string, string> = {
  protected: MESSAGES.protected!,
  missed: "O ataque de {who} errou!",
  "already-asleep": "{who} já está dormindo!",
  "already-poisoned": "{who} já está envenenado.",
  "already-paralyzed": "{who} já está paralisado!",
  "already-confused": "{who} já está confuso!",
  "already-burned": "{who} já está queimado.",
  "not-affected": "{who} não foi afetado!",
  "ohko-unaffected": "{who} não é afetado!",
  "hp-full": MESSAGES["hp-full"]!,
  "stats-wont-increase": "Os atributos de {who} não podem aumentar mais!",
  "stats-wont-decrease": "Os atributos de {who} não podem diminuir mais!",
  safeguard: "A equipe de {who} está protegida pelo Safeguard!",
  damp: "{ability} de {who} impede {user} de usar {move}!",
  "made-ineffective": "{ability} de {who} tornou o golpe ineficaz!",
};

/** O resultado de uma categoria no julgamento da Battle Arena: 2 o jogador ganhou, 1 empatou, 0 perdeu. */
function judgmentLine(player: string, foe: string, mark: number): string {
  const symbols = ["❌", "🔺", "⭕"];
  return symbols[mark] + " " + player + " · " + symbols[2 - mark] + " " + foe;
}

export interface TextContext {
  playerName: string;
  foeName: string;
  partyNames: string[];
  /** Quem usa itens do lado do jogador ("O Poké Dude" na Teachy TV); sem isso, "Você". */
  itemUser?: string;
  /** Batalha entre treinadores (dupla/multi): nome em campo e dono de cada posição. */
  field?: FieldTextContext;
  /** Espécie de cada nome (apelidos inclusos), para o emoji ao lado do nome em negrito. */
  species?: Record<string, number>;
  /** Nome de cada treinador -> app emoji do sprite dele no mapa (npc_*), ao lado do nome no registro. */
  trainerEmojis?: Record<string, string>;
}

export interface FieldTextContext {
  names: Partial<Record<BattlerId, string>>;
  trainers: Partial<Record<BattlerId, string>>;
  /** Nome de cada treinador pelo id. */
  trainerNames?: Record<string, string>;
  /**
   * Quem recolhe o Pokémon e usa os itens do lado do oponente, contra dois treinadores: sText_Trainer1WithdrewPkmn e
   * sText_Trainer1UsedItem dizem sempre o nome do primeiro.
   */
  foeSpeaker?: string;
  /** Sufixo do nome em campo por posição (ex.: " inimigo" contra treinador NPC). */
  suffix?: Partial<Record<BattlerId, string>>;
}

/** O nome de cada Pokémon em campo e nas equipes, com a espécie (para o emoji no registro). */
export function viewSpecies(view: Pick<TrainerBattleView, "trainers" | "positions">): Record<string, number> {
  const species: Record<string, number> = {};
  for (const trainer of view.trainers) for (const member of trainer.party) if (member.name && member.species) species[member.name] = member.species;
  for (const mon of Object.values(view.positions)) if (mon && !mon.ghost) species[mon.name] = mon.species;
  return species;
}

function isBattlerId(value: unknown): value is BattlerId {
  return value === "player" || value === "foe" || value === "player2" || value === "foe2";
}

function nameAt(context: TextContext, battler: BattlerId | undefined): string {
  if (battler && context.field?.names[battler]) return context.field.names[battler]!;
  return battler === "foe" || battler === "foe2" ? context.foeName : context.playerName;
}

function fill(container: Container, template: string, context: TextContext, side: BattlerId | undefined, params: Record<string, string | number> = {}): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => {
    if (key === "who") return nameAt(context, side);
    // B_BUFF1 (PREPARE_MON_NICK_WITH_PREFIX_BUFFER): quem fez o pedido, que pode já ter saído de campo
    if (key === "wisher") return `${params.name ?? nameAt(context, side)}${context.field ? (context.field.suffix?.[side!] ?? "") : side === "foe" ? " selvagem" : ""}`;
    if (key === "target" && isBattlerId(params.target)) return nameAt(context, params.target);
    if (key === "ability") return container.gameData.ability(String(params.ability ?? ""))?.displayName ?? String(params.ability ?? "");
    if (key === "foe") return isBattlerId(params.foe) ? nameAt(context, params.foe) : side === "foe" || side === "foe2" ? context.playerName : context.foeName;
    if (key === "species") return container.gameData.species(Number(params.species))?.displayName ?? String(params.species ?? "");
    if (key === "critical") return Number(params.critical) ? "Um golpe crítico! " : "";
    if (key === "sport") return params.type === "fire" ? "O poder do fogo enfraqueceu!" : "O poder da eletricidade enfraqueceu!";
    if (key === "type") return TYPE_LABELS[params.type as PokemonType] ?? String(params.type ?? "");
    if (key === "target") return params.partyIndex !== undefined ? (context.partyNames[Number(params.partyIndex)] ?? context.playerName) : context.playerName;
    if (key === "move") return container.gameData.move(String(params.move ?? ""))?.displayName ?? String(params.move ?? "");
    if (key === "item") return itemLabel(container, String(params.item ?? ""));
    if (key === "pokeblock") return pokeblockName(params.pokeblock as PokeblockColor);
    return String(params[key] ?? "");
  });
}

/** gPokeblockNames (pokeemerald strings.c:312) */
const POKEBLOCK_COLOR_NAMES: Record<PokeblockColor, string> = {
  red: "vermelho",
  blue: "azul",
  pink: "rosa",
  green: "verde",
  yellow: "amarelo",
  purple: "roxo",
  indigo: "índigo",
  brown: "marrom",
  "lite-blue": "azul-claro",
  olive: "oliva",
  gray: "cinza",
  black: "preto",
  white: "branco",
  gold: "dourado",
};

export function pokeblockName(color: PokeblockColor): string {
  return "Pokéblock " + POKEBLOCK_COLOR_NAMES[color];
}

/** Item no registro: o ícone e o nome em negrito. */
function itemLabel(container: Container, name: string): string {
  const emoji = container.emojis?.item?.(name, "") ?? "";
  return (emoji + " **" + (container.gameData.item(name)?.displayName ?? name) + "**").trim();
}

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** O emoji do treinador antes do nome dele no começo da linha e em negrito (quando ainda não tem um emoji ali). */
export function withTrainerEmojis(container: Container, line: string, trainers: Record<string, string> | undefined): string {
  for (const [name, emojiName] of Object.entries(trainers ?? {})) {
    const emoji = name ? (container.emojis?.ui?.(emojiName, "") ?? "") : "";
    if (!emoji) continue;
    const escaped = escapeRegExp(name);
    line = line.replace(new RegExp("(?<!> )\\*\\*" + escaped + "\\*\\*", "g"), emoji + " **" + name + "**");
    line = line.replace(new RegExp("^(-# )?" + escaped + "(?= )"), (_, small: string | undefined) => (small ?? "") + emoji + " " + name);
  }
  return line;
}

/** Linhas que a abertura do treinador já mostrou (a fala e o desafio): depois do Continuar, o registro segue sem elas. */
export function afterIntro(lines: string[]): string[] {
  return lines.filter((line) => !line.startsWith("*“") && !matches(INTRO_LINE, line));
}

const ACTION_LINE = [/ usou (<a?:\w+:\d+> )?\*\*/, /^Você jogou uma /, /^Você fugiu sem problemas!$/, /^Não conseguiu fugir!$/, / recolheu .+!$/, /, volte!$/, / desistiu da batalha!$/];
const SEND_OUT_LINE = [/^Vai! (<a?:\w+:\d+> )?\*\*/, / enviou (<a?:\w+:\d+> )?\*\*/];
const INTRO_LINE = [/ (quer|querem) batalhar!$/, / selvagem apareceu!$/];
const REWARD_LINE = [/ pontos de EXP!$/, / subiu para o nível /, / aprendeu \*\*/, / quer aprender \*\*/];
const matches = (patterns: RegExp[], line: string | undefined) => line !== undefined && patterns.some((pattern) => pattern.test(line));

/**
 * Separa o registro de um turno em blocos: cada ação (golpe, item, captura, fuga, troca) com as consequências
 * dela, a abertura da batalha, a fala do treinador e as recompensas (EXP, nível, golpe novo).
 */
export function battleLogBlocks(lines: string[]): string[][] {
  const blocks: string[][] = [];
  let previous: string | undefined;
  for (const line of lines) {
    const opens =
      !blocks.length ||
      previous?.startsWith("*“") ||
      line.startsWith("*“") ||
      matches(ACTION_LINE, line) ||
      (matches(SEND_OUT_LINE, line) && !matches(SEND_OUT_LINE, previous) && !matches(INTRO_LINE, previous)) ||
      (matches(REWARD_LINE, line) && !matches(REWARD_LINE, previous));
    if (opens) blocks.push([line]);
    else blocks[blocks.length - 1]!.push(line);
    previous = line;
  }
  return blocks;
}

/** Registro do turno pronto para o card: as últimas linhas, com uma linha em branco entre os blocos. */
export function formatBattleLog(lines: string[], limit: number): string {
  return battleLogBlocks(lines.slice(-limit))
    .map((block) => block.join("\n"))
    .join("\n\n");
}

export function battleLines(container: Container, events: BattleEvent[] | FieldEvent[], context: TextContext): string[] {
  const lines: string[] = [];
  const who = (side: BattlerId) => nameAt(context, side);
  const field = context.field;
  const move = (name: string) => container.gameData.move(name)?.displayName ?? name;
  const item = (name: string) => itemLabel(container, name);
  // STRINGID_RETURNMON: "X, volte!" do jogador; nas batalhas com treinador, "<treinador> recolheu X!"
  const withdrawLine = (side: BattlerId, name: string) => {
    if (field) lines.push(`${(side.startsWith("foe") && field.foeSpeaker) || (field.trainers[side] ?? "Você")} recolheu ${who(side)}!`);
    else if (side === "player") lines.push(`${name}, volte!`);
  };
  // sText_Trainer1SentOutTwoPkmn / sText_GoTwoPkmn: os dois Pokémon do mesmo treinador saem na mesma frase
  let sent: { index: number; trainer: string | undefined; names: string[] } | undefined;
  const sendOut = (trainer: string | undefined, name: string) => {
    if (sent && sent.index === lines.length - 1 && sent.trainer === trainer) sent.names.push(name);
    else {
      sent = { index: lines.length, trainer, names: [name] };
      lines.push("");
    }
    const names = sent.names.map((entry) => "**" + entry + "**").join(" e ");
    lines[sent.index] = trainer ? `${trainer} enviou ${names}!` : `Vai! ${names}!`;
  };
  const ability = (name: string) => container.gameData.ability(name)?.displayName ?? name;
  for (const [index, event] of events.entries()) {
    switch (event.type) {
      case "battle-start":
        // sText_GhostAppearedCantId / sText_TheGhostAppeared
        if (event.foe.ghost === "hidden") lines.push("O Fantasma apareceu!", "Droga! Não dá para identificar o Fantasma!");
        else if (event.foe.ghost) lines.push("O Fantasma apareceu!");
        else lines.push(`Um **${event.foe.name}** selvagem apareceu!`);
        break;
      case "send-out":
        if (field) {
          const trainer = field.trainers[event.side];
          const taken = Object.entries(field.names).some(([at, name]) => at !== event.side && name === event.name);
          field.names[event.side] = (taken && trainer ? `${event.name} de ${trainer}` : event.name) + (field.suffix?.[event.side] ?? "");
          if (!event.quiet) sendOut(trainer, event.name);
        } else if (event.side === "player") {
          context.playerName = event.name;
          if (!event.quiet) sendOut(undefined, event.name);
        }
        break;
      case "withdraw":
        if (!event.announced) withdrawLine(event.side, event.name);
        break;
      case "move-used":
        lines.push(`**${who(event.side)}** usou **${move(event.move)}**!`);
        break;
      case "move-failed": {
        const template = MOVE_FAILED[event.reason];
        lines.push(template ? fill(container, template, context, event.target ?? event.side, { user: who(event.side), move: event.move, ability: event.ability ?? "" }) : "Mas falhou!");
        break;
      }
      case "move-missed":
        lines.push(`O ataque de ${who(event.side)} errou!`);
        break;
      case "no-pp":
        lines.push("Não há PP restante para esse golpe!");
        break;
      case "damage":
        if (event.critical) lines.push("Um golpe crítico!");
        if (event.quiet) break;
        if (event.cause === "recoil") lines.push(`${who(event.side)} sofreu dano de recuo!`);
        // BattleScript_IgnoresAndHitsItself também termina no BattleScript_DoSelfConfusionDmg (STRINGID_ITHURTCONFUSION)
        else if (event.cause === "confusion" || event.cause === "disobedient") lines.push("Ele se feriu na confusão!");
        else if (event.cause === "leech-seed") lines.push(`A Leech Seed drenou a energia de ${who(event.side)}!`);
        break;
      case "heal":
        if (event.quiet) break;
        // STRINGID_PKMNREGAINEDHEALTH: Recover e afins, Present (BattleScript_PresentHealTarget) e Wish (depois do "came true")
        if (event.cause === "move" || event.cause === "rest" || event.cause === "drain" || event.cause === "present" || event.cause === "wish") lines.push(`${who(event.side)} recuperou HP!`);
        else if (event.cause === "item") lines.push(`${who(event.side)} recuperou ${event.amount} de HP!`);
        break;
      case "multi-hit":
        lines.push(`Acertou ${event.hits} ${event.hits === 1 ? "vez" : "vezes"}!`);
        break;
      case "effectiveness":
        if (event.quiet) break;
        if (event.effectiveness === 0) lines.push(`Não afeta ${who(event.side)}…`);
        else if (event.effectiveness > 1) lines.push("É super efetivo!");
        else if (event.effectiveness < 1) lines.push("Não é muito efetivo…");
        break;
      case "status":
        if (!event.quiet) lines.push(fill(container, STATUS_GAINED[event.status], context, event.side));
        break;
      case "status-cured": {
        if (event.quiet) break;
        // acordando sozinho ou com o tumulto, a mensagem própria vem logo depois ("woke-up"): sem repetir "acordou!"
        const next = events[index + 1];
        if (event.status === "sleep" && next?.type === "message" && next.key.startsWith("woke-up")) break;
        lines.push(fill(container, STATUS_CURED[event.status], context, event.side));
        break;
      }
      case "status-blocked":
        lines.push(
          fill(container, statusBlockedText(event), context, event.side, {
            ability: event.reason,
            ...(event.source ? { source: who(event.source.side), sourceAbility: ability(event.source.ability) } : {}),
          }),
        );
        break;
      case "status-tick":
        lines.push(fill(container, STATUS_TICK[event.status], context, event.side));
        break;
      case "confused":
        lines.push(`${who(event.side)} ficou confuso!`);
        break;
      case "confusion-ended":
        if (!event.quiet) lines.push(`${who(event.side)} não está mais confuso!`);
        break;
      case "flinch":
        lines.push(`${who(event.side)} recuou e não conseguiu se mover!`);
        break;
      case "stat-change": {
        if (event.quiet) break;
        const stat = `${STAT_NAMES[event.stat]} de ${who(event.side)}`;
        if (event.capped) lines.push(`${stat} não pode ${event.stages > 0 ? "aumentar" : "diminuir"} mais!`);
        else lines.push(`${stat} ${event.stages > 0 ? "aumentou" : "diminuiu"}${Math.abs(event.stages) >= 2 ? " muito" : ""}!`);
        break;
      }
      case "weather":
        if (event.weather && !event.quiet) lines.push(WEATHER_TEXT[event.weather][event.state]);
        break;
      case "ability": {
        lines.push(`-# [${ability(event.ability)} de ${who(event.side)}]`);
        const template = abilityText(event);
        const extra = { ability: event.ability, target: event.target ?? "", move: event.move ?? "", problem: PROBLEMS[event.status ?? ""] ?? "", stat: event.stat ? STAT_NAMES[event.stat].replace(/^(O|A) /, "") : "" };
        if (template) lines.push(fill(container, template, context, event.side, extra));
        break;
      }
      case "held-item": {
        lines.push(`-# [${item(event.item)} de ${who(event.side)}]`);
        const template = event.message ? HELD_ITEM_TEXT[event.message] : undefined;
        const extra = { item: event.item, problem: PROBLEMS[event.status ?? ""] ?? "", stat: event.stat ? statName(event.stat) : "" };
        if (template) lines.push(fill(container, template, context, event.side, extra));
        break;
      }
      case "faint":
        if (event.quiet) break;
        lines.push(`**${field ? who(event.side) : event.side === "foe" ? context.foeName : (context.partyNames[event.partyIndex] ?? context.playerName)}** desmaiou!`);
        break;
      case "item-used":
        if (event.side === "foe" || event.side === "foe2") lines.push(`${field?.foeSpeaker ?? field?.trainers[event.side] ?? "O treinador"} usou ${item(event.item)}!`);
        else lines.push(`${context.itemUser ?? "Você"} usou ${item(event.item)}!`);
        break;
      case "ball-thrown":
        lines.push(`Você jogou uma ${item(event.ball)}!`);
        if (event.shakes > 0) lines.push("...".repeat(event.shakes));
        lines.push(event.caught ? `Peguei! **${context.foeName.replace(/ selvagem$/, "")}** foi capturado!` : BALL_SHAKES[event.shakes]!);
        break;
      case "run":
        if (event.quiet) break;
        lines.push(event.success ? "Você fugiu sem problemas!" : "Não conseguiu fugir!");
        break;
      case "exp-gained":
        lines.push(`**${context.partyNames[event.partyIndex] ?? context.playerName}** ganhou **${event.amount}** pontos de EXP!`);
        break;
      case "level-up":
        lines.push(`**${context.partyNames[event.partyIndex] ?? context.playerName}** subiu para o nível **${event.level}**!`);
        break;
      case "move-learned":
        lines.push(
          event.replaced
            ? `1, 2 e… Pronto! **${context.partyNames[event.partyIndex]}** esqueceu ${move(event.replaced)} e aprendeu **${move(event.move)}**!`
            : `**${context.partyNames[event.partyIndex]}** aprendeu **${move(event.move)}**!`,
        );
        break;
      case "move-learn-pending":
        lines.push(`**${context.partyNames[event.partyIndex]}** quer aprender **${move(event.move)}**, mas já conhece quatro golpes.`);
        break;
      case "message": {
        // STRINGID_RETURNMON antes do Pursuit de quem ataca na troca (BattleScript_ActionSwitch)
        if (event.key === "return-mon") {
          if (isBattlerId(event.params?.side)) withdrawLine(event.params.side, String(event.params.name ?? ""));
          break;
        }
        // gText_PkmnsXPreventsSwitching / STRINGID_PREVENTSESCAPE já saíram na frase da habilidade
        const previous = events[index - 1];
        if ((event.key === "cant-switch" || event.key === "cant-escape") && previous?.type === "ability" && (previous.message === "prevents-switching" || previous.message === "prevents-escape")) break;
        if (event.key === "trainer-battle-start") {
          const foes = String(event.params?.foe ?? "");
          lines.push(`**${foes}** ${event.params?.format === "multi" || foes.includes(" & ") ? "querem" : "quer"} batalhar!`);
          break;
        }
        // "Gêmeas Eli & Anne querem batalhar!" (dois treinadores no nome)
        const template = event.key === "npc-battle-start" && String(event.params?.trainer ?? "").includes(" & ") ? "**{trainer}** querem batalhar!" : MESSAGES[event.key];
        if (template) lines.push(fill(container, template, context, isBattlerId(event.params?.side) ? event.params.side : undefined, event.params));
        if (event.key === "arena-mind" || event.key === "arena-skill" || event.key === "arena-body") lines.push("-# " + judgmentLine(who("player"), who("foe"), Number(event.params?.mark)));
        break;
      }
      case "forfeit":
        lines.push(`${field?.trainerNames?.[event.trainer] ?? event.trainer} desistiu da batalha!`);
        break;
      default:
        break;
    }
  }
  return lines.map((line) => withMonEmojis(container, withTrainerEmojis(container, line, context.trainerEmojis), context.species));
}
