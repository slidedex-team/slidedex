/**
 * O palco das aulas do tutorial: põe o jogador num ponto do jogo (mapa, equipe, mochila, história), joga no bot de verdade
 * e guarda cada tela. As aulas de cada capítulo ficam nos arquivos do lado; tools/site/tutorial.ts grava todas.
 */
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import sharp from "sharp";
import { createPokemon } from "../../../src/domain/pokemon/create.js";
import { seededRng } from "../../../src/domain/pokemon/rng.js";
import type { PokemonInstance } from "../../../src/domain/pokemon/types.js";
import { trainerFlag } from "../../../src/modules/campaign/script.js";
import { newGame, type CampaignState, type Facing } from "../../../src/modules/campaign/state.js";
import { loadWorld } from "../../../src/modules/campaign/world.js";
import type { TrainerGender } from "../../../src/modules/registration/render.js";
import { brief, FRIEND, GUILD, ME, openBot, type Bot, type Control, type Shot } from "../botKit.js";

export { FRIEND, GUILD, ME, openBot, type Bot, type Control, type Shot, type TrainerGender };
export const OUT = new URL("../../../assets/tutorial/", import.meta.url);
mkdirSync(OUT, { recursive: true });

// o tempo do bot anda mais depressa: a caminhada de 2 segundos não precisa durar 2 segundos aqui
const SPEED = 6;
export const realNow = Date.now.bind(Date);
const started = realNow();
Date.now = () => started + (realNow() - started) * SPEED;
const realTimeout = globalThis.setTimeout;
globalThis.setTimeout = ((run: () => void, ms = 0, ...rest: unknown[]) => realTimeout(run, ms / SPEED, ...(rest as []))) as typeof setTimeout;

export interface Node { blocos: unknown[]; cor?: number; vai: Record<string, string> }
export interface Lesson { inicio: string; telas: Record<string, Node>; metas: string[][] }
export type Recorder = (gender: TrainerGender) => Promise<unknown>;

/** VER=1 conta cada tela gravada no terminal. */
export const VER = Boolean(process.env.VER);

const written = new Map<string, { file: string; w: number | undefined; h: number | undefined }>();
/** A imagem com o nome do conteúdo: a mesma tela em duas aulas é um arquivo só. */
export const keepImage = async (name: string, body: Buffer): Promise<string> => (await keep(name, body)).file;
async function keep(name: string, body: Buffer) {
  const raw = createHash("sha1").update(body).digest("hex");
  const known = written.get(raw);
  if (known) return known;
  // WebP sem perda: a mesma imagem em um terço do tamanho (a evolução cai de 6 MB para 1,5 MB)
  const out = await sharp(body, { animated: name.endsWith(".gif") }).webp({ lossless: true, effort: 5 }).toBuffer();
  const file = createHash("sha1").update(out).digest("hex").slice(0, 12) + ".webp";
  writeFileSync(new URL(file, OUT), out);
  const { width: w, height: h } = await sharp(body).metadata();
  const kept = { file, w, h };
  written.set(raw, kept);
  return kept;
}
const plain = (id: string) => id.replaceAll(ME, "eu").replaceAll(FRIEND, "bia");
export const keyOf = (control: Control, value?: string) => plain(control.id) + (value === undefined ? "" : "=" + plain(value));

/** O jogador do tutorial não tem conta no Discord: a menção vira o nome, e o horário vira "daqui a 14 horas" (o Discord é que calcula isso). */
const clean = (text: string) =>
  text.replaceAll("<@" + ME + ">", "**Você**").replaceAll("<@" + FRIEND + ">", "**Bia**").replace(/<t:(\d+)(?::\w)?>/g, (_, at: string) => {
    const hours = Math.max(1, Math.round((Number(at) * 1000 - realNow()) / 3_600_000));
    const [count, unit] = hours < 48 ? [hours, "hora"] : [Math.round(hours / 24), "dia"];
    return "daqui a " + count + " " + unit + (count === 1 ? "" : "s");
  });

export async function nodeOf(shot: Shot): Promise<Node> {
  const blocos = await Promise.all(
    shot.blocks.map(async (block) => {
      if (block.t === "image") {
        const body = shot.files.get(block.file);
        const kept = body && (await keep(block.file, body));
        return { t: "image", file: kept ? kept.file : "", alt: block.alt, w: kept?.w, h: kept?.h };
      }
      if (block.t === "text") return { ...block, text: clean(block.text) };
      if (block.t === "row") return { ...block, items: block.items.map((item) => (item.t === "select" ? { ...item, id: plain(item.id), options: item.options.map((entry) => ({ ...entry, value: plain(entry.value) })) } : { ...item, id: plain(item.id) })) };
      return block;
    }),
  );
  return { blocos, ...(shot.color === undefined ? {} : { cor: shot.color }), vai: {} };
}
/** O nome da tela é o do conteúdo dela; `hidden` separa telas iguais em que o jogo guarda coisas diferentes (qual lixeira já foi achada). */
export const idOf = (node: Node, hidden = "") => createHash("sha1").update(JSON.stringify(node.blocos) + hidden).digest("hex").slice(0, 10);

export const controls = (shot: Shot) => shot.blocks.flatMap((block) => (block.t === "row" ? block.items : []));
export const textOf = (shot: Shot) => shot.blocks.map((block) => (block.t === "text" ? block.text : block.t === "image" ? block.alt : "")).join("\n");
/** Espera a caminhada ou a procura acabar (enquanto isso todos os botões ficam parados). */
export async function steady(bot: Bot): Promise<Shot> {
  for (let i = 0; i < 400; i++) {
    const all = controls(bot.shot);
    if (!all.length || all.some((control) => !control.off)) break;
    await new Promise((ok) => realTimeout(ok, 50));
  }
  await bot.settle();
  return bot.shot;
}
const lost = (what: string, shot: Shot) => new Error("Sem " + what + " na tela:\n" + brief(shot));

/** Um caminho só, tela por tela: cada passo é o botão (ou a opção) que leva à próxima. */
export class Path {
  readonly lesson: Lesson = { inicio: "", telas: {}, metas: [] };
  private at = "";
  /** Muda quando a aula passa de novo por uma tela igual que agora leva a outro lugar (deixar o segundo Pokémon na Day-Care). */
  round = "";
  constructor(readonly bot: Bot) {}
  get shot(): Shot {
    return this.bot.shot;
  }
  get text(): string {
    return textOf(this.bot.shot);
  }
  get id(): string {
    return this.at;
  }
  async add(shot: Shot, from?: string): Promise<string> {
    const node = await nodeOf(shot);
    const id = idOf(node, this.round);
    if (VER) console.log((from ? "\n→ " + from : "\n→ início") + "\n" + brief(shot));
    this.lesson.telas[id] ??= node;
    this.lesson.inicio ||= id;
    if (from !== undefined && this.at) this.lesson.telas[this.at]!.vai[from] = id;
    this.at = id;
    return id;
  }
  async run(line: string): Promise<Shot> {
    await this.bot.run(line);
    const shot = await steady(this.bot);
    await this.add(shot);
    return shot;
  }
  /** O passo da aula acaba nesta tela. */
  goal(): this {
    this.lesson.metas.push([this.at]);
    return this;
  }
  has(label: RegExp): boolean {
    return controls(this.shot).some((control) => !control.off && (control.t === "button" ? label.test(control.label ?? "") : control.options.some((entry) => label.test(entry.label))));
  }
  async press(label: RegExp): Promise<Shot> {
    const control = controls(this.shot).find((entry) => entry.t === "button" && !entry.off && label.test(entry.label ?? ""));
    if (!control) throw lost("o botão " + label, this.shot);
    await this.bot.click(control.id);
    const shot = await steady(this.bot);
    await this.add(shot, keyOf(control));
    return shot;
  }
  async choose(label: RegExp, menu?: RegExp): Promise<Shot> {
    for (const control of controls(this.shot)) {
      if (control.t !== "select" || control.off || (menu && !menu.test(control.hint + " " + control.id))) continue;
      const entry = control.options.find((one) => label.test(one.label));
      if (!entry) continue;
      await this.bot.click(control.id, entry.value);
      const shot = await steady(this.bot);
      await this.add(shot, keyOf(control, entry.value));
      return shot;
    }
    throw lost("a opção " + label, this.shot);
  }
  /** Aperta enquanto o botão existir (as falas de uma cena), até a tela em que `until` vale. */
  async skip(label: RegExp = /^(Continuar|▶️? ?Continuar)$/, until?: () => boolean, max = 40): Promise<void> {
    for (let i = 0; i < max && this.has(label) && !until?.(); i++) await this.press(label);
  }
  /** O clique e, na mesma hora, o que a Bia faz do lado dela. */
  async pressWith(label: RegExp, friend: () => Promise<void>): Promise<Shot> {
    for (const control of controls(this.shot)) {
      if (control.off) continue;
      const value = control.t === "select" ? control.options.find((entry) => label.test(entry.label))?.value : undefined;
      if (control.t === "button" ? !label.test(control.label ?? "") : value === undefined) continue;
      await this.bot.click(control.id, value);
      await steady(this.bot);
      await friend();
      const shot = await steady(this.bot);
      await this.add(shot, keyOf(control, value));
      return shot;
    }
    throw lost("o clique " + label, this.shot);
  }
  /** Um clique da Bia (a tela não entra na aula). */
  async friend(label: RegExp): Promise<void> {
    for (const control of controls(this.shot)) {
      if (control.off) continue;
      const value = control.t === "select" ? control.options.find((entry) => label.test(entry.label))?.value : undefined;
      if (control.t === "button" ? !label.test(control.label ?? "") : value === undefined) continue;
      if (VER) console.log("  Bia:", control.t === "button" ? control.label : value);
      await this.bot.friendClick(control.id, value);
      await steady(this.bot);
      return;
    }
    throw lost("o clique da Bia " + label, this.shot);
  }
  /** Um clique de outra tela, já gravada, que também cai aqui. */
  shortcut(from: string, label: RegExp): void {
    const node = this.lesson.telas[from]!;
    const items = node.blocos.flatMap((block) => ((block as { t: string }).t === "row" ? (block as { items: Control[] }).items : []));
    const control = items.find((entry) => entry.t === "button" && !entry.off && label.test(entry.label ?? ""));
    if (!control) throw new Error("Sem o botão " + label + " na outra tela");
    node.vai[control.id] = this.at;
  }
  /** Um desvio curto (abrir e voltar) que cai de novo numa tela já gravada. */
  back(label: RegExp, to: string): void {
    const control = controls(this.shot).find((entry) => entry.t === "button" && !entry.off && label.test(entry.label ?? ""));
    if (!control) throw lost("o botão " + label, this.shot);
    this.lesson.telas[this.at]!.vai[keyOf(control)] = to;
  }
}

export interface MonSpec { species: number; level: number; hp?: number; moves?: string[]; item?: string; nickname?: string; friendship?: number; shiny?: boolean; status?: PokemonInstance["status"]; exp?: number; egg?: boolean; seed?: number; pc?: boolean }
export interface Scene {
  map?: string;
  x?: number;
  y?: number;
  facing?: Facing;
  elevation?: number;
  flags?: string[];
  /** as flags do começo do jogo que a história já apagou (quem aparece) */
  shown?: string[];
  vars?: Record<string, number>;
  team?: MonSpec[];
  bag?: Record<string, number>;
  money?: number;
  state?: Partial<CampaignState>;
  /** a Bia joga no mesmo servidor, neste lugar do mesmo mapa */
  friend?: { x: number; y: number; facing: Facing; team: MonSpec[] };
}

export const BADGES = Array.from({ length: 8 }, (_, index) => "FLAG_BADGE0" + (index + 1) + "_GET");
export const STARTED = ["FLAG_SYS_POKEMON_GET", "FLAG_SYS_POKEDEX_GET"];

/** Um bot novo, num banco na memória, com o jogador já no ponto da história que a aula precisa. */
export async function stage(gender: TrainerGender, scene: Scene = {}): Promise<Path> {
  const bot = await openBot("Você", scene.friend && "Bia");
  const { container } = bot;
  await container.game.register(ME, { trainerId: 24601, secretId: 2 }, { gender, clockOffset: 0 });
  await giveTeam(bot, ME, scene.team ?? []);
  for (const [item, count] of Object.entries(scene.bag ?? {})) await container.bag.add(ME, item, count);
  if (scene.money !== undefined) await container.trainers.setMoney(ME, scene.money);
  const place = async (userId: string, spot: { x: number; y: number; facing?: Facing | undefined }) => {
    const state = { ...newGame(), script: undefined, frames: [], map: scene.map!, player: { x: spot.x, y: spot.y, facing: spot.facing ?? "down", elevation: scene.elevation ?? 3 }, ...scene.state } as unknown as CampaignState;
    state.flags = [...state.flags.filter((flag) => !scene.shown?.includes(flag)), ...STARTED, ...(scene.flags ?? [])];
    state.vars = { ...state.vars, ...scene.vars };
    state.session = { objects: {}, hidden: [], shown: [] } as CampaignState["session"];
    await container.campaigns.save(userId, state);
  };
  if (scene.map) await place(ME, { x: scene.x!, y: scene.y!, facing: scene.facing });
  if (scene.friend) {
    await container.game.register(FRIEND, { trainerId: 777, secretId: 5 }, { gender: "female", clockOffset: 0 });
    await giveTeam(bot, FRIEND, scene.friend.team);
    await place(FRIEND, scene.friend);
    await container.trainers.touch(FRIEND);
  }
  return new Path(bot);
}
async function giveTeam({ container }: Bot, userId: string, team: MonSpec[]): Promise<void> {
  const otId = container.game.otId((await container.trainers.find(userId))!);
  for (const mon of team) {
    const move = (name: string) => container.gameData.move(name);
    const made = createPokemon(container.gameData, { species: mon.species, level: mon.level, versionGroup: "firered-leafgreen", otId, shiny: mon.shiny ?? false, heldItem: mon.item ?? null }, seededRng(mon.seed ?? mon.species * 7));
    const moves = mon.moves?.map((name) => {
      const found = move(name);
      if (!found) throw new Error("golpe que não existe: " + name);
      return { ...made.moves[0]!, move: name, pp: found.pp };
    });
    const data = { ...made, ...(moves ? { moves } : {}), ...(mon.hp === undefined ? {} : { hp: mon.hp }), ...(mon.nickname ? { nickname: mon.nickname } : {}), ...(mon.friendship === undefined ? {} : { friendship: mon.friendship }), ...(mon.status ? { status: mon.status } : {}), ...(mon.exp === undefined ? {} : { experience: made.experience + mon.exp }), ...(mon.egg ? { isEgg: true } : {}) } as PokemonInstance;
    const { owned } = await container.game.addPokemon(userId, data, null);
    if (mon.pc) await container.pokemon.setPartySlot(owned.id, null);
  }
}
export const saveOf = async (bot: Bot) => (await bot.container.campaigns.get(ME))!.state;

export interface Puzzle {
  /** cada passo da aula: o que precisa ser verdade para ele estar feito */
  goals: ((state: CampaignState, shot: Shot) => boolean)[];
  /** os destinos do menu que não fazem parte do enigma (o clique neles só treme) */
  deny?: RegExp;
  /** a opção que não ajuda em nada neste ponto */
  idle?: (state: CampaignState, label: string) => boolean;
  /** até onde o enigma vai: o clique que sai daqui só treme */
  inside?: (state: CampaignState) => boolean;
  /** o que o jogo guarda e a tela não mostra */
  hidden?: (state: CampaignState) => string;
  /** deixa o sorteio do jogo sempre igual */
  fix?: (state: CampaignState) => void;
  /** quantas telas gravar, no máximo (as mais perto do começo vêm primeiro) */
  max?: number;
}
/** Tira as telas de onde o fim não tem mais caminho: o clique que travaria o enigma não acontece. */
function prune(lesson: Lesson): void {
  let list = lesson.metas.length - 1;
  const good = new Set(lesson.metas[list]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const [id, node] of Object.entries(lesson.telas)) if (!good.has(id) && Object.values(node.vai).some((to) => good.has(to))) grew = Boolean(good.add(id));
  }
  for (const id of Object.keys(lesson.telas)) if (!good.has(id)) delete lesson.telas[id];
  for (const node of Object.values(lesson.telas)) for (const [key, to] of Object.entries(node.vai)) if (!good.has(to)) delete node.vai[key];
  for (; list >= 0; list--) lesson.metas[list] = lesson.metas[list]!.filter((id) => good.has(id));
  if (!lesson.telas[lesson.inicio]) throw new Error("o enigma não tem solução a partir do começo");
}
/**
 * Um lugar inteiro para resolver: joga todos os cliques de cada tela, a partir do ponto em que o jogador está, até o último
 * passo. Só vale quando nada fora do save da campanha muda (a mochila e a equipe ficam como estão).
 */
export async function explore(path: Path, puzzle: Puzzle): Promise<Lesson> {
  const { bot, lesson } = path;
  const metas = puzzle.goals.map(() => new Set<string>());
  const queue: { id: string; state: CampaignState; shot: Shot }[] = [];
  const nameOf = (node: Node, state: CampaignState) => idOf(node, puzzle.hidden?.(state) ?? "");
  const visit = (id: string, state: CampaignState, shot: Shot) => {
    const met = puzzle.goals.map((goal) => goal(state, shot));
    met.forEach((yes, index) => yes && metas[index]!.add(id));
    if (!met.at(-1)) queue.push({ id, state: structuredClone(state), shot });
  };
  const first = await saveOf(bot);
  puzzle.fix?.(first);
  const start = lesson.telas[path.id]!;
  delete lesson.telas[path.id];
  const at = nameOf(start, first);
  if (lesson.inicio === path.id) lesson.inicio = at;
  for (const node of Object.values(lesson.telas)) for (const [key, to] of Object.entries(node.vai)) if (to === path.id) node.vai[key] = at;
  lesson.telas[at] = start;
  visit(at, first, bot.shot);
  const max = puzzle.max ?? 140;
  while (queue.length && Object.keys(lesson.telas).length < max) {
    const at = queue.shift()!;
    for (const control of controls(at.shot)) {
      if (control.off || (control.t === "button" ? control.url || !/:(walk|next|ans|go):?/.test(control.id) : !/:(go|pick|choice)$/.test(control.id))) continue;
      const tries = control.t === "button" ? [{ value: undefined, label: control.label ?? "" }] : control.options;
      for (const { value, label } of tries) {
        if (value !== undefined && (puzzle.deny?.test(label) || puzzle.idle?.(at.state, label))) continue;
        await bot.container.campaigns.save(ME, structuredClone(at.state));
        await bot.click(control.id, value);
        const shot = await steady(bot);
        const state = await saveOf(bot);
        if (puzzle.inside && !puzzle.inside(state)) continue;
        puzzle.fix?.(state);
        const node = await nodeOf(shot);
        const id = nameOf(node, state);
        lesson.telas[at.id]!.vai[keyOf(control, value)] = id;
        if (lesson.telas[id]) continue;
        lesson.telas[id] = node;
        if (VER) console.log(Object.keys(lesson.telas).length, queue.length, state.map, state.player.x + "," + state.player.y, state.player.facing, label, "|", textOf(shot).replace(/\n/g, " / ").slice(0, 160));
        visit(id, state, shot);
      }
    }
  }
  lesson.metas = metas.map((set) => [...set]);
  const all = Object.keys(lesson.telas).length;
  prune(lesson);
  console.log("  enigma:", all, "telas,", Object.keys(lesson.telas).length, "com saída; passos", lesson.metas.map((set) => set.length).join(" "));
  return lesson;
}
/** Tenta de novo até o sorteio da batalha sair como a aula precisa. */
export async function until(record: () => Promise<Lesson>, tries = 40): Promise<Lesson> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      return await record();
    } catch (error) {
      last = error;
      if (VER) console.log("de novo:", String(error).slice(0, 300));
    }
  }
  throw last;
}
/** Os treinadores do lugar já vencidos: sobra só o enigma. */
export function beaten(map: string): string[] {
  const world = loadWorld("kanto");
  return world.maps[map]!.objects.flatMap((object) => {
    const op = (world.scripts.scripts[object.script] ?? []).find(([name]) => String(name).startsWith("trainerbattle")) as string[] | undefined;
    return op ? [trainerFlag(op[1]!)] : [];
  });
}
