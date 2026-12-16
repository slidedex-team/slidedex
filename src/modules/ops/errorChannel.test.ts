import assert from "node:assert/strict";
import { test } from "node:test";
import { describeMeta, errorBatch } from "./errorChannel.js";

test("canal de erros: junta o lote, conta as repetidas e cabe numa mensagem", () => {
  assert.equal(errorBatch([]), undefined);
  const error = new Error("deu ruim");
  const detail = describeMeta([error]);
  assert.match(detail, /deu ruim/);
  const text = errorBatch([
    { level: "warn", line: "[slidedex] Falha na conversa", detail: "" },
    { level: "warn", line: "[slidedex] Falha na conversa", detail: "" },
    { level: "error", line: "[slidedex] Erro em .jogar", detail },
  ])!;
  assert.ok(text.startsWith("```") && text.endsWith("```"));
  assert.match(text, /\(×2\) 🟠 \[slidedex\] Falha na conversa/);
  assert.match(text, /🔴 \[slidedex\] Erro em \.jogar\nError: deu ruim/);
  const many = errorBatch(Array.from({ length: 200 }, (_, index) => ({ level: "error" as const, line: "erro número " + index + " ".repeat(40), detail: "" })))!;
  assert.ok(many.length <= 2000, "cabe no limite do Discord");
  assert.match(many, /e mais \d+ linha/);
});
