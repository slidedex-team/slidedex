import { ButtonStyle } from "discord.js";
import { gameOf } from "../../../db/saves.js";
import { renderBagScreen } from "../../bag-render/index.js";
import { componentEmoji } from "../../ui/v2.js";
import { row, selectMenu } from "../../ui/picker.js";
import { resumeScript } from "../engine.js";
import { pagedSelect } from "../../ui/picker.js";
import type { Session } from "../service.js";
import { chooseBerry, wifePhrase } from "./berries.js";
import { berries } from "./berryData.js";
import { press, screenId, wordsModal, type EmeraldScreen } from "./screen.js";

/** As Berries da mochila, na ordem do jogo. */
export async function ownedBerries(session: Session): Promise<{ item: string; name: string; quantity: number; description: string }[]> {
  const { container, userId } = session;
  const bag = await container.bag.get(userId);
  return berries().flatMap(({ item }) => {
    const data = container.gameData.item(item);
    const quantity = bag[item] ?? 0;
    return data && quantity > 0 ? [{ item, name: data.displayName, quantity, description: container.text.itemDescription(data) ?? data.shortEffect ?? "" }] : [];
  });
}

/** O bolso de Berries da mochila do Emerald com o cursor na escolhida. */
export async function berryBag(session: Session, owned: Awaited<ReturnType<typeof ownedBerries>>, cursor: number): Promise<Buffer> {
  return renderBagScreen({
    versionGroup: gameOf(session.userId),
    gender: session.host.female ? "female" : "male",
    pocket: "berries",
    items: owned.map((berry) => ({ name: berry.item, displayName: berry.name, quantity: berry.quantity })),
    cursor,
    scroll: Math.max(0, cursor - 3),
    ...(owned[cursor] ? { description: owned[cursor].description } : {}),
  });
}

/** O select das Berries (com as páginas) para as telas que pedem uma. */
export function berryRows(session: Session, owned: Awaited<ReturnType<typeof ownedBerries>>, cursor: number) {
  const options = owned.map((berry) => ({ label: berry.name + " ×" + berry.quantity, value: berry.item, emoji: componentEmoji(session.container.emojis.item(berry.item)) }));
  const { menu, page, pages } = pagedSelect(screenId(session, "sel"), "Escolha a Berry", options, cursor);
  const turn = (to: number) => press(session, to < page ? "◀ Página" : "Página ▶", ["go", owned[to * 25]?.item ?? ""], ButtonStyle.Secondary, to < 0 || to >= pages);
  return [row(menu), ...(pages > 1 ? [row(turn(page - 1), turn(page + 1))] : [])];
}

export const berryScreen: EmeraldScreen<"berry"> = {
  async view(session, pause) {
    const owned = await ownedBerries(session);
    const cursor = Math.max(0, owned.findIndex((berry) => berry.item === pause.item));
    const chosen = owned[cursor];
    return {
      text: "Qual Berry você quer plantar?",
      image: { png: await berryBag(session, owned, cursor), name: "berries.png", description: "O bolso de Berries" },
      rows: [
        ...(chosen ? berryRows(session, owned, cursor) : []),
        row(...(chosen ? [press(session, "Plantar " + chosen.name, ["ok", chosen.item], ButtonStyle.Success)] : []), press(session, "Não plantar", ["no"])),
      ],
    };
  },
  async act(session, pause, [verb, item], [picked]) {
    if (verb === "sel" || verb === "go") {
      pause.item = verb === "sel" ? picked! : item!;
      return;
    }
    const owned = verb === "ok" && item && (await ownedBerries(session)).some((berry) => berry.item === item);
    if (verb === "ok" && !owned) return { notice: "Essa Berry não está mais na mochila." };
    chooseBerry(session.state, owned ? item : undefined);
    await resumeScript(session.host);
  },
};

/** gText_CombineTwoWordsOrPhrases2 e gText_ToTeachHerAGoodSaying: a frase de duas palavras para a mulher do Berry Master. */
export const sayingScreen: EmeraldScreen<"saying"> = {
  async view(session) {
    return {
      text: "💬 **Frase:** combine duas palavras para ensinar um bom ditado a ela.",
      rows: [row(press(session, "Escrever a frase", ["write"], ButtonStyle.Primary), press(session, "Desistir", ["no"]))],
    };
  },
  async act(session, _pause, [verb], words) {
    if (verb === "write") return { modal: wordsModal(session, "Um bom ditado", ["1ª palavra", "2ª palavra"]) };
    const phrase = words.map((word) => word.trim()).filter(Boolean);
    const { vars } = session.state;
    if (verb === "words" && phrase.length < 2) return { notice: "Combine duas palavras." };
    vars.VAR_RESULT = verb === "words" ? 1 : 0;
    vars.VAR_0x8004 = verb === "words" ? wifePhrase(phrase) : 0;
    await resumeScript(session.host);
  },
};
