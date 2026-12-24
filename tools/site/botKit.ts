import "../../src/modules/campaign/emerald/parts.js";
import { Collection } from "discord.js";
import { buildButtons, buildCommands } from "../../src/commands/index.js";
import type { Container } from "../../src/core/container.js";
import { openDatabase } from "../../src/db/client.js";
import { BagRepository } from "../../src/db/repositories/BagRepository.js";
import { BattleRepository } from "../../src/db/repositories/BattleRepository.js";
import { CampaignRepository } from "../../src/db/repositories/CampaignRepository.js";
import { PokedexRepository } from "../../src/db/repositories/PokedexRepository.js";
import { PokemonRepository } from "../../src/db/repositories/PokemonRepository.js";
import { RoomRepository } from "../../src/db/repositories/RoomRepository.js";
import { TeamBattleRepository } from "../../src/db/repositories/TeamBattleRepository.js";
import { TrainerRepository } from "../../src/db/repositories/TrainerRepository.js";
import { SaveRepository } from "../../src/db/saves.js";
import { EmojiRegistry } from "../../src/modules/emojis/EmojiRegistry.js";
import { GameData } from "../../src/modules/gamedata/GameData.js";
import { Translations } from "../../src/modules/i18n/Translations.js";
import { SpriteRenderer } from "../../src/modules/sprites/SpriteRenderer.js";
import { SpriteRepository } from "../../src/modules/sprites/SpriteRepository.js";
import { TrainerService } from "../../src/modules/trainers/TrainerService.js";

export const ME = "123456789012345678";
/** A amiga que aparece nas aulas de jogar junto. */
export const FRIEND = "223456789012345678";
export const GUILD = "323456789012345678";
export type Block =
  | { t: "text"; text: string }
  | { t: "image"; file: string; alt: string }
  | { t: "line" }
  | { t: "row"; items: Control[] };
export type Control =
  | { t: "button"; id: string; label?: string; emoji?: string; style: number; off?: boolean; url?: string }
  | { t: "select"; id: string; hint: string; off?: boolean; options: { value: string; label: string; description?: string; emoji?: string; on?: boolean }[] };
export interface Shot { blocks: Block[]; color?: number; files: Map<string, Buffer> }

const emojiOf = (e: any): string | undefined => (!e ? undefined : e.id ? "<" + (e.animated ? "a" : "") + ":" + e.name + ":" + e.id + ">" : e.name);
/** Quem aparece no menu de escolher pessoas (no Discord ele é do próprio aplicativo). */
const people: { value: string; label: string }[] = [];
export function shotOf(payload: any): Shot {
  const files = new Map<string, Buffer>((payload.files ?? []).map((f: any) => [f.name, f.attachment as Buffer]));
  const blocks: Block[] = []; let color: number | undefined;
  const control = (c: any): Control => c.type === 2 ? { t: "button", id: c.custom_id ?? "", style: c.style, ...(c.label ? { label: c.label } : {}), ...(c.emoji ? { emoji: emojiOf(c.emoji) } : {}), ...(c.disabled ? { off: true } : {}), ...(c.url ? { url: c.url } : {}) } as Control
    : { t: "select", id: c.custom_id, hint: c.placeholder ?? "", ...(c.disabled ? { off: true } : {}), options: c.type === 5 ? people.map((one) => ({ ...one })) : c.options.map((o: any) => ({ value: o.value, label: o.label, ...(o.description ? { description: o.description } : {}), ...(o.emoji ? { emoji: emojiOf(o.emoji) } : {}), ...(o.default ? { on: true } : {}) })) };
  const walk = (raw: any): void => {
    const c = raw.toJSON ? raw.toJSON() : raw;
    if (c.type === 17) { color = c.accent_color; c.components.forEach(walk); }
    else if (c.type === 10) blocks.push({ t: "text", text: c.content });
    else if (c.type === 12) for (const i of c.items) blocks.push({ t: "image", file: String(i.media.url).replace("attachment://", ""), alt: i.description ?? "" });
    else if (c.type === 14) { if (c.divider !== false) blocks.push({ t: "line" }); }
    else if (c.type === 1) blocks.push({ t: "row", items: c.components.map(control) });
    else if (c.type === 9) { c.components.forEach(walk); }
    else console.warn("componente", c.type);
  };
  if (payload.content) blocks.push({ t: "text", text: payload.content });
  (payload.components ?? []).forEach(walk);
  return { blocks, files, ...(color !== undefined ? { color } : {}) };
}

export async function openBot(name = "Você", friend?: string) {
  const db = await openDatabase("file::memory:"), saves = new SaveRepository(db); await saves.load();
  const data = await GameData.load(), trainers = new TrainerRepository(db), pokemon = new PokemonRepository(db), bag = new BagRepository(db);
  const game = new TrainerService(data, trainers, pokemon, bag);
  const container = { gameData: data, text: await Translations.load(), sprites: await SpriteRepository.load(), spriteRenderer: new SpriteRenderer({ scale: 3 }), saves, trainers, pokemon, bag, game, emojis: await EmojiRegistry.load(), battles: new BattleRepository(db), campaigns: new CampaignRepository(db), pokedex: new PokedexRepository(db), rooms: new RoomRepository(db), teamBattles: new TeamBattleRepository(db), permissions: { isOwner: () => false }, config: { discord: { prefix: "." } }, logger: { info() {}, warn: console.warn, error: console.error } } as unknown as Container;
  const commands = new Map(buildCommands().flatMap((c) => [c.name, ...(c.aliases ?? [])].map((n) => [n, c] as const)));
  const buttons = new Map(buildButtons().map((b) => [b.prefix, b] as const));
  let last: any; let at = 0; const log: any[] = [];
  const show = (payload: any) => { last = payload; at = Date.now(); log.push(payload); return { id: "m1", channelId: "c1", delete: async () => undefined, edit: async (p: any) => show(p) }; };
  const user = { id: ME, username: name, displayName: name, bot: false, displayAvatarURL: () => "" };
  const other = { id: FRIEND, username: friend ?? "", displayName: friend ?? "", bot: false, displayAvatarURL: () => "" };
  const members = new Map<string, any>([[ME, { id: ME, user, displayName: name }]]);
  people.length = 0;
  if (friend) {
    members.set(FRIEND, { id: FRIEND, user: other, displayName: friend });
    people.push({ value: FRIEND, label: friend });
  }
  const guild = friend ? ({ id: GUILD, name: "SlideDex", members: { cache: members, fetch: async (id: string) => members.get(id) }, channels: { cache: new Map() } } as any) : null;
  const channel = { id: "c1", guildId: guild?.id ?? null, guild, parentId: null, isSendable: () => true, isTextBased: () => true, isThread: () => Boolean(guild), send: async (p: any) => show(p), messages: { edit: async (_: string, p: any) => show(p), fetch: async () => ({ id: "m1", delete: async () => undefined, edit: async (p: any) => show(p) }) } };
  const client = { users: { fetch: async (id: string) => (id === FRIEND ? other : user) }, channels: { fetch: async () => channel, cache: new Map() }, container };
  const settle = async (quiet = 700) => { for (let i = 0; i < 200; i++) { if (Date.now() - at > quiet) break; await new Promise((ok) => setTimeout(ok, 60)); } };
  const run = async (line: string) => { log.length = 0; const [word, ...args] = line.replace(/^\./, "").split(/\s+/); const command = commands.get(word!)!; await command.execute({ message: { id: "m0", mentions: { users: new Collection() }, author: user, member: members.get(ME), guild, guildId: guild?.id ?? null, channel, channelId: "c1", client, content: line, reply: async (p: any) => show(p), delete: async () => undefined }, args, prefix: ".", container } as never); await settle(); return shotOf(last); };
  const click = async (id: string, value?: string, who = user) => {
    log.length = 0; const [prefix, ...args] = id.split(":"); const button = buttons.get(prefix!); if (!button) throw new Error("sem botão " + prefix);
    const before = last;
    const raw = (before?.components ?? []).flatMap((c: any) => (c.toJSON ? c.toJSON() : c).components ?? [c]).flatMap((c: any) => (c.toJSON ? c.toJSON() : c).components ?? []).find((c: any) => c.custom_id === id);
    const pickPeople = raw?.type === 5;
    // a escolha do Pokémon do minijogo abre numa mensagem só da pessoa: a de quem joga a aula vira a tela
    const mine = prefix === "mg" && who === user;
    const interaction = { user: who, member: members.get(who.id), guildId: guild?.id ?? null, guild, channelId: "c1", channel, client, customId: id, deferred: false, replied: false, aside: false, values: value === undefined ? undefined : [value], message: { id: "m1", components: (before?.components ?? []).map((c: any) => ({ toJSON: () => (c.toJSON ? c.toJSON() : c) })), attachments: new Map(), delete: async () => undefined },
      users: new Collection(pickPeople && value ? [[value, members.get(value)?.user]] : []), isUserSelectMenu: () => pickPeople,
      isStringSelectMenu: () => value !== undefined && !pickPeople, isButton: () => value === undefined, isModalSubmit: () => false, isFromMessage: () => true,
      async deferUpdate() { this.deferred = true; }, async editReply(p: any) { return this.aside ? { id: "m1" } : show(p); }, async update(p: any) { return prefix === "mg" && !mine ? undefined : show(p); }, async reply(p: any) { if (mine) return show(p); console.warn("RESPOSTA À PARTE", JSON.stringify(shotOf(p).blocks)); }, async followUp(p: any) {
        // com a Bia por perto, o convite que sai embaixo da tela do jogo é o que interessa: a tela de cima fica quieta
        if (friend) { this.aside = true; return show(p); }
        console.warn("À PARTE", JSON.stringify(shotOf(p).blocks));
      }, async deleteReply() {}, async fetchReply() { return { id: "m1" }; }, webhook: { editMessage: async (_: string, p: any) => show(p) }, showModal: async (m: any) => console.warn("MODAL", JSON.stringify(m.toJSON?.() ?? m)) };
    at = Date.now(); await button.execute(interaction as never, args, container); await settle(); return shotOf(last);
  };
  return { container, run, click, friendClick: (id: string, value?: string) => click(id, value, other), settle, get shot() { return shotOf(last); }, get history() { return log.map(shotOf); } };
}
export type Bot = Awaited<ReturnType<typeof openBot>>;
export const brief = (s: Shot) => s.blocks.map((b) => b.t === "text" ? "T " + b.text.replace(/\n/g, " / ") : b.t === "image" ? "I " + b.file + " " + (s.files.get(b.file)?.length ?? "-") : b.t === "line" ? "---" : b.items.map((i) => i.t === "button" ? "[" + (i.off ? "x " : "") + (i.emoji ?? "") + (i.label ?? "") + " |" + i.id.replace(ME, "ME") + "]" : "<" + (i.off ? "x " : "") + i.hint + " |" + i.id.replace(ME, "ME") + ": " + i.options.map((o) => (o.on ? "*" : "") + o.value + "=" + o.label).join("; ") + ">").join(" ")).join("\n");
