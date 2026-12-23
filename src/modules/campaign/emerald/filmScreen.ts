import { readFile } from "node:fs/promises";
import { ButtonStyle } from "discord.js";
import { paths } from "../../../shared/paths.js";
import { renderFilmOffThread } from "../../battle-anim/pool.js";
import { gifEnding, playbackStartDelay } from "../../battle/turnAnimation.js";
import type { RgbaImage } from "../../battle-render/image.js";
import { FILM_SCALE, MARGIN, READY_FILMS, type FilmScene, type ReadyFilm } from "../../hoenn-render/films.js";
import { hoennManifest } from "../../hoenn-render/kit.js";
import { row } from "../../ui/picker.js";
import { resumeScript } from "../engine.js";
import { composeOverworld, image, playerGraphics, sprite } from "../render.js";
import { lookSuffix, playerArt } from "../../look/catalog.js";
import { sceneObjects, snapshot, type ScriptHost } from "../script.js";
import type { SceneFrame } from "../state.js";
import { leavePorthole, tidalPosition, type FilmPause } from "./films.js";
import { press, type EmeraldScreen, type EmeraldView } from "./screen.js";

const WIDTH = 240;
const HEIGHT = 160;
/** O Discord recusa arquivos maiores que isto (com folga). */
const MAX_GIF_BYTES = 9_000_000;

/** O que a cena mostra, para quem não vê a imagem e para quando ela não sai. */
const FILMS: Record<FilmPause["film"], string> = {
  "groudon-kyogre": "Groudon e Kyogre lutam debaixo da chuva em Sootopolis.",
  rayquaza: "Rayquaza desce do céu, e Groudon e Kyogre param de lutar e vão embora.",
  orb: "A orbe brilha, e a luz dela toma conta da caverna.",
  ceiling: "A Mirage Tower treme, e o teto começa a cair!",
  tower: "A Mirage Tower vira areia, e o fóssil que ficou nela afunda no deserto.",
  porthole: "Pela escotilha dá para ver o S.S. Tidal cruzando o mar.",
};

/** O canto da tela no mapa, em pixels, com o jogador no lugar de sempre. */
const corner = ({ x, y }: { x: number; y: number }) => ({ x: x * 16 + 8 - WIDTH / 2, y: y * 16 + 16 - HEIGHT / 2 });

type Player = Pick<ScriptHost, "world" | "state" | "female" | "localTime">;

/** A foto do mapa com a sobra em volta para a câmera tremer. */
function photo(host: Player, scene: Omit<SceneFrame, "text">, hidePlayer = false): Promise<RgbaImage> {
  const { x, y } = corner(scene.player);
  return composeOverworld(host.world, scene, { originX: x - MARGIN, originY: y - MARGIN, viewW: WIDTH + 2 * MARGIN, viewH: HEIGHT + 2 * MARGIN }, { ...playerArt(host), hidePlayer });
}

/** gSpecialVar_Result do DoOrbEffect: a orbe vermelha em 0 e 2, a azul em 1 e 3, e onde a luz nasce. */
const ORB_X = [104, 136, 120, 120];

/** O mapa e os bonecos de que cada cena precisa. */
export async function filmScene(host: Player, pause: FilmPause): Promise<FilmScene> {
  const { world, state } = host;
  const scene = snapshot(host, "");
  switch (pause.film) {
    case "groudon-kyogre":
    case "rayquaza":
      return { film: pause.film };
    case "orb": {
      const awake = { ...scene, objects: scene.objects.map((object) => ({ ...object, gfx: object.gfx.replace(/_ASLEEP$/, "_FRONT") })) };
      return { film: "orb", blue: pause.orb % 2 === 1, centerX: ORB_X[pause.orb] ?? 120, asleep: await photo(host, scene), awake: await photo(host, awake) };
    }
    case "ceiling":
      return { film: "ceiling", room: await photo(host, scene), crumbles: await image("assets/hoenn/films/crumbles-" + (host.female ? "may" : "brendan") + ".png") };
    case "tower": {
      const who = playerGraphics(host.female) + lookSuffix(host.female, state.look);
      const [falling, turned] = [await sprite(world, who, "down"), await sprite(world, who, "up")];
      return { film: "tower", ground: await photo(host, scene, true), origin: corner(state.player), tower: await image("assets/hoenn/films/tower.png"), fossil: (await sprite(world, "OBJ_EVENT_GFX_FOSSIL", "down"))!, falling: falling!, turned: turned!, player: { x: state.player.x, y: state.player.y } };
    }
    case "porthole": {
      const { map, x, y, west } = tidalPosition(host)!;
      const there = { ...state, map, session: { ...state.session, objects: {}, hidden: [], shown: [] } };
      const origin = corner({ x: west ? x - pause.steps : x, y });
      const sea = await composeOverworld(world, { map, player: { x, y, facing: "down" }, objects: sceneObjects(world, there) }, { originX: origin.x, originY: origin.y, viewW: WIDTH + pause.steps * 16, viewH: HEIGHT }, { female: host.female, hidePlayer: true });
      return { film: "porthole", sea, ship: (await sprite(world, "OBJ_EVENT_GFX_SS_TIDAL", "left"))!, west };
    }
  }
}

interface Clip {
  gif: Buffer;
  png: Buffer;
  durationMs: number;
}

/** O GIF que o importador já fez; sem o arquivo (hoenn-screens films ainda não rodou), a cena é desenhada na hora. */
async function readyClip(film: ReadyFilm): Promise<Clip | undefined> {
  const made = hoennManifest<{ ready?: Partial<Record<ReadyFilm, { durationMs: number }>> }>("films").ready?.[film];
  if (!made) return undefined;
  const file = paths.resolve("assets/hoenn/films/" + film);
  const [gif, png] = await Promise.all([readFile(file + ".gif"), readFile(file + ".png")]).catch(() => []);
  return gif && png ? { gif, png, ...made } : undefined;
}

const isReady = (film: FilmPause["film"]): film is ReadyFilm => (READY_FILMS as readonly string[]).includes(film);

export async function filmClip(host: Player, pause: FilmPause): Promise<Clip> {
  const ready = isReady(pause.film) ? await readyClip(pause.film) : undefined;
  if (ready) return ready;
  const scene = await filmScene(host, pause);
  const large = await renderFilmOffThread(scene, FILM_SCALE);
  const gif = large.length > MAX_GIF_BYTES ? await renderFilmOffThread(scene, 1) : large;
  return { gif, ...(await gifEnding(gif)) };
}

export const filmScreen: EmeraldScreen<"film"> = {
  async view(session, pause): Promise<EmeraldView> {
    const text = FILMS[pause.film];
    const rows = [row(press(session, "Continuar", ["next"], ButtonStyle.Primary))];
    try {
      const { gif, png, durationMs } = await filmClip(session.host, pause);
      return { image: { png: gif, name: "cena.gif", description: text }, still: { png, text: "", delayMs: durationMs + playbackStartDelay(gif.length) }, rows };
    } catch (error) {
      session.container.logger?.warn("Falha ao animar a cena " + pause.film, error);
      return { text, rows };
    }
  },
  async act(session, pause, [verb]) {
    if (verb !== "next") return;
    if (pause.film === "porthole") leavePorthole(session.host, pause.steps);
    await resumeScript(session.host);
  },
};
