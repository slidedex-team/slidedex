import { ContainerBuilder } from "discord.js";
import { attachment, COLORS, gallery, text, v2, type V2Payload } from "../../ui/v2.js";
import type { Session } from "../service.js";
import type { ScriptPause } from "../state.js";
import { berryScreen, sayingScreen } from "./berryScreens.js";
import { registryScreen } from "./registryScreen.js";
import { rouletteScreen } from "./rouletteScreen.js";
import { slotsScreen } from "./slotsScreen.js";
import { wallMapScreen } from "./wallMapScreen.js";
import { wordsScreen } from "./easyChatScreen.js";
import { hillRecordsScreen } from "./hillRecordsScreen.js";
import { waldaScreen } from "./waldaScreen.js";
import { pokenavScreen } from "./pokenavScreen.js";
import { giveItemScreen, offerDecorScreen } from "./giveScreens.js";
import { contestResultsScreen, contestScreen, paintingScreen } from "./contestScreens.js";
import { blenderScreen, caseScreen } from "./pokeblockScreens.js";
import { frontierScreen } from "./frontierScreens.js";
import { filmScreen } from "./filmScreen.js";
import type { EmeraldAnswer, EmeraldScreen } from "./screen.js";

const SCREENS: { [K in ScriptPause["kind"]]?: EmeraldScreen<K> } = {
  berry: berryScreen,
  saying: sayingScreen,
  frontier: frontierScreen,
  blender: blenderScreen,
  registry: registryScreen,
  words: wordsScreen,
  walda: waldaScreen,
  "hill-records": hillRecordsScreen,
  pokenav: pokenavScreen,
  "give-item": giveItemScreen,
  "offer-decor": offerDecorScreen,
  pokeblocks: caseScreen,
  contest: contestScreen,
  "contest-results": contestResultsScreen,
  painting: paintingScreen,
  roulette: rouletteScreen,
  "mauville-slots": slotsScreen,
  "wall-map": wallMapScreen,
  film: filmScreen,
};

const screenOf = (pause: ScriptPause | undefined) => (pause ? (SCREENS[pause.kind] as EmeraldScreen<ScriptPause["kind"]> | undefined) : undefined);

/** A tela da pausa, se ela é de um destes sistemas. */
export async function emeraldScreen(session: Session, header: string, notice?: string): Promise<V2Payload | undefined> {
  const pause = session.state.script?.pause;
  const screen = screenOf(pause);
  if (!pause || !screen) return undefined;
  const view = await screen.view(session, pause);
  const build = (body: string | undefined, png: Buffer | undefined, name: string) => {
    const card = new ContainerBuilder().setAccentColor(COLORS.brand).addTextDisplayComponents(text(header, body));
    const image = png && attachment(png, name);
    if (image) card.addMediaGalleryComponents(gallery({ url: image.url, description: view.image!.description }));
    if (notice) card.addTextDisplayComponents(text(notice));
    if (view.rows.length) card.addActionRowComponents(...view.rows);
    return v2(card, image ? [image.file] : []);
  };
  const { image, still } = view;
  if (image && still) session.still = { payload: build(still.text, still.png, still.name ?? image.name.replace(/\.gif$/, ".png")), delayMs: still.delayMs };
  return build(view.text, image?.png, image?.name ?? "");
}

/** O clique (ou a janela respondida) da tela. */
export async function emeraldAct(session: Session, args: string[], values: string[]): Promise<EmeraldAnswer> {
  const pause = session.state.script?.pause;
  const screen = session.state.frames.length ? undefined : screenOf(pause);
  return (pause && screen && (await screen.act(session, pause, args, values))) || {};
}
