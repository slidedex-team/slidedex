/** Os primeiros passos: o cadastro, andar, batalhar, curar, viajar pelo site e os comandos. */
import { blit, createImage, encodePng } from "../../../src/modules/battle-render/image.js";
import { behaviorName, search } from "../../../src/modules/campaign/engine.js";
import { image, playerGraphics, sprite } from "../../../src/modules/campaign/render.js";
import { sceneObjects } from "../../../src/modules/campaign/script.js";
import { newGame, type CampaignState } from "../../../src/modules/campaign/state.js";
import { loadWorld, mapLabel } from "../../../src/modules/campaign/world.js";
import { explore, keepImage, nodeOf, openBot, Path, stage, STARTED, until, type Node, type Recorder, type TrainerGender } from "./kit.js";

/** O cadastro, do comando ao "Cadastro completo". */
const cadastro: Recorder = async (gender) => {
  const path = new Path(await openBot());
  await path.run(".cadastro");
  await path.press(gender === "male" ? /^Menino$/ : /^Menina$/);
  path.goal();
  // o relógio: o Não volta para acertar
  const clock = path.id;
  await path.press(/^Pronto$/);
  path.back(/^Não$/, clock);
  await path.press(/^Sim$/);
  path.goal();
  return path.lesson;
};

/** A casa inteira de verdade. Cada seta e cada opção do menu leva para onde leva no jogo, até sair pela porta. */
const andar: Recorder = async (gender) => {
  const path = await stage(gender);
  await path.run(".jogar");
  return explore(path, {
    goals: [(state) => /PLAYERS_HOUSE_1F/.test(state.map), (state, shot) => /PLAYERS_HOUSE_1F/.test(state.map) && /\*\*Mamãe\*\*/.test(JSON.stringify(shot.blocks)), (state) => state.map === "MAP_PALLET_TOWN"],
    deny: /^Computador$/,
    max: 400,
  });
};

/** Procurar no mato, bater uma vez e capturar. */
const batalha: Recorder = (gender) =>
  until(async () => {
    const world = loadWorld("kanto");
    const map = world.maps.MAP_ROUTE1!;
    const grass = map.cells.flatMap((cell, index) => (/GRASS/.test(behaviorName(world, cell) ?? "") ? [index] : []));
    const spot = grass[Math.floor(grass.length / 2)]!;
    const path = await stage(gender, { map: map.id, x: spot % map.width, y: Math.floor(spot / map.width), team: [{ species: 4, level: 9 }], bag: { "poke-ball": 5, potion: 2 } });
    await path.run(".jogar");
    await path.press(/^Procurar$/);
    if (!/selvagem apareceu/.test(path.text)) throw new Error("nada apareceu");
    path.goal();
    const main = path.id;
    await path.press(/^Lutar$/);
    path.back(/^Voltar$/, main);
    await path.press(/^Scratch/);
    if (!path.has(/^Mochila$/)) throw new Error("a batalha acabou");
    path.goal();
    const hurt = path.id;
    await path.press(/^Mochila$/);
    path.back(/^Voltar$/, hurt);
    await path.choose(/Bolas|Balls/);
    path.back(/^Voltar$/, hurt);
    await path.press(/^Usar /);
    if (!/foi capturado/.test(path.text)) throw new Error("escapou");
    path.goal();
    return path.lesson;
  });

/** A equipe machucada, a enfermeira e todo mundo curado. */
const curar: Recorder = async (gender) => {
  const path = await stage(gender, { map: "MAP_VIRIDIAN_CITY_POKEMON_CENTER_1F", x: 7, y: 6, facing: "up", team: [{ species: 4, level: 9, hp: 6 }, { species: 16, level: 5, hp: 3 }] });
  await path.run(".jogar");
  await path.choose(/Enferm/);
  path.goal();
  for (let i = 0; i < 12 && path.has(/^(Sim|Continuar)$/); i++) await path.press(path.has(/^Sim$/) ? /^Sim$/ : /^Continuar$/);
  path.goal();
  return path.lesson;
};

/** A cidade como o mapa do site mostra, e o caminho do bot até cada bloco dela (o anterior de cada um). */
async function viajar(gender: TrainerGender): Promise<unknown> {
  const world = loadWorld("kanto");
  const map = world.maps.MAP_VIRIDIAN_CITY!;
  const door = map.warps.find((warp) => warp.dest === "MAP_VIRIDIAN_CITY_POKEMON_CENTER_1F")!;
  const start = { x: door.x, y: door.y + 1 };
  const state = { ...newGame(), script: undefined, frames: [], map: map.id, player: { ...start, facing: "down", elevation: 3 } } as unknown as CampaignState;
  state.flags = [...state.flags, ...STARTED];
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


/** O que cada comando mostra, com um jogo começado. */
const answers = (lines: string[], hurt = false): Recorder => async (gender) => {
  const { bot } = await stage(gender, { map: "MAP_VIRIDIAN_CITY", x: 20, y: 20, team: [{ species: 4, level: 12 }, { species: 16, level: 9, ...(hurt ? { hp: 4 } : {}) }, { species: 25, level: 8 }], bag: { "poke-ball": 5, potion: 3, repel: 1 }, flags: ["FLAG_BADGE01_GET"] });
  const out: Record<string, Node> = {};
  for (const line of lines) out[line] = await nodeOf(await bot.run(line));
  return out;
};
const comandos = answers([".equipe", ".mochila", ".perfil", ".pokedex", ".agora"]);
const atalhos = answers([".mochila bolas", ".mochila usar potion 2", ".equipe lider 2", ".equipe info 1", ".pokedex pikachu"], true);
const servidor = answers([".missoes", ".eventos", ".conquistas", ".conversa"]);
const competir = answers([".temporada", ".ranking", ".torneio"]);

export default { cadastro, andar, batalha, curar, viajar, comandos, atalhos, servidor, competir } satisfies Record<string, Recorder>;
