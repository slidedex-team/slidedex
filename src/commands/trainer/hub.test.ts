import assert from "node:assert/strict";
import { test } from "node:test";
import { ContainerBuilder } from "discord.js";
import { addHeading, HUBS, hubOf, withTabs } from "../../modules/ui/hub.js";
import { v2 } from "../../modules/ui/v2.js";
import { buildButtons } from "../index.js";

const json = (payload: { components: unknown[] }) => JSON.stringify(payload.components.map((component) => (component as { toJSON(): unknown }).toJSON()));

test("abas: Servidor e Treinador, com a aberta em destaque e o Como funciona no topo", () => {
  assert.equal(hubOf("temporada"), "servidor");
  assert.equal(hubOf("missoes"), "treinador");
  assert.equal(hubOf("xyz"), undefined);
  for (const tabs of Object.values(HUBS)) assert.ok(tabs.length <= 5, "cabe numa fileira de botões");
  const card = addHeading(new ContainerBuilder(), "🏆 Temporada", "O ranking do mês.", "temporada");
  const body = json(withTabs(v2(card), "123", "temporada"));
  for (const tab of HUBS.servidor) assert.ok(body.includes('"custom_id":"hub:123:' + tab.id + '"'), tab.id);
  assert.match(body, /"style":1,"label":"Temporada"|"label":"Temporada"[^}]*"style":1/);
  assert.ok(body.includes('"custom_id":"info:temporada"') && body.includes("Como funciona"));
  assert.ok(!json(withTabs(v2(addHeading(new ContainerBuilder(), "🧭 Agora")), "1", "agora")).includes("info:"), "sem regras, sem botão");
  const prefixes = new Set(buildButtons().map((handler) => handler.prefix));
  assert.ok(prefixes.has("hub") && prefixes.has("info"), "os botões estão ligados");
});
