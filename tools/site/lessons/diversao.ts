/** Safari Zone, Game Corner e minijogos. */
import { controls, FRIEND, stage, textOf, until, type Recorder } from "./kit.js";

const safari: Recorder = (gender) =>
  until(async () => {
    const path = await stage(gender, { map: "MAP_FUCHSIA_CITY_SAFARI_ZONE_ENTRANCE", x: 4, y: 6, facing: "up", money: 3000, team: [{ species: 4, level: 20 }] });
    await path.run(".jogar");
    await path.choose(/Safari Zone/);
    await path.skip();
    path.goal();
    await path.press(/^Sim$/);
    await path.skip();
    path.goal();
    for (let i = 0; i < 6 && !/selvagem apareceu/.test(path.text); i++) await path.press(path.has(/^Procurar$/) ? /^Procurar$/ : i ? /^Oeste$/ : /^Norte$/);
    if (!/selvagem apareceu/.test(path.text)) throw new Error("nada apareceu");
    path.goal();
    await path.press(/Ball/);
    if (!/foi capturado/.test(path.text)) throw new Error("escapou");
    path.goal();
    return path.lesson;
  });

const fichas: Recorder = async (gender) => {
  const path = await stage(gender, { map: "MAP_CELADON_CITY_GAME_CORNER", x: 9, y: 8, facing: "up", team: [{ species: 4, level: 35 }], bag: { "coin-case": 1 }, vars: { SLIDEDEX_COINS: 100 }, flags: ["FLAG_GOT_COIN_CASE"] });
  await path.run(".jogar");
  await path.choose(/^Caça-níquel 11$/);
  await path.skip();
  if (path.has(/^Sim$/)) await path.press(/^Sim$/);
  path.goal();
  await path.press(/Apostar 3|3 fichas|×3|Máx/);
  path.goal();
  for (let i = 0; i < 3; i++) await path.press(/Parar/);
  path.goal();
  return path.lesson;
};

const premio: Recorder = async (gender) => {
  const path = await stage(gender, { map: "MAP_CELADON_CITY_GAME_CORNER_PRIZE_ROOM", x: 4, y: 5, facing: "up", team: [{ species: 4, level: 20 }], bag: { "coin-case": 1 }, vars: { SLIDEDEX_COINS: 3000 }, flags: ["FLAG_GOT_COIN_CASE"] });
  await path.run(".jogar");
  await path.choose(/^Falar com Funcionário 2$/);
  path.goal();
  await path.choose(/^Dratini/);
  path.goal();
  await path.press(/^Sim$/);
  await path.press(/^Não$/);
  path.goal();
  return path.lesson;
};

/** Pokémon Jump com a Bia: a sala é a de verdade, com o relógio dela. */
const minijogo: Recorder = (gender) =>
  until(async () => {
    const path = await stage(gender, {
      map: "MAP_TWO_ISLAND_JOYFUL_GAME_CORNER",
      x: 5,
      y: 4,
      facing: "up",
      team: [{ species: 25, level: 20 }, { species: 7, level: 20 }],
      vars: { VAR_MAP_SCENE_TWO_ISLAND_JOYFUL_GAME_CORNER: 4 },
      flags: ["FLAG_RESCUED_LOSTELLE"],
      friend: { x: 9, y: 4, facing: "left", team: [{ species: 1, level: 20 }] },
    });
    await path.run(".jogar");
    await path.choose(/^Falar com Senhor$/);
    await path.press(/^Pokémon Jump$/);
    await path.press(/^Sim$/);
    path.goal();
    await path.press(/^Ser o líder$/);
    await path.choose(/^Bia$/);
    path.goal();
    const room = controls(path.shot).map((control) => control.id).find((id) => id.startsWith("mg:"))!.split(":")[1]!;
    const [hers] = await path.bot.container.pokemon.party(FRIEND);
    await path.press(/^Entrar$/);
    await path.pressWith(/^Pikachu/, async () => {
      await path.bot.friendClick("mg:" + room + ":pick", String(hers!.id));
      for (let i = 0; i < 400 && !/PULE AGORA/.test(textOf(path.shot)); i++) await new Promise((ok) => setTimeout(ok, 60));
    });
    if (!/PULE AGORA/.test(path.text)) throw new Error("a corda não veio: " + path.text);
    path.goal();
    return path.lesson;
  }, 6);

export default { safari, fichas, premio, minijogo } satisfies Record<string, Recorder>;
