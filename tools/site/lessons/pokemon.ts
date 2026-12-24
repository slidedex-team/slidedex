/** Os seus Pokémon: o resumo, a ordem da equipe, golpes, evolução e ovos. */
import { stage, type Recorder, type Scene } from "./kit.js";

const VIRIDIAN: Scene = { map: "MAP_VIRIDIAN_CITY", x: 20, y: 20 };

const resumo: Recorder = async (gender) => {
  const path = await stage(gender, { ...VIRIDIAN, team: [{ species: 4, level: 12 }, { species: 25, level: 9 }] });
  await path.run(".equipe");
  await path.press(/^Resumo de/);
  path.goal();
  const dados = path.id;
  await path.press(/^Atributos$/);
  path.goal();
  path.back(/^Dados$/, dados);
  const atributos = path.id;
  await path.press(/^Golpes$/);
  path.back(/^Dados$/, dados);
  path.back(/^Atributos$/, atributos);
  path.shortcut(dados, /^Golpes$/);
  path.goal();
  return path.lesson;
};

const ordem: Recorder = async (gender) => {
  const path = await stage(gender, { ...VIRIDIAN, team: [{ species: 4, level: 12 }, { species: 25, level: 9 }, { species: 16, level: 10 }] });
  await path.run(".equipe");
  await path.press(/^Trocar$/);
  path.goal();
  await path.choose(/Pikachu/);
  path.goal();
  return path.lesson;
};

const golpe: Recorder = async (gender) => {
  const path = await stage(gender, { ...VIRIDIAN, team: [{ species: 7, level: 12, moves: ["tackle", "tail-whip", "bubble", "withdraw"] }], bag: { "rare-candy": 1 } });
  await path.run(".mochila");
  await path.press(/^Usar /);
  await path.press(/^Usar em /);
  path.goal();
  await path.press(/^Tail Whip/);
  path.goal();
  return path.lesson;
};

const evoluir: Recorder = async (gender) => {
  const path = await stage(gender, { ...VIRIDIAN, team: [{ species: 4, level: 15 }], bag: { "rare-candy": 1 } });
  await path.run(".mochila");
  await path.press(/^Usar /);
  await path.press(/^Usar em /);
  path.goal();
  await path.press(/^Evoluir$/);
  path.goal();
  return path.lesson;
};

const pedra: Recorder = async (gender) => {
  const path = await stage(gender, { ...VIRIDIAN, team: [{ species: 16, level: 12 }, { species: 25, level: 12 }], bag: { "thunder-stone": 1 } });
  await path.run(".mochila");
  await path.press(/^Usar /);
  path.goal();
  await path.choose(/^Pikachu/);
  await path.press(/^Usar em Pikachu/);
  path.goal();
  return path.lesson;
};

const mt: Recorder = async (gender) => {
  const path = await stage(gender, { ...VIRIDIAN, team: [{ species: 16, level: 12 }, { species: 4, level: 12 }], bag: { potion: 2, tm28: 1, tm39: 1 } });
  await path.run(".mochila");
  await path.choose(/^TM Case$/);
  path.goal();
  await path.press(/^Usar TM28/);
  path.goal();
  await path.choose(/^Charmander/);
  await path.press(/^Ensinar a Charmander/);
  path.goal();
  return path.lesson;
};

const ovo: Recorder = async (gender) => {
  const path = await stage(gender, { map: "MAP_ROUTE1", x: 12, y: 30, facing: "up", team: [{ species: 4, level: 12 }, { species: 175, level: 5, egg: true, friendship: 0 }], state: { eggDaycare: { mons: [], compatibility: 0, offspring: 0, counter: 250 } } });
  await path.run(".jogar");
  await path.press(/^Norte$/);
  path.goal();
  await path.skip();
  path.goal();
  return path.lesson;
};

export default { resumo, ordem, golpe, evoluir, pedra, mt, ovo } satisfies Record<string, Recorder>;
