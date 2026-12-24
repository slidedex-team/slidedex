/** O que o jogo guarda para mais tarde: lendário, fóssil, ovo da Day-Care, golpe esquecido e a Elite Four. */
import { BADGES, stage, type Recorder } from "./kit.js";

const lendario: Recorder = async (gender) => {
  const path = await stage(gender, { map: "MAP_POWER_PLANT", x: 5, y: 13, facing: "up", team: [{ species: 51, level: 60 }], bag: { "master-ball": 1, "ultra-ball": 10 }, flags: BADGES });
  await path.run(".jogar");
  await path.choose(/Zapdos/);
  await path.skip();
  path.goal();
  await path.press(/^Mochila$/);
  await path.choose(/^Poké Balls$/);
  await path.press(/^Usar Master Ball/);
  if (!/foi capturado/.test(path.text)) throw new Error("não capturou");
  path.goal();
  return path.lesson;
};

const fossil: Recorder = async (gender) => {
  const path = await stage(gender, { map: "MAP_CINNABAR_ISLAND_POKEMON_LAB_EXPERIMENT_ROOM", x: 10, y: 4, facing: "right", team: [{ species: 4, level: 20 }], bag: { "helix-fossil": 1 }, flags: ["FLAG_GOT_HELIX_FOSSIL", ...BADGES] });
  await path.run(".jogar");
  await path.choose(/^Falar com Cientista$/);
  await path.press(/^Helix Fossil/);
  await path.press(/^Sim$/);
  await path.skip();
  path.goal();
  await path.choose(/^Sair para/);
  path.goal();
  await path.choose(/fósseis/);
  await path.choose(/^Falar com Cientista$/);
  await path.skip();
  await path.press(/^Não$/);
  await path.skip();
  path.goal();
  return path.lesson;
};

const creche: Recorder = async (gender) => {
  const path = await stage(gender, { map: "MAP_FOUR_ISLAND_POKEMON_DAY_CARE", x: 3, y: 5, facing: "up", team: [{ species: 6, level: 40 }, { species: 25, level: 20 }, { species: 132, level: 20 }], money: 5000, flags: BADGES });
  await path.run(".jogar");
  await path.choose(/^Falar com Senhora$/);
  path.goal();
  for (const name of [/^Pikachu/, /^Ditto/]) {
    await path.press(/^Sim$/);
    await path.skip();
    await path.choose(name);
    await path.press(/^Deixar /);
    path.goal();
    path.round += "+";
  }
  return path.lesson;
};

const lembrar: Recorder = async (gender) => {
  const path = await stage(gender, { map: "MAP_TWO_ISLAND_HOUSE", x: 7, y: 6, facing: "up", team: [{ species: 6, level: 40, moves: ["flamethrower", "slash", "wing-attack"] }], bag: { "big-mushroom": 1 }, flags: BADGES });
  await path.run(".jogar");
  await path.choose(/^Falar com Homem$/);
  path.goal();
  await path.press(/^Sim$/);
  await path.skip();
  await path.press(/^Escolher Charizard/);
  await path.skip();
  path.goal();
  await path.press(/^Ensinar Heat Wave/);
  path.goal();
  return path.lesson;
};

const liga: Recorder = async (gender) => {
  const path = await stage(gender, { map: "MAP_POKEMON_LEAGUE_LORELEIS_ROOM", x: 6, y: 9, facing: "up", team: [{ species: 26, level: 80, moves: ["thunderbolt", "thunder", "quick-attack"] }, { species: 6, level: 70 }, { species: 143, level: 70 }], flags: BADGES });
  await path.run(".jogar");
  await path.choose(/^Falar com Lorelei$/);
  await path.skip();
  path.goal();
  await path.press(/^Lutar$/);
  await path.press(/^Thunderbolt/);
  if (!/Dewgong.*desmaiou/s.test(path.text)) throw new Error("não derrubou: " + path.text);
  path.goal();
  return path.lesson;
};

export default { lendario, fossil, creche, lembrar, liga } satisfies Record<string, Recorder>;
