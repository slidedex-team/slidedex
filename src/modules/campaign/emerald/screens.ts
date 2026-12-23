import { ContainerBuilder } from "discord.js";
import { attachment, COLORS, gallery, text, v2, type V2Payload } from "../../ui/v2.js";
import type { Session } from "../service.js";
import type { ScriptPause } from "../state.js";
import { berryScreen, sayingScreen } from "./berryScreens.js";
import { registryScreen } from "./registryScreen.js";
import { blenderScreen } from "./pokeblockScreens.js";
import { wordsScreen } from "./easyChatScreen.js";
import { pokenavScreen } from "./pokenavScreen.js";
import { giveItemScreen, offerDecorScreen } from "./giveScreens.js";
import type { EmeraldAnswer, EmeraldScreen } from "./screen.js";

const SCREENS: { [K in ScriptPause["kind"]]?: EmeraldScreen<K> } = {
  berry: berryScreen,
  saying: sayingScreen,
  blender: blenderScreen,
  registry: registryScreen,
  words: wordsScreen,
  pokenav: pokenavScreen,
  "give-item": giveItemScreen,
  "offer-decor": offerDecorScreen,
};

const screenOf = (pause: ScriptPause | undefined) => (pause ? (SCREENS[pause.kind] as EmeraldScreen<ScriptPause["kind"]> | undefined) : undefined);

/** A tela da pausa, se ela é de um destes sistemas. */
export async function emeraldScreen(session: Session, header: string, notice?: string): Promise<V2Payload | undefined> {
  const pause = session.state.script?.pause;
  const screen = screenOf(pause);
  if (!pause || !screen) return undefined;
  const view = await screen.view(session, pause);
  const card = new ContainerBuilder().setAccentColor(COLORS.brand).addTextDisplayComponents(text(header, view.text));
  const image = view.image && attachment(view.image.png, view.image.name);
  if (image) card.addMediaGalleryComponents(gallery({ url: image.url, description: view.image!.description }));
  if (notice) card.addTextDisplayComponents(text(notice));
  if (view.rows.length) card.addActionRowComponents(...view.rows);
  return v2(card, image ? [image.file] : []);
}

/** O clique (ou a janela respondida) da tela. */
export async function emeraldAct(session: Session, args: string[], values: string[]): Promise<EmeraldAnswer> {
  const pause = session.state.script?.pause;
  const screen = session.state.frames.length ? undefined : screenOf(pause);
  return (pause && screen && (await screen.act(session, pause, args, values))) || {};
}
