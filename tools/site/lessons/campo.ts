/** Explorar: os golpes de campo (HMs) e os itens que abrem caminho. */
import { BADGES, beaten, stage, until, type Recorder } from "./kit.js";

const cortar: Recorder = async (gender) => {
  const path = await stage(gender, { map: "MAP_ROUTE9", x: 1, y: 8, facing: "right", team: [{ species: 1, level: 20, moves: ["cut", "tackle"] }], flags: BADGES.slice(0, 2) });
  await path.run(".jogar");
  await path.choose(/Arvorezinha/);
  path.goal();
  await path.press(/^Sim$/);
  await path.skip();
  path.goal();
  await path.press(/^Leste$/);
  path.goal();
  return path.lesson;
};

const escuro: Recorder = async (gender) => {
  const path = await stage(gender, { map: "MAP_ROCK_TUNNEL_1F", x: 17, y: 4, facing: "down", team: [{ species: 25, level: 20, moves: ["flash", "thunder-shock"] }], flags: BADGES.slice(0, 2) });
  await path.run(".jogar");
  await path.choose(/^Flash/);
  path.goal();
  await path.skip();
  path.goal();
  return path.lesson;
};

const surfar: Recorder = async (gender) => {
  const path = await stage(gender, { map: "MAP_ROUTE21_NORTH", x: 10, y: 4, facing: "down", team: [{ species: 7, level: 60, moves: ["surf", "tackle"] }], vars: { VAR_REPEL_STEP_COUNT: 9999 }, flags: BADGES.slice(0, 5) });
  await path.run(".jogar");
  await path.press(/^Sul$/);
  path.goal();
  await path.press(/^Sul$/);
  path.goal();
  return path.lesson;
};

const voar: Recorder = async (gender) => {
  const path = await stage(gender, { map: "MAP_VIRIDIAN_CITY", x: 20, y: 20, team: [{ species: 18, level: 40, moves: ["fly", "gust"] }], flags: [...BADGES.slice(0, 3), ...["PALLET_TOWN", "VIRIDIAN_CITY", "PEWTER_CITY", "CERULEAN_CITY", "CELADON_CITY"].map((city) => "FLAG_WORLD_MAP_" + city)] });
  await path.run(".jogar");
  await path.choose(/^Fly/);
  path.goal();
  await path.choose(/^Celadon City$/);
  await path.press(/^Voar$/);
  await path.skip();
  path.goal();
  return path.lesson;
};

const pescar: Recorder = async (gender) => {
  return until(async () => {
    const path = await stage(gender, { map: "MAP_VERMILION_CITY", x: 24, y: 30, facing: "down", team: [{ species: 25, level: 20 }], bag: { "old-rod": 1, "poke-ball": 5 } });
    await path.run(".jogar");
    await path.choose(/^Pescar/);
    if (!/selvagem apareceu/.test(path.text)) throw new Error("nem beliscou");
    path.goal();
    await path.press(/^Mochila$/);
    await path.choose(/Bolas|Balls/);
    await path.press(/^Usar /);
    if (!/foi capturado/.test(path.text)) throw new Error("escapou");
    path.goal();
    return path.lesson;
  });
};

const escondido: Recorder = async (gender) => {
  const path = await stage(gender, { map: "MAP_ROUTE9", x: 13, y: 9, facing: "up", team: [{ species: 4, level: 20 }], bag: { "dowsing-machine": 1 }, flags: beaten("MAP_ROUTE9") });
  await path.run(".jogar");
  await path.choose(/Itemfinder/);
  path.goal();
  await path.skip();
  path.goal();
  await path.choose(/[Ee]scondido|Examinar/);
  await path.skip();
  path.goal();
  return path.lesson;
};

const corda: Recorder = async (gender) => {
  const path = await stage(gender, { map: "MAP_MT_MOON_1F", x: 18, y: 30, facing: "up", team: [{ species: 4, level: 20 }], bag: { "escape-rope": 1 }, state: { escapeWarp: { map: "MAP_ROUTE4", x: 19, y: 6 } } });
  await path.run(".jogar");
  await path.choose(/Escape Rope/);
  path.goal();
  await path.skip();
  path.goal();
  return path.lesson;
};

const revanche: Recorder = (gender) =>
  until(async () => {
    const path = await stage(gender, { map: "MAP_ROUTE3", x: 28, y: 6, facing: "down", team: [{ species: 6, level: 40 }], bag: { "vs-seeker": 1 }, flags: [...BADGES, ...beaten("MAP_ROUTE3")], state: { vsSeekerSteps: 100 } });
    await path.run(".jogar");
    await path.choose(/VS Seeker/);
    if (!/revanche|quer/i.test(path.text)) throw new Error("ninguém quis: " + path.text);
    path.goal();
    await path.skip();
    await path.choose(/^Falar com (Caçador|Garot|Moça)/);
    await path.skip();
    path.goal();
    return path.lesson;
  });

const quebrar: Recorder = async (gender) => {
  const path = await stage(gender, { map: "MAP_FOUR_ISLAND", x: 5, y: 9, facing: "down", team: [{ species: 68, level: 40, moves: ["rock-smash", "karate-chop"] }], flags: BADGES });
  await path.run(".jogar");
  await path.choose(/^Ver: Pedra rachada$/);
  path.goal();
  await path.press(/^Sim$/);
  await path.skip();
  if (!path.has(/^Sul$/)) throw new Error("a pedra não quebrou: " + path.text);
  path.goal();
  await path.press(/^Sul$/);
  path.goal();
  return path.lesson;
};

/** Na Cycling Road o jogo põe a pessoa na bicicleta. */
const ciclovia: Recorder = async (gender) => {
  const path = await stage(gender, { map: "MAP_ROUTE17", x: 6, y: 3, facing: "down", team: [{ species: 4, level: 40 }], bag: { bicycle: 1 }, vars: { VAR_REPEL_STEP_COUNT: 9999 }, flags: [...BADGES, ...beaten("MAP_ROUTE17")] });
  await path.run(".jogar");
  await path.press(/^Sul$/);
  path.goal();
  await path.press(/^Leste$/);
  path.goal();
  return path.lesson;
};

export default { cortar, escuro, quebrar, surfar, voar, ciclovia, pescar, escondido, corda, revanche } satisfies Record<string, Recorder>;
