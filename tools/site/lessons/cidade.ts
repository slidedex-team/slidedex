/** Na cidade: a loja, o PC e a mochila. */
import { stage, type Recorder, type Scene } from "./kit.js";

const VIRIDIAN: Scene = { map: "MAP_VIRIDIAN_CITY", x: 20, y: 20 };

const loja: Recorder = async (gender) => {
  const path = await stage(gender, { map: "MAP_VIRIDIAN_CITY_MART", x: 4, y: 5, facing: "down", money: 3000, team: [{ species: 4, level: 9 }], bag: { nugget: 1 }, vars: { VAR_MAP_SCENE_VIRIDIAN_CITY_MART: 2 } });
  await path.run(".jogar");
  await path.choose(/Atendente/);
  await path.skip();
  path.goal();
  await path.press(/^×5/);
  path.goal();
  await path.press(/Vender/);
  await path.press(/^Todos/);
  path.goal();
  await path.press(/^Sair da loja$/);
  await path.skip();
  path.goal();
  return path.lesson;
};

const pc: Recorder = async (gender) => {
  const path = await stage(gender, { map: "MAP_VIRIDIAN_CITY_POKEMON_CENTER_1F", x: 10, y: 4, facing: "right", team: [{ species: 4, level: 9 }, { species: 16, level: 5 }] });
  await path.run(".jogar");
  await path.choose(/^Usar o PC$/);
  await path.skip();
  path.goal();
  await path.press(/^PC de alguém$/);
  await path.press(/^Guardar Pokémon$/);
  await path.choose(/^Pidgey/);
  await path.press(/^Guardar no PC$/);
  path.goal();
  await path.press(/^Levar|^Retirar/);
  path.goal();
  return path.lesson;
};

const usar: Recorder = async (gender) => {
  const path = await stage(gender, { ...VIRIDIAN, team: [{ species: 4, level: 12, hp: 7 }, { species: 16, level: 9 }], bag: { potion: 3, antidote: 1, repel: 2 } });
  await path.run(".mochila");
  if (!path.has(/^Usar Potion$/)) await path.choose(/^Potion/);
  await path.press(/^Usar /);
  path.goal();
  await path.press(/^Usar em /);
  path.goal();
  return path.lesson;
};

const segurar: Recorder = async (gender) => {
  const path = await stage(gender, { ...VIRIDIAN, team: [{ species: 4, level: 12 }, { species: 16, level: 9 }], bag: { potion: 1, "oran-berry": 2 } });
  await path.run(".mochila");
  await path.choose(/^Berry Pouch$/);
  path.goal();
  await path.press(/^Dar a um/);
  await path.press(/^Dar a Charmander/);
  path.goal();
  return path.lesson;
};

export default { loja, pc, usar, segurar } satisfies Record<string, Recorder>;
