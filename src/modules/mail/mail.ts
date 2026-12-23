import type { Container } from "../../core/container.js";
import type { OwnedPokemon } from "../../db/repositories/PokemonRepository.js";
import { IN_BATTLE_MESSAGE, inBattle } from "../battle/BattleService.js";
import type { CampaignState } from "../campaign/state.js";
import type { HeldChange } from "../items/heldItems.js";
import { pokemonName } from "../pokemon/presentPokemon.js";
import { addBagItem, bagFullCantTakeMessage } from "../items/bagSpace.js";

/**
 * Cartas (mail.c, mail_data.c): um Pokémon segura a carta com a mensagem de 9 palavras do Easy Chat, o nome de quem
 * escreveu e a espécie dele (o ícone da Bead Mail e da Dream Mail). As da equipe ficam presas ao Pokémon (pelo id,
 * como o MON_DATA_MAIL aponta para gSaveBlock1Ptr->mail) e as tiradas vão para a caixa de correio do PC.
 */
export interface MailMessage {
  /** O item da carta (orange-mail...). */
  item: string;
  /** MAIL_WORDS_COUNT: as 9 palavras; "" é a palavra vazia (EC_WORD_UNDEFINED). */
  words: string[];
  /** playerName de quem escreveu. */
  author: string;
  /** SpeciesToMailSpecies: a espécie (e a forma do Unown) de quem segurava quando foi escrita. */
  species: number;
  form?: string;
}

/** O que o save guarda: as cartas presas nos Pokémon (pelo id) e a caixa de correio do PC. */
export interface MailState {
  held?: Record<string, MailMessage>;
  box?: MailMessage[];
}

/** ItemIsMail: os 12 papéis de carta, na ordem de sGfxHeaders (ITEM_ORANGE_MAIL a ITEM_RETRO_MAIL). */
export const MAIL_ITEMS = ["orange-mail", "harbor-mail", "glitter-mail", "mech-mail", "wood-mail", "wave-mail", "bead-mail", "shadow-mail", "tropic-mail", "dream-mail", "fab-mail", "retro-mail"] as const;
export const MAIL_WORDS_COUNT = 9;
/** MAIL_COUNT (PARTY_SIZE + 10) menos as 6 da equipe: a caixa de correio do PC guarda 10 cartas (PC_MAIL_NUM). */
export const PC_MAIL_SLOTS = 10;
/** sLayout_5x2 (mailArrangementType 1, o que o ReadMail usa): 2 palavras por linha nas 4 primeiras e 1 na última. */
export const MAIL_LINE_WORDS = [2, 2, 2, 2, 1] as const;
/** O tamanho de uma palavra do Easy Chat (o mesmo limite do perfil). */
export const MAIL_WORD_LENGTH = 12;

/** O que o teclado do jogo tem (como os apelidos), sem o que o Discord lê como formatação. */
const ALLOWED = /[^\p{L}\p{N} .,!?\-/'"‘’“”…♂♀]/gu;

export function isMail(item: string | null | undefined): boolean {
  return (MAIL_ITEMS as readonly string[]).includes(item ?? "");
}

/** O papel da carta (graphics/mail/<tipo>): "orange-mail" -> "orange"; outro item vira Orange Mail (ReadMail). */
export function mailDesign(item: string): string {
  return (isMail(item) ? item : MAIL_ITEMS[0]).replace(/-mail$/, "");
}

function cleanWord(raw: string, limit = MAIL_WORD_LENGTH): string {
  return raw.replace(ALLOWED, "").replace(/\s+/g, " ").trim().slice(0, limit).trim();
}

/**
 * As 5 linhas da janela do Easy Chat viram as 9 palavras: nas de 2 palavras, a primeira é a primeira palavra digitada
 * (até 12 letras) e o resto é a segunda (o Easy Chat tem frases como "HOW DO"), sem passar do que cabem 2 palavras de 12
 * na linha; a última linha tem 1 palavra.
 */
export function mailWordsFromLines(lines: readonly string[]): string[] {
  const words: string[] = [];
  MAIL_LINE_WORDS.forEach((count, index) => {
    const typed = (lines[index] ?? "").replace(ALLOWED, "").replace(/\s+/g, " ").trim();
    if (count === 1) {
      words.push(cleanWord(typed));
      return;
    }
    const [typedFirst = "", ...rest] = typed.split(" ");
    const first = cleanWord(typedFirst);
    words.push(first, cleanWord(rest.join(" "), count * MAIL_WORD_LENGTH - first.length));
  });
  return words;
}

/** As 9 palavras de volta nas 5 linhas da janela (para escrever de novo). */
export function mailLines(words: readonly string[]): string[] {
  let at = 0;
  return MAIL_LINE_WORDS.map((count) => {
    const line = words.slice(at, at + count).filter(Boolean).join(" ");
    at += count;
    return line;
  });
}

/** IsEcWordBufferUninitialized: a carta sem nenhuma palavra não é entregue (o jogo pergunta se quer parar). */
export function isBlank(words: readonly string[]): boolean {
  return !words.some(Boolean);
}

export function mailOf(state: CampaignState): MailState {
  return (state.mail ??= {});
}

/** As cartas da caixa de correio do PC (PCMailCompaction: sem buracos, na ordem em que chegaram). */
export function mailbox(state: CampaignState): MailMessage[] {
  return state.mail?.box ?? [];
}

/** MonHasMail: a carta que o Pokémon segura (só se o item dele ainda for essa carta). */
export function heldMail(state: CampaignState | undefined, owned: { id: number; data: { heldItem: string | null } }): MailMessage | undefined {
  const mail = state?.mail?.held?.[String(owned.id)];
  return mail && owned.data.heldItem === mail.item ? mail : undefined;
}

export function attachMail(state: CampaignState, pokemonId: number, mail: MailMessage): void {
  (mailOf(state).held ??= {})[String(pokemonId)] = mail;
}

export function detachMail(state: CampaignState, pokemonId: number): MailMessage | undefined {
  const held = state.mail?.held;
  const mail = held?.[String(pokemonId)];
  if (held) delete held[String(pokemonId)];
  tidy(state);
  return mail;
}

function tidy(state: CampaignState): void {
  const mail = state.mail;
  if (!mail) return;
  if (mail.held && !Object.keys(mail.held).length) delete mail.held;
  if (mail.box && !mail.box.length) delete mail.box;
  if (!mail.held && !mail.box) delete state.mail;
}

export const MAIL_TEXT = {
  removeFirst: "A carta precisa ser tirada antes de segurar um item.",
  blank: "A carta ficou em branco e não foi entregue.",
  egg: "Um Ovo não pode segurar itens.",
  sendToPc: "Mandar a carta tirada para o seu PC?",
  sentToPc: "A carta foi mandada para o seu PC.",
  mailboxFull: "A caixa de correio do seu PC está cheia.",
  willBeLost: "Se a carta for tirada, a mensagem vai se perder. Tudo bem?",
  taken: "A carta foi tirada do Pokémon e voltou para a mochila.",
  noMailHere: "Não há cartas aqui.",
  messageWillBeLost: "A mensagem vai se perder. Tudo bem?",
  returnedToBag: "A carta voltou para a mochila com a mensagem apagada.",
  holdingItem: "Este Pokémon está segurando um item. Ele não pode segurar uma carta.",
  transferred: "A carta saiu da caixa de correio.",
  noCampaign: "Abra o jogo (.jogar) antes de escrever uma carta.",
  cantStore: "Tire a carta antes de guardar o Pokémon no PC.",
} as const;

/** gText_WhatWouldYouLikeToDoWithPlayersMail. */
export function whatToDoWith(author: string): string {
  return "O que fazer com a carta de " + author + "?";
}

/** Uma carta nova (GiveMailToMon): as palavras, o nome de quem escreveu e a espécie de quem segura. */
export function newMail(item: string, words: readonly string[], author: string, holder: { species: number; form?: string }): MailMessage {
  return { item, words: [...words], author, species: holder.species, ...(holder.form && holder.form !== "default" ? { form: holder.form } : {}) };
}

/**
 * Dar uma carta escrita (CB2_GiveHoldItem e GiveItemOrMailToSelectedMon com o Easy Chat confirmado): o papel sai da
 * mochila (ou do PC), o que o Pokémon segurava volta para a mochila e a carta fica presa nele. Quem já segura uma
 * carta precisa tirá-la antes (DisplayItemMustBeRemovedFirstMessage); a carta em branco não é entregue.
 */
export async function giveMail(container: Container, state: CampaignState, owned: OwnedPokemon, item: string, words: readonly string[], author: string, from: "bag" | "pc" = "bag"): Promise<HeldChange> {
  const userId = owned.ownerId;
  if (await inBattle(container, userId)) return { ok: false, reason: IN_BATTLE_MESSAGE };
  if (owned.data.isEgg) return { ok: false, reason: MAIL_TEXT.egg };
  const data = container.gameData.item(item);
  if (!data || !isMail(item)) return { ok: false, reason: "Esse item não é uma carta." };
  if (isMail(owned.data.heldItem)) return { ok: false, reason: MAIL_TEXT.removeFirst };
  if (words.length !== MAIL_WORDS_COUNT || isBlank(words)) return { ok: false, reason: MAIL_TEXT.blank };
  if (from === "pc") {
    const stored = (state.pcItems ??= {});
    if (!stored[item]) return { ok: false, reason: "Não há " + data.displayName + " guardada no PC." };
    stored[item] -= 1;
    if (!stored[item]) delete stored[item];
  } else if (!(await container.bag.take(userId, item, 1))) return { ok: false, reason: "Você não tem " + data.displayName + "." };
  const returned = owned.data.heldItem ?? undefined;
  // Task_HandleSwitchItemsYesNoInput / ReturnGiveItemToBagOrPC (party_menu.c:3496/5572): sem espaço, a carta volta e nada troca
  if (returned && !(await addBagItem(container, userId, returned, 1))) {
    if (from === "pc") {
      const stored = (state.pcItems ??= {});
      stored[item] = (stored[item] ?? 0) + 1;
    } else await container.bag.add(userId, item, 1);
    return { ok: false, reason: bagFullCantTakeMessage(container.gameData, returned) };
  }
  await container.pokemon.update(owned.id, { heldItem: item });
  attachMail(state, owned.id, newMail(item, words, author, owned.data));
  return { ok: true, given: item, ...(returned ? { returned } : {}) };
}

export type MailResult = { ok: true; message: string } | { ok: false; reason: string };

/**
 * Tirar a carta (CursorCB_TakeMail): "pc" é o TakeMailFromMon2 (a carta vai inteira para a caixa de correio, se
 * couber); "bag" é o TakeMailFromMon com AddBagItem (o papel volta para a mochila e a mensagem se perde).
 */
export async function takeMail(container: Container, state: CampaignState, owned: OwnedPokemon, to: "pc" | "bag"): Promise<MailResult> {
  if (await inBattle(container, owned.ownerId)) return { ok: false, reason: IN_BATTLE_MESSAGE };
  const item = owned.data.heldItem;
  if (!item || !isMail(item)) return { ok: false, reason: pokemonName(container, owned.data) + " não está segurando uma carta." };
  const mail = heldMail(state, owned);
  if (to === "pc") {
    if (mailbox(state).length >= PC_MAIL_SLOTS) return { ok: false, reason: MAIL_TEXT.mailboxFull };
    (mailOf(state).box ??= []).push(mail ?? newMail(item, Array(MAIL_WORDS_COUNT).fill(""), "", owned.data));
  } else if (!(await addBagItem(container, owned.ownerId, item, 1))) return { ok: false, reason: bagFullCantTakeMessage(container.gameData, item) };
  detachMail(state, owned.id);
  await container.pokemon.update(owned.id, { heldItem: null });
  return { ok: true, message: to === "pc" ? MAIL_TEXT.sentToPc : MAIL_TEXT.taken };
}

/** MOVE TO BAG da caixa de correio (Task_TryPutMailInBag_DestroyMsgIfSuccessful): o papel volta sem a mensagem. */
export async function mailboxToBag(container: Container, state: CampaignState, userId: string, index: number): Promise<MailResult> {
  const mail = mailbox(state)[index];
  if (!mail) return { ok: false, reason: MAIL_TEXT.noMailHere };
  // player_pc.c:635: AddBagItem falhou, gText_BagIsFull, e a carta fica na caixa
  if (!(await addBagItem(container, userId, mail.item, 1))) return { ok: false, reason: "A mochila está cheia." };
  state.mail!.box!.splice(index, 1);
  tidy(state);
  return { ok: true, message: MAIL_TEXT.returnedToBag };
}

/** GIVE da caixa de correio (TryGiveMailToSelectedMon): só quem não segura nada recebe a carta, com a mensagem. */
export async function mailboxToPokemon(container: Container, state: CampaignState, owned: OwnedPokemon, index: number): Promise<MailResult> {
  if (await inBattle(container, owned.ownerId)) return { ok: false, reason: IN_BATTLE_MESSAGE };
  const mail = mailbox(state)[index];
  if (!mail) return { ok: false, reason: MAIL_TEXT.noMailHere };
  if (owned.data.isEgg) return { ok: false, reason: MAIL_TEXT.egg };
  if (owned.data.heldItem) return { ok: false, reason: MAIL_TEXT.holdingItem };
  await container.pokemon.update(owned.id, { heldItem: mail.item });
  state.mail!.box!.splice(index, 1);
  attachMail(state, owned.id, mail);
  return { ok: true, message: MAIL_TEXT.transferred };
}

/**
 * A carta de quem foi trocado vai junto (trade_scene.c: ClearMailStruct da carta de quem saiu e GiveMailToMon2 com a
 * gLinkPartnerMail do outro lado). O Pokémon continua com o mesmo id, então a carta só muda de save. Quem chama já está
 * na vez dos dois (withCampaignLocks).
 */
export async function moveMailWithTrade(container: Container, fromUserId: string, toUserId: string, pokemonId: number): Promise<void> {
  const campaigns = container.campaigns;
  if (!campaigns) return;
  const from = await campaigns.get(fromUserId);
  const mail = from ? detachMail(from.state, pokemonId) : undefined;
  if (!from || !mail) return;
  await campaigns.save(fromUserId, from.state);
  const to = await campaigns.get(toUserId);
  if (!to) return;
  attachMail(to.state, pokemonId, mail);
  await campaigns.save(toUserId, to.state);
}

/**
 * sInGameTradeMailMessages (GetInGameTradeMail), pela espécie que o NPC dá: a Fab Mail do Jynx do DONTAE (INGAME_TRADE_JYNX,
 * mailNum 0), "THAT'S A HEALTHY JYNX! BE KIND TO IT".
 */
export const IN_GAME_TRADE_MAIL: Record<string, string[]> = {
  SPECIES_JYNX: ["QUE", "JYNX", "SAUDÁVEL!", "SEJA", "GENTIL", "COM", "ELE", "", ""],
  // sIngameTradeMail do Emerald: a Wood Mail do ROMAN, a Wave Mail do SKYLAR e a Retro Mail da ISIS
  SPECIES_PLUSLE: ["SEJA", "GENTIL", "COM", "PLUSLE", "!", "VOLBEAT", "VAI SER", "FANTÁSTICO", ""],
  SPECIES_HORSEA: ["EU", "VOU", "DEIXAR", "BAGON", "FORTE", "POR FAVOR", "TREINE", "HORSEA", "BEM"],
  SPECIES_MEOWTH: ["OBRIGADA", "POR", "SKITTY", "MEOWTH", "CHORA", "DE", "UM", "JEITO", "FOFO"],
};
