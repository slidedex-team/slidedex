import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { BagRepository } from "../../db/repositories/BagRepository.js";
import { PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { EmojiRegistry } from "../emojis/EmojiRegistry.js";
import { GameData } from "../gamedata/GameData.js";
import { Translations } from "../i18n/Translations.js";
import { decideMove, partyPicker, useItemFromBag } from "../items/itemFlow.js";
import { SpriteRepository } from "../sprites/SpriteRepository.js";
import { bagCard, heldBagCard } from "./presentBag.js";
import { partyCard } from "./presentParty.js";
import { TrainerService } from "./TrainerService.js";

const data = await GameData.load();
const translations = await Translations.load();
const sprites = await SpriteRepository.load();

type Raw = { type: number; custom_id?: string; label?: string; placeholder?: string; disabled?: boolean; options?: { value: string; label: string; default?: boolean; description?: string }[]; components?: Raw[] };
/** Todos os botões e selects da mensagem, na ordem. */
function controls(payload: { components: unknown[] }): Raw[] {
  const out: Raw[] = [];
  const walk = (node: Raw) => {
    if (node.type === 2 || node.type === 3) out.push(node);
    for (const child of node.components ?? []) walk(child);
  };
  for (const component of payload.components) walk((component as { toJSON(): Raw }).toJSON());
  return out;
}

async function setup() {
  const db = await openDatabase("file::memory:");
  const trainers = new TrainerRepository(db);
  const pokemon = new PokemonRepository(db);
  const bag = new BagRepository(db);
  const game = new TrainerService(data, trainers, pokemon, bag);
  const container = { gameData: data, text: translations, sprites, trainers, pokemon, bag, game, emojis: new EmojiRegistry(), guildSettings: { get: async () => ({ region: "kanto" }) }, config: { discord: { prefix: "." } } } as unknown as Container;
  await game.register("u1", { trainerId: 1, secretId: 2 }, { gender: "female", clockOffset: 0 });
  const mon = (species: number) => createPokemon(data, { species, level: 10, versionGroup: "firered-leafgreen", otId: 1 });
  await game.addPokemon("u1", mon(4), null);
  await game.addPokemon("u1", mon(16), null);
  return container;
}

test("Mochila no Discord: bolso e item nos selects, a descrição antes, e só então Usar ou Dar (sem setas, B nem Cancelar)", async () => {
  const container = await setup();
  await container.bag.add("u1", "potion", 4);
  await container.bag.add("u1", "antidote", 1);
  await container.bag.add("u1", "poke-ball", 5);
  const opened = controls(await bagCard(container, "u1", "Leaf", "g", "items"));
  assert.ok(!opened.some((control) => /^[▲▼◀▶]$/.test(control.label ?? "") || /Cancelar|Fechar/.test(control.label ?? "")), "nem setas nem Cancelar/Fechar");
  const pocket = opened.find((control) => control.custom_id === "bagcat:u1")!;
  assert.deepEqual(pocket.options!.map((option) => option.label), ["Itens", "Itens-chave", "Poké Balls", "TM Case", "Berry Pouch"]);
  assert.equal(pocket.options!.find((option) => option.default)?.value, "items");
  const items = opened.find((control) => control.custom_id === "bagitem:u1:items")!;
  assert.deepEqual(items.options!.map((option) => option.label), ["Potion ×4", "Antidote ×1"]);
  assert.equal(items.options!.find((option) => option.default)?.label, "Potion ×4", "o primeiro já vem escolhido");
  assert.ok(items.options![0]!.description, "a descrição aparece no menu");
  assert.ok(opened.some((control) => control.custom_id === "baguse:u1:potion" && control.label === "Usar Potion"));
  assert.ok(opened.some((control) => control.custom_id === "baggive:u1:potion"));
  // escolher o Antidote no menu muda o botão
  const second = controls(await bagCard(container, "u1", "Leaf", "g", "items", 1));
  assert.ok(second.some((control) => control.custom_id === "baguse:u1:antidote"));
  // voltar da tela de usar com o cursor no item (pelo nome)
  assert.equal(controls(await bagCard(container, "u1", "Leaf", "g", "items", "antidote")).find((control) => control.custom_id === "bagitem:u1:items")!.options!.find((option) => option.default)?.value, "1");
  // Poké Ball não se usa fora da batalha: só Dar
  const balls = controls(await bagCard(container, "u1", "Leaf", "g", "poke-balls"));
  assert.ok(!balls.some((control) => control.custom_id?.startsWith("baguse:")));
  // bolso vazio: só o select do bolso
  assert.deepEqual(controls(await bagCard(container, "u1", "Leaf", "g", "key-items")).map((control) => control.custom_id), ["bagcat:u1"]);
});

test("Mochila no Discord: mais de 25 itens no bolso ganham as páginas", async () => {
  const container = await setup();
  const many = data.allItems.filter((item) => item.pocket === "items").slice(0, 30);
  for (const item of many) await container.bag.add("u1", item.name, 1);
  const first = controls(await bagCard(container, "u1", "Leaf", "g", "items"));
  const menu = first.find((control) => control.custom_id === "bagitem:u1:items")!;
  assert.equal(menu.options!.length, 25);
  assert.match(menu.placeholder!, /página 1\/2/);
  const [back, next] = first.filter((control) => /^bag:u1:items:/.test(control.custom_id ?? ""));
  assert.equal(back!.disabled, true);
  assert.equal(next!.custom_id, "bag:u1:items:25:Próxima página ▶");
  const second = controls(await bagCard(container, "u1", "Leaf", "g", "items", 25));
  assert.equal(second.find((control) => control.custom_id === "bagitem:u1:items")!.options!.length, many.length - 25);
  assert.equal(second.find((control) => control.custom_id === "bagitem:u1:items")!.options!.find((option) => option.default)?.value, "25");
});

test("Equipe (.pokemon), usar item e dar item: o Pokémon no select e a ação no botão, sem ▲▼ nem Cancelar", async () => {
  const container = await setup();
  await container.bag.add("u1", "potion", 1);
  const party = controls(await partyCard(container, "u1", "Leaf", "g", 1));
  assert.ok(!party.some((control) => /^[▲▼]$/.test(control.label ?? "") || control.label === "Cancelar"));
  const select = party.find((control) => control.custom_id === "party:u1")!;
  assert.equal(select.options!.find((option) => option.default)?.value, "1", "o select marca quem está escolhido");
  assert.ok(party.some((control) => /^Resumo de /.test(control.label ?? "")));
  assert.ok(party.some((control) => control.label === "Item"));

  const use = controls(await partyPicker(container, "u1", "potion", 1));
  assert.ok(!use.some((control) => control.label === "Cancelar" || /^[▲▼]$/.test(control.label ?? "")));
  assert.equal(use.find((control) => control.custom_id === "usecur:u1:potion")!.options!.find((option) => option.default)?.value, "1", "escolher só move o cursor");
  assert.ok(use.some((control) => control.custom_id === "use:u1:potion:1"));
  assert.ok(use.some((control) => control.custom_id === "bag:u1:items:potion:voltar"), "volta para a mochila com o cursor no item");
  const about = translations.itemDescription(data.item("potion")!)!;
  assert.ok(JSON.stringify((await partyPicker(container, "u1", "potion", 1)).components).includes(about.slice(0, 20)), "a descrição em português: " + about);

  const give = controls(await partyCard(container, "u1", "Leaf", "g", 0, { give: { item: "potion" } }));
  assert.ok(give.some((control) => control.custom_id === "baggive:u1:potion:nav"));
  assert.ok(!give.some((control) => control.label === "Cancelar"));

  const [owned] = await container.game.party("u1");
  const held = controls(await heldBagCard(container, owned!, "g"));
  assert.ok(held.some((control) => control.custom_id === "held:u1:" + owned!.id + ":cat"));
  assert.ok(held.some((control) => control.custom_id === "held:u1:" + owned!.id + ":pick:items"));
  assert.ok(!held.some((control) => /^[▲▼◀▶]$/.test(control.label ?? "")));
});

test("TM Case: Usar na TM/HM, o Pokémon no select com APTO!/NÃO APTO! e Ensinar; a HM fica e a TM sai quando o golpe é aprendido", async () => {
  const container = await setup();
  Object.assign(container, { battles: { get: async () => undefined, delete: async () => undefined } });
  await container.bag.add("u1", "hm01", 1);
  await container.bag.add("u1", "tm01", 1);
  const tms = controls(await bagCard(container, "u1", "Leaf", "g", "tm-hm"));
  const use = tms.find((control) => control.custom_id === "baguse:u1:hm01");
  assert.ok(use, "o botão Usar aparece na HM");
  assert.match(use!.label!, /Cut/);

  const picker = controls(await partyPicker(container, "u1", "hm01", 1));
  const select = picker.find((control) => control.custom_id === "usecur:u1:hm01")!;
  assert.deepEqual(select.options!.map((option) => option.description), ["APTO!", "NÃO APTO!"], "Charmander aprende Cut, Pidgey não");
  const pidgey = picker.find((control) => control.custom_id === "use:u1:hm01:1")!;
  assert.equal(pidgey.disabled, true);
  assert.match(pidgey.label!, /^Ensinar a /);

  const taught = JSON.stringify((await useItemFromBag(container, "u1", "hm01", 0)).components);
  assert.match(taught, /aprendeu \*\*Cut\*\*/);
  const [charmander] = await container.game.party("u1");
  assert.ok(charmander!.data.moves.some((slot) => slot.move === "cut"));
  assert.equal((await container.bag.get("u1"))["hm01"], 1, "a HM não se gasta");
  assert.match(JSON.stringify((await useItemFromBag(container, "u1", "hm01", 0)).components), /já conhece/);

  // com 4 golpes pergunta qual esquecer; a TM só sai quando aprende
  while ((await container.game.party("u1"))[0]!.data.moves.length < 4) {
    const owned = (await container.game.party("u1"))[0]!;
    await container.pokemon.update(owned.id, { ...owned.data, moves: [...owned.data.moves, { move: "leer", pp: 30, ppUps: 0 }] });
  }
  const ask = JSON.stringify((await useItemFromBag(container, "u1", "tm01", 0)).components);
  assert.match(ask, /já conhece quatro golpes/);
  assert.equal((await container.bag.get("u1"))["tm01"], 1);
  await decideMove(container, "u1", charmander!.id, 0);
  assert.ok((await container.game.party("u1"))[0]!.data.moves.some((slot) => slot.move === "focus-punch"));
  assert.ok(!(await container.bag.get("u1"))["tm01"], "a TM foi usada");
});

test("mochila: Jogar fora pergunta quantos, confirma com Sim/Não e não existe para itens-chave nem TMs (Task_ItemMenuAction_Toss)", async () => {
  const container = await setup();
  const { BattleRepository } = await import("../../db/repositories/BattleRepository.js");
  const { openDatabase: open } = await import("../../db/client.js");
  (container as unknown as { battles: unknown }).battles = new BattleRepository(await open("file::memory:"));
  const { bagTossButton } = await import("../../commands/bag/bag.js");
  await container.bag.add("u1", "potion", 12);
  await container.bag.add("u1", "bicycle", 1);
  await container.bag.add("u1", "tm39", 1);
  const has = (payload: { components: unknown[] }, id: string) => controls(payload).some((control) => control.custom_id === id);
  assert.ok(has(await bagCard(container, "u1", "Leaf", "g", "items", "potion"), "bagtoss:u1:potion"));
  assert.ok(!has(await bagCard(container, "u1", "Leaf", "g", "key-items", "bicycle"), "bagtoss:u1:bicycle"), "itens-chave não têm TOSS");
  assert.ok(!has(await bagCard(container, "u1", "Leaf", "g", "tm-hm", "tm39"), "bagtoss:u1:tm39"), "a TM Case não tem TOSS (tm_case.c:221)");
  const edits: { components: unknown[] }[] = [];
  const click = (...args: string[]) =>
    bagTossButton.execute(
      { user: { id: "u1", username: "Leaf" }, guildId: "g", async deferUpdate() {}, async editReply(payload: { components: unknown[] }) { edits.push(payload); } } as never,
      ["u1", ...args],
      container,
    );
  await click("potion");
  const ask = JSON.stringify(edits.at(-1)!.components.map((component) => (component as { toJSON(): unknown }).toJSON()));
  assert.match(ask, /Jogar fora quantos .*Potion.*Você tem ×12/);
  assert.ok(has(edits.at(-1)!, "bagtoss:u1:potion:q:5") && has(edits.at(-1)!, "bagtoss:u1:potion:q:12") && has(edits.at(-1)!, "bagtoss:u1:potion:ask:12"));
  for (const row of JSON.parse(ask)[0].components.filter((component: { type: number }) => component.type === 1)) assert.ok(row.components.length <= 5, "o Discord recusa mais de 5 botões na linha");
  await click("potion", "q", "5");
  assert.match(JSON.stringify(edits.at(-1)!.components.map((component) => (component as { toJSON(): unknown }).toJSON())), /Jogar fora 5 deste item\?/);
  assert.ok(has(edits.at(-1)!, "bagtoss:u1:potion:yes:5") && has(edits.at(-1)!, "bagtoss:u1:potion:no"));
  await click("potion", "no");
  assert.equal((await container.bag.get("u1")).potion, 12, "Não: nada sai");
  await click("potion", "yes", "5");
  assert.match(JSON.stringify(edits.at(-1)!.components.map((component) => (component as { toJSON(): unknown }).toJSON())), /Você jogou fora 5× .*Potion/);
  assert.equal((await container.bag.get("u1")).potion, 7);
  await click("potion", "yes", "8");
  assert.equal((await container.bag.get("u1")).potion, 7, "mais do que tem não sai");
  await click("bicycle", "yes", "1");
  assert.equal((await container.bag.get("u1")).bicycle, 1, "item-chave não sai nem pelo botão direto");
});
