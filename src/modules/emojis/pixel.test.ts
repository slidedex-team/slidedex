import assert from "node:assert/strict";
import { test } from "node:test";
import { emojisIn, installPixelEmojis, needsPixelArt, pixelEmojiName, pixelPayload, pixelRoute, pixelText, stripEmoji } from "./pixel.js";

const resolve = (emoji: string) => "<:" + pixelEmojiName(emoji) + ":1" + "0".repeat(17) + ">";
const pixel = (name: string) => "<:" + name + ":1" + "0".repeat(17) + ">";

test("emoji em pixel: o nome de cada um (os do jogo usam o app emoji do jogo, os parecidos o mesmo desenho)", () => {
  assert.equal(pixelEmojiName("⚠️"), "e_26a0");
  assert.equal(pixelEmojiName("⚠"), "e_26a0", "com ou sem o seletor de variação");
  assert.equal(pixelEmojiName("👩‍⚕️"), "e_1f469_200d_2695");
  assert.equal(pixelEmojiName("🗺️"), "i_town_map");
  assert.equal(pixelEmojiName("🏥"), "place_pokecenter");
  assert.deepEqual(["✉️", "🍬", "🔬", "🐦"].map(pixelEmojiName), ["i_orange_mail", "i_pokeblock_case", "place_lab", "p_85"], "a carta, o Pokéblock, o laboratório e o Dodrio");
  assert.equal(pixelEmojiName("☠️"), "s_psn");
  assert.equal(pixelEmojiName("✖️"), "e_274c");
  assert.equal(pixelEmojiName("✔"), "e_2705");
  assert.equal(needsPixelArt("🗺️"), false);
  assert.equal(needsPixelArt("⚔️"), true);
  assert.deepEqual(emojisIn("⚔️ Batalha ⚔ e 🏆, © 2004"), ["⚔", "🏆"]);
});

test("emoji em pixel: o texto troca fora do código; sem o desenho, fica o de antes", () => {
  assert.equal(pixelText("⚠️ Cuidado com o ☠️ e o Nidoran♀", resolve), pixel("e_26a0") + " Cuidado com o " + pixel("s_psn") + " e o Nidoran" + pixel("e_2640"));
  assert.equal(pixelText("Use \x60🎒 .mochila\x60 ✅", resolve), "Use \x60🎒 .mochila\x60 " + pixel("e_2705"), "dentro de código o app emoji não aparece");
  assert.equal(pixelText("🏆 Campeão", () => undefined), "🏆 Campeão");
  assert.equal(pixelText("© Nintendo", resolve), "© Nintendo");
  assert.equal(pixelText("◎: É supereficaz! △: Não é muito eficaz ✕: Não tem efeito. Use o ✚", resolve), "◎: É supereficaz! △: Não é muito eficaz ✕: Não tem efeito. Use o ✚", "os símbolos do texto do jogo ficam como texto");
  assert.equal(stripEmoji("🎮 Jogo de Ash"), "Jogo de Ash");
  assert.equal(stripEmoji("Nidoran♂ 🔥"), "Nidoran♂");
  assert.equal(stripEmoji("🎮"), "🎮", "um rótulo que é só o emoji não fica vazio");
});

test("emoji em pixel: a mensagem do V2 (texto, botões, menus) e a janela do modal", () => {
  const body = {
    flags: 32768,
    components: [
      {
        type: 17,
        components: [
          { type: 10, content: "### 🏆 Torneio" },
          { type: 9, components: [{ type: 10, content: "✨ Shiny" }], accessory: { type: 2, style: 2, label: "🎒 Mochila", custom_id: "a" } },
          { type: 1, components: [{ type: 2, style: 1, label: "Lutar", custom_id: "b", emoji: { name: "⚔️" } }, { type: 2, style: 5, label: "Pokédex", url: "https://x", emoji: { id: "9", name: "p_1" } }] },
          { type: 1, components: [{ type: 3, custom_id: "c", placeholder: "🧭 Escolha o lugar…", options: [{ label: "🏥 Centro", value: "pc", description: "Curar 💖" }, { label: "Rota", value: "r", emoji: { name: "🌿" } }] }] },
        ],
      },
    ],
  };
  const out = pixelPayload(body, "/channels/1/messages", resolve) as typeof body & Record<string, any>;
  const container = out.components[0] as any;
  assert.equal(container.components[0].content, "### " + pixel("e_1f3c6") + " Torneio");
  assert.equal(container.components[1].components[0].content, pixel("e_2728") + " Shiny");
  assert.deepEqual([container.components[1].accessory.label, container.components[1].accessory.emoji], ["Mochila", { id: "1" + "0".repeat(17), name: "e_1f392", animated: false }]);
  assert.deepEqual(container.components[2].components[0].emoji, { id: "1" + "0".repeat(17), name: "e_2694", animated: false });
  assert.deepEqual(container.components[2].components[1].emoji, { id: "9", name: "p_1" }, "app emoji que já veio fica");
  const select = container.components[3].components[0];
  assert.equal(select.placeholder, "Escolha o lugar…");
  assert.deepEqual([select.options[0].label, select.options[0].emoji.name, select.options[0].description], ["Centro", "place_pokecenter", "Curar"]);
  assert.equal(select.options[1].emoji.name, "e_1f33f");
  const next = (pixelPayload({ components: [{ type: 1, components: [{ type: 2, style: 2, label: "Próxima página ▶", custom_id: "n" }] }] }, "/channels/1/messages", resolve) as any).components[0].components[0];
  assert.deepEqual([next.label, next.emoji?.name], ["Próxima página", "e_25b6"], "o emoji do fim do botão também vai para o lugar do emoji");
  assert.equal((body.components[0]!.components[0] as any).content, "### 🏆 Torneio", "o original não muda");

  const modal = pixelPayload({ type: 9, data: { title: "✏️ Apelido", custom_id: "m", components: [{ type: 18, label: "💬 Nome", component: { type: 4, custom_id: "n", style: 1, placeholder: "✨ até 10 letras" } }] } }, "/interactions/1/abc/callback", resolve) as any;
  assert.equal(modal.data.title, "Apelido");
  assert.equal(modal.data.components[0].label, "Nome");
  assert.equal(modal.data.components[0].component.placeholder, "até 10 letras");
  const reply = pixelPayload({ type: 4, data: { content: "✅ Pronto" } }, "/interactions/1/abc/callback", resolve) as any;
  assert.equal(reply.data.content, pixel("e_2705") + " Pronto");
  assert.equal((pixelPayload({ name: "🎮 Jogo de Ash" }, "/channels/1/threads", resolve) as any).name, "Jogo de Ash");
  const command = { name: "jogar", description: "🎮 Jogar" };
  assert.equal(pixelPayload(command, "/applications/1/commands", resolve), command, "comandos e app emojis não passam pela troca");
});

test("emoji em pixel: sem passar do limite do Discord (com app emoji o texto cresce)", () => {
  const long = "⚔️".repeat(900);
  assert.equal((pixelPayload({ content: long }, "/channels/1/messages", resolve) as any).content, long, "a mensagem que passaria dos 2000 fica como era");
  const text = { flags: 32768, components: [{ type: 10, content: "🏆".repeat(1500) }, { type: 1, components: [{ type: 2, label: "Ok", custom_id: "x", emoji: { name: "✅" } }] }] };
  const out = pixelPayload(text, "/channels/1/messages", resolve) as any;
  assert.equal(out.components[0].content, "🏆".repeat(1500));
  assert.equal(out.components[1].components[0].emoji.name, "e_2705", "os botões continuam em pixel");
});

test("emoji em pixel: a troca fica no REST, em todo pedido com corpo", async () => {
  const sent: unknown[] = [];
  const rest = { queueRequest: async (request: { fullRoute: string; body?: unknown }) => sent.push(request.body) };
  installPixelEmojis(rest as never, resolve);
  await (rest as any).queueRequest({ fullRoute: "/channels/1/messages", method: "POST", body: { content: "🎉 Oi" } });
  await (rest as any).queueRequest({ fullRoute: "/gateway/bot", method: "GET" });
  assert.deepEqual(sent, [{ content: pixel("e_1f389") + " Oi" }, undefined]);
  // as reações também: o 📋 da missão vira o app emoji (nome:id no endereço)
  assert.equal(pixelRoute("/channels/1/messages/2/reactions/" + encodeURIComponent("📋") + "/@me", resolve), "/channels/1/messages/2/reactions/" + encodeURIComponent("e_1f4cb:1" + "0".repeat(17)) + "/@me");
  assert.equal(pixelRoute("/channels/1/messages/2/reactions/" + encodeURIComponent("📋") + "/@me", () => undefined), "/channels/1/messages/2/reactions/" + encodeURIComponent("📋") + "/@me");
});
