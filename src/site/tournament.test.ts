import assert from "node:assert/strict";
import { test } from "node:test";
import { loadCatalog } from "./catalog.js";
import { feedEntry, feedVisible, parseTournaments } from "./feed.js";
import type { PlayerStore } from "./players.js";
import { tournamentView } from "./tournament.js";

const A = "100000000000000001";
const B = "100000000000000002";
const G = "900000000000000001";

test("torneio no site: a chave que chega do bot é conferida (só quem está inscrito entra nas partidas)", () => {
  const [tournament] = parseTournaments({
    torneios: [
      { id: "t1", guildId: G, servidor: "Clube", status: "andamento", closesAt: 1, deadline: 2, players: [A, B, "x"], rounds: [[{ a: A, b: B, winner: B, ready: [A, "999999999999999999"] }, { a: "999999999999999999", b: A, ready: [] }]], nomes: { [A]: "Ana", [B]: "Bia" }, champion: B, runnerUp: A, channelId: "segredo" },
      { id: "t2", guildId: "abc", status: "fim", closesAt: 1, players: [] },
    ],
  });
  assert.ok(tournament);
  assert.equal(parseTournaments({ torneios: [{ id: "t2", guildId: "abc", status: "fim", closesAt: 1 }] }).length, 0, "servidor inválido");
  assert.deepEqual(tournament.players, [A, B]);
  assert.deepEqual(tournament.rounds, [[{ a: A, b: B, winner: B, ready: [A] }]]);
  assert.deepEqual(tournament.nomes, { [A]: "Ana", [B]: "Bia" });
  assert.equal("channelId" in tournament, false);
  const view = tournamentView({ get: (id: string) => (id === A ? { userId: A, name: "AnaJoga", female: true, state: {} } : undefined) } as unknown as PlayerStore, tournament, (id) => (id === A ? "chave-a" : "chave-b"));
  assert.deepEqual(view.jogadores["chave-a"], { nome: "Ana", menina: true, perfil: "AnaJoga" });
  assert.deepEqual(view.jogadores["chave-b"], { nome: "Bia", menina: false });
  assert.deepEqual([view.players, view.rounds, view.champion, view.runnerUp], [["chave-a", "chave-b"], [[{ a: "chave-a", b: "chave-b", winner: "chave-b", ready: ["chave-a"] }]], "chave-b", "chave-a"]);
  assert.doesNotMatch(JSON.stringify(view), new RegExp([A, B, G].join("|")), "o ID do Discord e o do servidor não chegam ao navegador");
});

test("torneio no site: o aviso é só de quem é do servidor e leva para a chave", async () => {
  const catalog = await loadCatalog();
  const record = { id: "e1", at: 1, tipo: "torneio" as const, guildId: G, estado: "rodada" as const, rodada: "Semifinal" };
  assert.equal(feedVisible(record, new Set([G])), true);
  assert.equal(feedVisible(record, new Set(["1"])), false);
  const entry = feedEntry(catalog, record, () => undefined);
  assert.match(entry.texto, /Semifinal/);
  assert.deepEqual(entry.alerta, { aviso: "🏆 Começou a Semifinal do torneio! Veja a sua partida na chave.", link: "/torneio", botao: "Ver a chave" });
  const end = feedEntry(catalog, { ...record, estado: "fim", userId: A }, (id) => (id === A ? "Ana" : undefined));
  assert.match(end.alerta!.aviso, /Ana é o campeão/);
});
