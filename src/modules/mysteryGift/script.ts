import type { CampaignState } from "../campaign/state.js";
import { currentMap, facingBetween, formatText, getVar, hasFlag, objectPosition, setFlag, snapshot, type ScriptHost } from "../campaign/script.js";
import type { MysteryGift, PokemonReward } from "./types.js";

/**
 * O lado do campo do Mystery Gift: o WONDER CARD e a WONDER NEWS guardados no save (gSaveBlock1Ptr->mysteryGift, aqui
 * o número da distribuição nas variáveis do save), o entregador de roupa verde do 2º andar do Centro Pokémon
 * (CableClub_EventScript_MysteryGiftMan: trywondercardscript roda o script RAM do cartão) e o homem das notícias de
 * Cerulean (WonderNews_GetRewardInfo).
 */
export const WONDER_CARD_VAR = "SLIDEDEX_WONDER_CARD";
export const WONDER_NEWS_VAR = "SLIDEDEX_WONDER_NEWS";
/** WonderNewsMetadata.newsType e .berry. */
export const NEWS_TYPE_VAR = "SLIDEDEX_WONDER_NEWS_TYPE";
export const NEWS_BERRY_VAR = "SLIDEDEX_WONDER_NEWS_BERRY";
const HIDE_DELIVERYMEN = "FLAG_HIDE_MG_DELIVERYMEN";

/** WONDER_NEWS_NONE, WONDER_NEWS_RECV_FRIEND, WONDER_NEWS_RECV_WIRELESS, WONDER_NEWS_SENT. */
const WONDER_NEWS_NONE = 0;
const WONDER_NEWS_RECV_FRIEND = 1;
const WONDER_NEWS_RECV_WIRELESS = 2;
/** NEWS_REWARD_* (include/constants/mystery_gift.h). */
export const NEWS_REWARD = { NONE: 0, RECV_SMALL: 1, RECV_BIG: 2, WAITING: 3 } as const;
/** WonderNews_SetReward: berry = Random() % 15 + ITEM_TO_BERRY(ITEM_RAZZ_BERRY), da Razz à Nomel. */
const NEWS_BERRIES = ["RAZZ", "BLUK", "NANAB", "WEPEAR", "PINAP", "POMEG", "KELPSY", "QUALOT", "HONDEW", "GREPA", "TAMATO", "CORNN", "MAGOST", "RABUTA", "NOMEL"];

/** O que o campo precisa do resto do bot: as distribuições, a entrega e o Pokémon de evento. */
export interface MysteryGiftHost {
  gift(id: number): Promise<MysteryGift | undefined>;
  delivered(giftId: number): Promise<boolean>;
  /** Marca o prêmio como entregue: true só na primeira vez. */
  markDelivered(giftId: number): Promise<boolean>;
  /** O Pokémon do evento, com os golpes e o treinador original da distribuição; devolve o id. */
  giveEventMon(reward: PokemonReward): Promise<number | undefined>;
}

/**
 * Sem o adaptador sem fio, o Mystery Gift do FRLG abre depois da pesquisa da Viridian Mart ("LINK TOGETHER WITH ALL"
 * liga FLAG_SYS_MYSTERY_GIFT_ENABLED). A pesquisa só aparece com a Pokédex (ViridianCity_Mart_OnLoad), então aqui ele
 * abre junto com a Pokédex, sem a frase secreta.
 */
export function mysteryGiftEnabled(state: CampaignState): boolean {
  return hasFlag(state, "FLAG_SYS_MYSTERY_GIFT_ENABLED") || hasFlag(state, "FLAG_SYS_POKEDEX_GET");
}

export function savedCardId(state: CampaignState): number | undefined {
  return Number(state.vars[WONDER_CARD_VAR]) || undefined;
}

export function savedNewsId(state: CampaignState): number | undefined {
  return Number(state.vars[WONDER_NEWS_VAR]) || undefined;
}

/** SaveWonderCard; o entregador aparece (CableClub_EventScript_HideOrShowMysteryGiftMan) já no mapa em que o jogador está. */
export function saveWonderCard(state: CampaignState, giftId: number): void {
  state.vars[WONDER_CARD_VAR] = giftId;
  setFlag(state, HIDE_DELIVERYMEN, false);
}

/** ClearSavedWonderCardAndRelated: o cartão vai embora e o entregador some. */
export function tossWonderCard(state: CampaignState): void {
  delete state.vars[WONDER_CARD_VAR];
  setFlag(state, HIDE_DELIVERYMEN, true);
}

/** SaveWonderNews + WonderNews_SetReward(WONDER_NEWS_RECV_WIRELESS): a notícia veio pelo Mystery Gift, não de um amigo. */
export function saveWonderNews(state: CampaignState, giftId: number, random16: () => number): void {
  state.vars[WONDER_NEWS_VAR] = giftId;
  state.vars[NEWS_TYPE_VAR] = WONDER_NEWS_RECV_WIRELESS;
  state.vars[NEWS_BERRY_VAR] = random16() % NEWS_BERRIES.length;
}

/** ClearSavedWonderNewsAndRelated. */
export function tossWonderNews(state: CampaignState): void {
  for (const name of [WONDER_NEWS_VAR, NEWS_TYPE_VAR, NEWS_BERRY_VAR]) delete state.vars[name];
}

/** ValidateSavedWonderCard: há um WONDER CARD guardado (de prêmio) que ainda existe. */
export async function validateSavedWonderCard(host: ScriptHost): Promise<boolean> {
  const id = savedCardId(host.state);
  const gift = id ? await host.mysteryGift?.gift(id) : undefined;
  return Boolean(gift && gift.kind === "card" && gift.reward);
}

/**
 * WonderNews_GetRewardInfo: o tipo de prêmio (NEWS_REWARD_*) e, em VAR_RESULT, a Berry. O limite de 5 prêmios seguidos
 * (MAX_REWARD, que volta depois de 500 passos) não existe aqui: cada notícia só vem do dono do bot.
 */
export function wonderNewsRewardInfo(host: ScriptHost): number {
  const { state } = host;
  if (!mysteryGiftEnabled(state) || !savedNewsId(state)) return NEWS_REWARD.NONE;
  const type = Number(state.vars[NEWS_TYPE_VAR]) || WONDER_NEWS_NONE;
  if (type !== WONDER_NEWS_RECV_FRIEND && type !== WONDER_NEWS_RECV_WIRELESS) return NEWS_REWARD.WAITING;
  // GetRewardItem: a Berry sai e a notícia volta a WONDER_NEWS_NONE
  state.vars.VAR_RESULT = "ITEM_" + NEWS_BERRIES[(Number(state.vars[NEWS_BERRY_VAR]) || 0) % NEWS_BERRIES.length] + "_BERRY";
  state.vars[NEWS_TYPE_VAR] = WONDER_NEWS_NONE;
  delete state.vars[NEWS_BERRY_VAR];
  return type === WONDER_NEWS_RECV_WIRELESS ? NEWS_REWARD.RECV_BIG : NEWS_REWARD.RECV_SMALL;
}

/** Os textos dos scripts de distribuição (como os de data/scripts/gift_*.inc do pokeemerald). */
export const DELIVERY_TEXT = {
  /** sText_AuroraTicketForYou */
  item: "Obrigado por usar o\\nsistema Mystery Gift.\\pVocê deve ser {PLAYER}.\\nTem um presente aqui para você.",
  /** sText_MysteryGiftEgg */
  pokemon: "Obrigado por usar o\\nsistema Mystery Gift.\\pO Centro Pokémon tem um\\npresente para você: {STR_VAR_1}!\\pCuide dele com amor\\ne carinho.",
  /** sText_FullParty */
  fullParty: "Ah, parece que a sua equipe\\nestá cheia.\\pVolte aqui depois de guardar\\num Pokémon no PC.",
  /** Text_ThankYouForAccessingMysteryGift (o prêmio já foi entregue) */
  thanks: "Text_ThankYouForAccessingMysteryGift",
} as const;

function say(host: ScriptHost, raw: string): void {
  const formatted = formatText(host, host.world.texts[raw] ?? raw);
  const speaker = host.state.script?.speaker;
  if (formatted) host.state.frames.push({ ...snapshot(host, formatted), ...(speaker ? { speaker } : {}) });
}

/** lock + faceplayer do script RAM. */
function facePlayer(host: ScriptHost): void {
  const { state } = host;
  const object = currentMap(host).objects.find((candidate) => candidate.id === String(getVar(state, "VAR_LAST_TALKED")));
  if (!object) return;
  const position = objectPosition(state, object);
  state.session.objects[object.id] = { ...position, facing: facingBetween(position, state.player) };
}

export function itemConstant(item: string): string {
  return "ITEM_" + item.toUpperCase().replace(/-/g, "_");
}

/**
 * trywondercardscript: o script RAM do WONDER CARD guardado. O prêmio sai uma vez por cartão e por jogador; depois o
 * entregador só agradece. Pokémon com a equipe cheia espera vaga, como o SurfPichu_FullParty.
 */
export async function runWonderCardScript(host: ScriptHost, collectText: boolean): Promise<void> {
  const mg = host.mysteryGift;
  const id = savedCardId(host.state);
  const gift = id && mg ? await mg.gift(id) : undefined;
  facePlayer(host);
  const text = (raw: string) => {
    if (collectText) say(host, raw);
  };
  if (!mg || !gift?.reward || gift.kind !== "card" || (await mg.delivered(gift.id))) {
    text(DELIVERY_TEXT.thanks);
    return;
  }
  const reward = gift.reward;
  if (reward.kind === "pokemon") {
    if ((await host.party()).length >= 6) {
      text(DELIVERY_TEXT.fullParty);
      return;
    }
    if (!(await mg.markDelivered(gift.id))) {
      text(DELIVERY_TEXT.thanks);
      return;
    }
    const pokemonId = await mg.giveEventMon(reward);
    if (pokemonId !== undefined) host.state.lastGiven = pokemonId;
    host.state.strVars.STR_VAR_1 = host.speciesName(reward.species);
    text(DELIVERY_TEXT.pokemon);
    return;
  }
  if (!(await mg.markDelivered(gift.id))) {
    text(DELIVERY_TEXT.thanks);
    return;
  }
  text(DELIVERY_TEXT.item);
  const constant = itemConstant(reward.item);
  await host.addItem(constant, reward.quantity);
  host.state.strVars.STR_VAR_2 = (reward.quantity > 1 ? reward.quantity + " " : "") + host.itemName(constant);
  text("Text_ObtainedTheX");
}
