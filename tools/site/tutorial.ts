/**
 * Grava as aulas do tutorial do site (src/site/client/pages/Tutorial.tsx): joga no bot de verdade, num banco na memória,
 * e guarda cada tela (o texto, os botões, os menus e a imagem) e para onde cada clique leva.
 *
 *   npx tsx tools/site/tutorial.ts                 grava tudo em assets/tutorial (fora do git, como o resto da arte do jogo)
 *   npx tsx tools/site/tutorial.ts batalha,curar   só essas aulas; as outras ficam como estão
 *
 * Rode de novo quando as telas do bot mudarem (e mande a pasta para o app do site).
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import sharp from "sharp";
import { createPokemon } from "../../src/domain/pokemon/create.js";
import { seededRng } from "../../src/domain/pokemon/rng.js";
import { blit, createImage, encodePng } from "../../src/modules/battle-render/image.js";
import { behaviorName, search } from "../../src/modules/campaign/engine.js";
import { image, playerGraphics, sprite } from "../../src/modules/campaign/render.js";
import { sceneObjects } from "../../src/modules/campaign/script.js";
import { newGame, type CampaignState } from "../../src/modules/campaign/state.js";
import { loadWorld, mapLabel } from "../../src/modules/campaign/world.js";
import type { TrainerGender } from "../../src/modules/registration/render.js";
import { ME, openBot, type Bot, type Control, type Shot } from "./botKit.js";

const OUT = new URL("../../assets/tutorial/", import.meta.url);

// o tempo do bot anda mais depressa: a caminhada de 2 segundos não precisa durar 2 segundos aqui
const SPEED = 6;
const realNow = Date.now.bind(Date);
const started = realNow();
Date.now = () => started + (realNow() - started) * SPEED;
const realTimeout = globalThis.setTimeout;
globalThis.setTimeout = ((run: () => void, ms = 0, ...rest: unknown[]) => realTimeout(run, ms / SPEED, ...(rest as []))) as typeof setTimeout;

interface Node { blocos: unknown[]; cor?: number; vai: Record<string, string>; lugar?: string }
interface Lesson { inicio: string; telas: Record<string, Node>; metas: string[][] }

const written = new Set<string>();
/** A imagem com o nome do conteúdo: a mesma tela em duas aulas é um arquivo só. */
async function keepImage(name: string, body: Buffer): Promise<string> {
  const gif = name.endsWith(".gif");
  const out = gif ? body : await sharp(body).png({ palette: true, compressionLevel: 9, effort: 10 }).toBuffer();
  const file = createHash("sha1").update(out).digest("hex").slice(0, 12) + (gif ? ".gif" : ".png");
  if (!written.has(file)) writeFileSync(new URL(file, OUT), out);
  written.add(file);
  return file;
}
const plain = (id: string) => id.replaceAll(ME, "eu");
export const keyOf = (control: Control, value?: string) => plain(control.id) + (value === undefined ? "" : "=" + value);

/** O jogador do tutorial não tem conta no Discord: a menção vira o nome, e o horário vira "daqui a 14 horas" (o Discord é que calcula isso). */
const clean = (text: string) =>
  text.replaceAll("<@" + ME + ">", "**Você**").replace(/<t:(\d+)(?::\w)?>/g, (_, at: string) => {
    const hours = Math.max(1, Math.round((Number(at) * 1000 - realNow()) / 3_600_000));
    const [count, unit] = hours < 48 ? [hours, "hora"] : [Math.round(hours / 24), "dia"];
    return "daqui a " + count + " " + unit + (count === 1 ? "" : "s");
  });

async function nodeOf(shot: Shot): Promise<Node> {
  const blocos = await Promise.all(
    shot.blocks.map(async (block) => {
      if (block.t === "image") {
        const body = shot.files.get(block.file);
        const info = body ? await sharp(body).metadata() : undefined;
        return { t: "image", file: body ? await keepImage(block.file, body) : "", alt: block.alt, w: info?.width, h: info?.height };
      }
      if (block.t === "text") return { ...block, text: clean(block.text) };
      if (block.t === "row") return { ...block, items: block.items.map((item) => ({ ...item, id: plain(item.id) })) };
      return block;
    }),
  );
  return { blocos, ...(shot.color === undefined ? {} : { cor: shot.color }), vai: {} };
}
const idOf = (node: Node) => createHash("sha1").update(JSON.stringify(node.blocos)).digest("hex").slice(0, 10);

const controls = (shot: Shot) => shot.blocks.flatMap((block) => (block.t === "row" ? block.items : []));
/** Espera a caminhada ou a procura acabar (enquanto isso todos os botões ficam parados). */
async function steady(bot: Bot): Promise<Shot> {
  for (let i = 0; i < 400; i++) {
    const all = controls(bot.shot);
    if (!all.length || all.some((control) => !control.off)) break;
    await new Promise((ok) => realTimeout(ok, 50));
  }
  await bot.settle();
  return bot.shot;
}
function find(shot: Shot, label: RegExp): Extract<Control, { t: "button" }> {
  const found = controls(shot).find((control) => control.t === "button" && !control.off && label.test(control.label ?? ""));
  if (!found) throw new Error("Sem o botão " + label + ": " + JSON.stringify(shot.blocks).slice(0, 600));
  return found as Extract<Control, { t: "button" }>;
}
function option(shot: Shot, label: RegExp): { control: Control; value: string } {
  for (const control of controls(shot)) if (control.t === "select" && !control.off) for (const entry of control.options) if (label.test(entry.label)) return { control, value: entry.value };
  throw new Error("Sem a opção " + label + ": " + JSON.stringify(shot.blocks).slice(0, 600));
}

/** Um caminho só, tela por tela: cada passo é o botão (ou a opção) que leva à próxima. */
class Path {
  readonly lesson: Lesson = { inicio: "", telas: {}, metas: [] };
  private at = "";
  constructor(private readonly bot: Bot) {}
  async add(shot: Shot, from?: string): Promise<string> {
    const node = await nodeOf(shot);
    const id = idOf(node);
    this.lesson.telas[id] ??= node;
    this.lesson.inicio ||= id;
    if (from !== undefined && this.at) this.lesson.telas[this.at]!.vai[from] = id;
    this.at = id;
    return id;
  }
  goal(): void {
    this.lesson.metas.push([this.at]);
  }
  async press(label: RegExp): Promise<Shot> {
    const control = find(this.bot.shot, label);
    await this.bot.click(control.id);
    const shot = await steady(this.bot);
    await this.add(shot, keyOf(control));
    return shot;
  }
  async choose(label: RegExp): Promise<Shot> {
    const { control, value } = option(this.bot.shot, label);
    await this.bot.click(control.id, value);
    const shot = await steady(this.bot);
    await this.add(shot, keyOf(control, value));
    return shot;
  }
  /** Um desvio curto (abrir e voltar) que cai de novo na mesma tela. */
  async back(label: RegExp, to: string): Promise<void> {
    this.lesson.telas[this.at]!.vai[keyOf(find(this.bot.shot, label))] = to;
  }
  get id(): string {
    return this.at;
  }
}

async function register(bot: Bot, gender: TrainerGender): Promise<void> {
  const container = bot.container;
  await container.game.register(ME, { trainerId: 24601, secretId: 2 }, { gender, clockOffset: 0 });
}
async function begin(bot: Bot, place: Partial<CampaignState>, flags: string[] = []): Promise<void> {
  const state = { ...newGame(), script: undefined, frames: [], ...place } as CampaignState;
  state.flags = [...state.flags, ...flags];
  state.session = { objects: {}, hidden: [], shown: [] } as CampaignState["session"];
  await bot.container.campaigns.save(ME, state);
}
async function team(bot: Bot, list: [number, number, number?][]): Promise<void> {
  const { container } = bot;
  const otId = container.game.otId((await container.trainers.find(ME))!);
  for (const [species, level, hp] of list) {
    const mon = createPokemon(container.gameData, { species, level, versionGroup: "firered-leafgreen", otId, shiny: false, heldItem: null }, seededRng(species * 7));
    await container.game.addPokemon(ME, hp === undefined ? mon : { ...mon, hp }, null);
  }
}

/** Aula 1: o cadastro, do comando ao "Cadastro completo". */
async function signUp(gender: TrainerGender): Promise<Lesson> {
  const bot = await openBot();
  const path = new Path(bot);
  await path.add(await bot.run(".cadastro"));
  await path.press(gender === "male" ? /^Menino$/ : /^Menina$/);
  path.goal();
  // o relógio: uma hora para a frente e para trás, e o Não volta para acertar
  const clock = path.id;
  await path.press(/^Pronto$/);
  await path.back(/^Não$/, clock);
  await path.press(/^Sim$/);
  path.goal();
  return path.lesson;
}

/** Aula 2: a casa inteira de verdade. Cada seta e cada opção do menu leva para onde leva no jogo, até sair pela porta. */
async function walkHome(gender: TrainerGender): Promise<Lesson> {
  const bot = await openBot();
  await register(bot, gender);
  const lesson: Lesson = { inicio: "", telas: {}, metas: [] };
  const first = await bot.run(".jogar");
  const start = await nodeOf(first);
  lesson.inicio = idOf(start);
  lesson.telas[lesson.inicio] = start;
  const queue: { id: string; state: CampaignState; shot: Shot }[] = [{ id: lesson.inicio, state: structuredClone((await bot.container.campaigns.get(ME))!.state), shot: first }];
  const downstairs = new Set<string>(), talked = new Set<string>(), outside = new Set<string>();
  while (queue.length) {
    const at = queue.shift()!;
    for (const control of controls(at.shot)) {
      if (control.off) continue;
      const tries = control.t === "button" ? (/:(walk:|next:|ans:)/.test(control.id) ? [undefined] : []) : /:go$/.test(control.id) ? control.options.filter((entry) => entry.label !== "Computador").map((entry) => entry.value) : [];
      for (const value of tries) {
        await bot.container.campaigns.save(ME, structuredClone(at.state));
        await bot.click(control.id, value);
        const shot = await steady(bot);
        const state = (await bot.container.campaigns.get(ME))!.state;
        const node = await nodeOf(shot);
        const id = idOf(node);
        lesson.telas[at.id]!.vai[keyOf(control, value)] = id;
        if (/PLAYERS_HOUSE_1F/.test(state.map)) downstairs.add(id);
        if (value?.startsWith("o:")) talked.add(id);
        if (state.map === "MAP_PALLET_TOWN") outside.add(id);
        if (lesson.telas[id]) continue;
        lesson.telas[id] = node;
        if (process.env.VER) console.log(Object.keys(lesson.telas).length, queue.length, state.map, state.player.x + "," + state.player.y, state.player.facing, value ?? control.id.split(":").slice(2).join(":"));
        if (Object.keys(lesson.telas).length > 400) throw new Error("a casa ficou grande demais");
        if (state.map !== "MAP_PALLET_TOWN") queue.push({ id, state: structuredClone(state), shot });
      }
    }
  }
  lesson.metas = [[...downstairs], [...talked], [...outside]];
  console.log("  casa:", Object.keys(lesson.telas).length, "telas;", downstairs.size, "embaixo,", talked.size, "falas,", outside.size, "na rua");
  return lesson;
}

/** Aula 3: procurar no mato, bater uma vez e capturar. Joga de novo até sair como a aula precisa. */
async function wildBattle(gender: TrainerGender): Promise<Lesson> {
  const world = loadWorld("kanto");
  const map = world.maps.MAP_ROUTE1!;
  for (let attempt = 1; attempt <= 40; attempt++) {
    const bot = await openBot();
    await register(bot, gender);
    const grass = map.cells.flatMap((cell, index) => (/GRASS/.test(behaviorName(world, cell) ?? "") ? [index] : []));
    const spot = grass[Math.floor(grass.length / 2)]!;
    await begin(bot, { map: "MAP_ROUTE1", player: { x: spot % map.width, y: Math.floor(spot / map.width), facing: "down", elevation: 3 } }, ["FLAG_SYS_POKEMON_GET", "FLAG_SYS_POKEDEX_GET"]);
    await team(bot, [[4, 9]]);
    await bot.container.bag.add(ME, "poke-ball", 5);
    await bot.container.bag.add(ME, "potion", 2);
    const path = new Path(bot);
    await path.add(await bot.run(".jogar"));
    await path.press(/^Procurar$/);
    if (!JSON.stringify(bot.shot.blocks).includes("selvagem apareceu")) continue;
    path.goal();
    const main = path.id;
    await path.press(/^Lutar$/);
    await path.back(/^Voltar$/, main);
    await path.press(/^Scratch/);
    const row = await bot.container.battles.get(ME);
    if (!row || !controls(bot.shot).some((control) => control.t === "button" && control.label === "Mochila")) continue;
    path.goal();
    const hurt = path.id;
    await path.press(/^Mochila$/);
    await path.back(/^Voltar$/, hurt);
    await path.choose(/Bolas|Balls/);
    await path.back(/^Voltar$/, hurt);
    await path.press(/^Usar /);
    if (!/capturad|Gotcha|foi pego|pegou/i.test(JSON.stringify(bot.shot.blocks))) continue;
    path.goal();
    console.log("  batalha: deu certo na tentativa", attempt);
    return path.lesson;
  }
  throw new Error("a batalha não saiu como a aula precisa");
}

/** Aula 4: a equipe machucada, a enfermeira e todo mundo curado. */
async function heal(gender: TrainerGender): Promise<Lesson> {
  const bot = await openBot();
  await register(bot, gender);
  await begin(bot, { map: "MAP_VIRIDIAN_CITY_POKEMON_CENTER_1F", player: { x: 7, y: 6, facing: "up", elevation: 3 } }, ["FLAG_SYS_POKEMON_GET", "FLAG_SYS_POKEDEX_GET"]);
  await team(bot, [[4, 9, 6], [16, 5, 3]]);
  const path = new Path(bot);
  await path.add(await bot.run(".jogar"));
  await path.choose(/Enferm/);
  path.goal();
  for (let i = 0; i < 12; i++) {
    const labels = controls(bot.shot).filter((control) => !control.off).map((control) => (control.t === "button" ? control.label : ""));
    if (labels.includes("Sim")) await path.press(/^Sim$/);
    else if (labels.includes("Continuar")) await path.press(/^Continuar$/);
    else break;
  }
  path.goal();
  return path.lesson;
}

/** Aula 5: a cidade como o mapa do site mostra, e o caminho do bot até cada bloco dela (o anterior de cada um). */
async function travel(gender: TrainerGender): Promise<unknown> {
  const world = loadWorld("kanto");
  const map = world.maps.MAP_VIRIDIAN_CITY!;
  const door = map.warps.find((warp) => warp.dest === "MAP_VIRIDIAN_CITY_POKEMON_CENTER_1F")!;
  const start = { x: door.x, y: door.y + 1 };
  const state = { ...newGame(), script: undefined, frames: [], map: map.id, player: { ...start, facing: "down", elevation: 3 } } as unknown as CampaignState;
  state.flags = [...state.flags, "FLAG_SYS_POKEMON_GET", "FLAG_SYS_POKEDEX_GET"];
  state.session = { objects: {}, hidden: [], shown: [] } as unknown as CampaignState["session"];
  const { prev } = search({ world, state, abilities: { moves: {}, rods: [], items: [] } });
  const people = sceneObjects(world, state).sort((a, b) => a.y - b.y);
  const ground = createImage(map.width * 16, map.height * 16);
  blit(ground, await image(map.below), 0, 0);
  for (const person of people) {
    const picture = await sprite(world, person.gfx, person.facing);
    if (picture) blit(ground, picture, person.x * 16 + 8 - picture.width / 2, person.y * 16 + 16 - picture.height);
  }
  const roofs = createImage(ground.width, ground.height);
  blit(roofs, await image(map.above), 0, 0);
  // o boneco: uma linha por lado (baixo, cima, esquerda, direita), parado e os dois passos
  const hero = createImage(16 * 3, 32 * 4);
  for (const [row, facing] of (["down", "up", "left", "right"] as const).entries())
    for (const step of [0, 1, 2] as const) blit(hero, (await sprite(world, playerGraphics(gender === "female"), facing, step))!, step * 16, row * 32);
  const index = (key: string) => {
    const [x, y] = key.split(",").map(Number) as [number, number];
    return y * map.width + x;
  };
  const back = new Array<number>(map.width * map.height).fill(-1);
  for (const [key, from] of prev) back[index(key)] = index(from);
  return {
    largura: map.width,
    altura: map.height,
    inicio: start,
    chao: await keepImage("chao.png", await encodePng(ground)),
    cima: await keepImage("cima.png", await encodePng(roofs)),
    boneco: await keepImage("boneco.png", await encodePng(hero)),
    volta: back,
    portas: map.warps.filter((warp) => !warp.landing).map((warp) => ({ x: warp.x, y: warp.y, nome: mapLabel(warp.dest).replace(/^(Centro Pokémon|Poké Mart|Ginásio) de .+$/, "$1") })),
  };
}

/** Aula 6: o que cada comando mostra, com um jogo começado. */
async function commands(gender: TrainerGender): Promise<Record<string, Node>> {
  const bot = await openBot();
  await register(bot, gender);
  await begin(bot, { map: "MAP_VIRIDIAN_CITY", player: { x: 20, y: 20, facing: "down", elevation: 3 } }, ["FLAG_SYS_POKEMON_GET", "FLAG_SYS_POKEDEX_GET", "FLAG_BADGE01_GET"]);
  await team(bot, [[4, 12], [16, 9], [25, 8]]);
  for (const [item, count] of [["poke-ball", 5], ["potion", 3], ["repel", 1]] as const) await bot.container.bag.add(ME, item, count);
  const out: Record<string, Node> = {};
  for (const line of (process.env.COMANDOS ?? ".equipe .mochila .perfil .pokedex .agora .missoes .ajuda").split(" ")) out[line] = await nodeOf(await bot.run(line));
  return out;
}

mkdirSync(OUT, { recursive: true });
const only = process.argv[2]?.split(",");
const book = new URL("aulas.json", OUT);
const aulas: Record<string, unknown> = only && existsSync(book) ? JSON.parse(readFileSync(book, "utf8")) : {};
for (const [name, record] of [["cadastro", signUp], ["andar", walkHome], ["batalha", wildBattle], ["curar", heal], ["viajar", travel], ["comandos", commands]] as const) {
  if (only && !only.includes(name)) continue;
  const both: Record<string, unknown> = {};
  for (const gender of ["male", "female"] as const) {
    const at = realNow();
    both[gender] = await record(gender);
    console.log(name, gender, ((realNow() - at) / 1000).toFixed(0) + " s");
  }
  aulas[name] = both;
}
const text = JSON.stringify(aulas);
writeFileSync(book, text);
// o que nenhuma tela usa mais sai da pasta
const files = readdirSync(OUT).filter((file) => file !== "aulas.json");
const spare = files.filter((file) => !text.includes(file));
for (const file of spare) rmSync(new URL(file, OUT));
console.log("imagens", files.length - spare.length);
process.exit(0);
