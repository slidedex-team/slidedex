/** As batalhas: treinador, troca de Pokémon, status na captura, ginásio e o Snorlax do caminho. */
import { controls, stage, until, type Path, type Recorder } from "./kit.js";

/** Bate até a batalha acabar; `pick` escolhe o golpe de cada turno. */
async function fight(path: Path, move: RegExp, max = 12): Promise<void> {
  for (let i = 0; i < max && path.has(/^Lutar$/); i++) {
    await path.press(/^Lutar$/);
    await path.press(move);
  }
}
const need = (ok: boolean, what: string) => {
  if (!ok) throw new Error("não saiu como a aula precisa: " + what);
};

const treinador: Recorder = (gender) =>
  until(async () => {
    const path = await stage(gender, { map: "MAP_PEWTER_CITY_GYM", x: 6, y: 11, facing: "up", team: [{ species: 7, level: 18, moves: ["tackle", "tail-whip", "water-gun", "withdraw"] }] });
    await path.run(".jogar");
    await path.choose(/Campista/);
    await path.skip();
    path.goal();
    await path.press(/^Lutar$/);
    path.goal();
    await path.press(/^Water Gun/);
    need(/supere?fetivo|super efetivo|eficaz|efetivo/i.test(path.text), "Water Gun superefetivo: " + path.text);
    path.goal();
    await fight(path, /^Water Gun/);
    await path.skip(/^(Continuar|Voltar ao jogo|Voltar para o jogo)$/);
    path.goal();
    return path.lesson;
  });

const trocar: Recorder = (gender) =>
  until(async () => {
    const path = await stage(gender, { map: "MAP_PEWTER_CITY_GYM", x: 6, y: 11, facing: "up", team: [{ species: 4, level: 14 }, { species: 7, level: 18, moves: ["tackle", "tail-whip", "water-gun", "withdraw"] }] });
    await path.run(".jogar");
    await path.choose(/Campista/);
    await path.skip();
    path.goal();
    await path.press(/^Pokémon$/);
    path.goal();
    await path.choose(/Squirtle/);
    if (path.has(/^(Trocar|Mandar|Enviar)/)) await path.press(/^(Trocar|Mandar|Enviar)/);
    path.goal();
    return path.lesson;
  });

const dormir: Recorder = (gender) =>
  until(async () => {
    const path = await stage(gender, { map: "MAP_ROUTE24", x: 4, y: 24, facing: "down", team: [{ species: 1, level: 22, moves: ["tackle", "sleep-powder", "vine-whip", "growl"] }], bag: { "great-ball": 5 } });
    await path.run(".jogar");
    await path.press(/^Procurar$/);
    need(/selvagem apareceu/.test(path.text), "nada apareceu");
    path.goal();
    await path.press(/^Lutar$/);
    await path.press(/^Sleep Powder/);
    need(/dormiu|adormeceu|pegou no sono/i.test(path.text), "não dormiu: " + path.text);
    path.goal();
    await path.press(/^Mochila$/);
    await path.choose(/Bolas|Balls/);
    await path.press(/^Usar /);
    need(/foi capturado/.test(path.text), "não capturou");
    path.goal();
    return path.lesson;
  });

const ginasio: Recorder = (gender) =>
  until(async () => {
    const path = await stage(gender, { map: "MAP_PEWTER_CITY_GYM", x: 6, y: 7, facing: "up", team: [{ species: 7, level: 24, moves: ["tackle", "tail-whip", "water-gun", "withdraw"] }], flags: ["TRAINER_CAMPER_LIAM"] });
    await path.run(".jogar");
    await path.choose(/Brock/);
    await path.skip();
    path.goal();
    await fight(path, /^Water Gun/);
    path.goal();
    await path.skip(/^(Continuar|Voltar ao jogo|Voltar para o jogo)$/);
    path.goal();
    return path.lesson;
  });

const snorlax: Recorder = (gender) =>
  until(async () => {
    const path = await stage(gender, { map: "MAP_ROUTE12", x: 14, y: 69, facing: "down", team: [{ species: 6, level: 60 }], bag: { "poke-flute": 1, "ultra-ball": 10 }, flags: ["FLAG_GOT_POKE_FLUTE"] });
    await path.run(".jogar");
    await path.choose(/Snorlax/);
    path.goal();
    await path.press(/^Sim$/);
    await path.skip();
    need(controls(path.shot).some((control) => control.t === "button" && control.label === "Mochila"), "sem batalha: " + path.text);
    path.goal();
    await path.press(/^Mochila$/);
    await path.choose(/Bolas|Balls/);
    await path.press(/^Usar /);
    need(/foi capturado/.test(path.text), "não capturou");
    path.goal();
    return path.lesson;
  });

export default { treinador, trocar, dormir, ginasio, snorlax } satisfies Record<string, Recorder>;
