import { ButtonStyle } from "discord.js";
import { gameOf } from "../../../db/saves.js";
import { BAG_POCKET_NAMES, renderBagScreen } from "../../bag-render/index.js";
import { itemConstant } from "../../mysteryGift/script.js";
import { pagedSelect, row, selectMenu, type PickOption } from "../../ui/picker.js";
import { componentEmoji } from "../../ui/v2.js";
import { resumeScript } from "../engine.js";
import type { Session } from "../service.js";
import { DECOR_CATEGORIES } from "./decorations.js";
import { renderDecorating } from "./decorScreen.js";
import { offerDecoration, ownDecorations } from "./mauvilleMan.js";
import { press, screenId, type EmeraldScreen } from "./screen.js";

/** As telas em que o jogador entrega ou mostra alguma coisa: o item da Favor Lady, o prêmio da Quiz Lady, o item do aprendiz e a decoração do Trader. */

const POCKETS = ["items", "poke-balls", "tm-hm", "berries"] as const;

/** GetItemImportance: os itens-chave e os HMs não saem da mochila, nem a Enigma Berry. */
const canGive = (item: string, pocket: string) => (POCKETS as readonly string[]).includes(pocket) && !/^hm\d/.test(item) && item !== "enigma-berry";

export async function giftItems({ container, userId }: Session): Promise<{ item: string; name: string; pocket: (typeof POCKETS)[number]; quantity: number; description: string }[]> {
  return Object.entries(await container.bag.get(userId))
    .flatMap(([item, quantity]) => {
      const data = container.gameData.item(item);
      return data && quantity > 0 && canGive(item, data.pocket) ? [{ item, name: data.displayName, pocket: data.pocket as (typeof POCKETS)[number], quantity, id: data.id ?? 0, description: container.text.itemDescription(data) ?? data.shortEffect ?? "" }] : [];
    })
    .sort((a, b) => a.id - b.id);
}

/** O select com as páginas; ◀ e ▶ levam ao primeiro da página (o verbo "go" com a posição). */
function listRows(session: Session, placeholder: string, options: PickOption[], cursor: number) {
  const { menu, page, pages } = pagedSelect(screenId(session, "sel"), placeholder, options, cursor);
  const turn = (to: number, label: string) => press(session, label, ["go", to * 25], ButtonStyle.Secondary, to < 0 || to >= pages);
  return [row(menu), ...(pages > 1 ? [row(turn(page - 1, "◀ Página"), turn(page + 1, "Página ▶"))] : [])];
}

const VERBS = { favor: { ask: "O que você vai dar para ela?", give: "Dar" }, quiz: { ask: "Qual item vai ser o prêmio do seu quiz?", give: "Confirmar" }, apprentice: { ask: "Que item você mostra para o aprendiz?", give: "Mostrar" } };

export const giveItemScreen: EmeraldScreen<"give-item"> = {
  async view(session, pause) {
    const owned = await giftItems(session);
    const pockets = POCKETS.filter((pocket) => owned.some((entry) => entry.pocket === pocket));
    const pocket = pockets.find((name) => name === pause.pocket) ?? pockets[0] ?? "items";
    const items = owned.filter((entry) => entry.pocket === pocket);
    const cursor = Math.max(0, items.findIndex((entry) => entry.item === pause.item));
    const chosen = items[cursor];
    const png = await renderBagScreen({
      versionGroup: gameOf(session.userId),
      gender: session.host.female ? "female" : "male",
      pocket,
      items: items.map((entry) => ({ name: entry.item, displayName: entry.name, quantity: entry.quantity })),
      cursor,
      scroll: Math.max(0, cursor - 3),
      ...(chosen ? { description: chosen.description } : {}),
    });
    const { ask, give } = VERBS[pause.to];
    return {
      text: chosen ? ask : "Você não tem nada que dê para entregar.",
      image: { png, name: "mochila.png", description: "A mochila" },
      rows: [
        ...(pockets.length > 1 ? [row(selectMenu(screenId(session, "pocket"), "Bolso", pockets.map((name) => ({ label: BAG_POCKET_NAMES[name], value: name })), pocket))] : []),
        ...(chosen ? listRows(session, "Escolha o item", items.map((entry) => ({ label: entry.name + " ×" + entry.quantity, value: entry.item, emoji: componentEmoji(session.container.emojis.item(entry.item)) })), cursor) : []),
        row(...(chosen ? [press(session, give + " " + chosen.name, ["ok", chosen.item], ButtonStyle.Success)] : []), press(session, "Cancelar", ["no"])),
      ],
    };
  },
  async act(session, pause, [verb, arg], [picked]) {
    const owned = await giftItems(session);
    if (verb === "pocket") {
      pause.pocket = picked!;
      delete pause.item;
      return;
    }
    if (verb === "sel" || verb === "go") {
      const items = owned.filter((entry) => entry.pocket === (pause.pocket ?? owned[0]?.pocket));
      const item = verb === "sel" ? picked : items[Number(arg)]?.item;
      if (item) pause.item = item;
      return;
    }
    const { host, state } = session;
    const chosen = verb === "ok" ? owned.find((entry) => entry.item === arg) : undefined;
    if (verb === "ok" && !chosen) return { notice: "Esse item não está mais na mochila." };
    if (chosen) {
      // o prêmio do quiz só sai da mochila depois da pergunta pronta (QuizLadyTakePrizeForCustomQuiz)
      if (pause.to === "favor" && !(await host.removeItem(itemConstant(chosen.item), 1))) return { notice: "Esse item não está mais na mochila." };
      state.vars.VAR_ITEM_ID = itemConstant(chosen.item);
    }
    state.vars.VAR_RESULT = chosen ? 1 : 0;
    await resumeScript(host);
  },
};

export const offerDecorScreen: EmeraldScreen<"offer-decor"> = {
  async view(session, pause) {
    const { host, state } = session;
    const owned = ownDecorations(state);
    const cursor = Math.min(pause.index, Math.max(0, owned.length - 1));
    const chosen = owned[cursor];
    const category = DECOR_CATEGORIES.findIndex(({ name }) => name === chosen?.category);
    const png = await renderDecorating(host, { kind: "decor", at: "items", category, index: cursor - owned.findIndex((entry) => entry.category === chosen?.category) });
    return {
      text: "Qual decoração você dá para o TRADER?",
      image: { png, name: "decoracoes.png", description: "As suas decorações" },
      rows: [
        ...listRows(session, "Escolha a decoração", owned.map((entry, index) => ({ label: entry.name, value: String(index), description: entry.category + (entry.used ? " · em uso" : "") })), cursor),
        row(press(session, "Trocar " + (chosen?.name ?? ""), ["ok", cursor], ButtonStyle.Success, !chosen), press(session, "Cancelar", ["no"])),
      ],
    };
  },
  async act({ host }, pause, [verb, arg], [picked]) {
    if (verb === "sel" || verb === "go") {
      pause.index = Number(verb === "sel" ? picked : arg) || 0;
      return;
    }
    offerDecoration(host, verb === "ok" ? Number(arg) : undefined);
    await resumeScript(host);
  },
};
