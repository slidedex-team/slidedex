import assert from "node:assert/strict";
import { test } from "node:test";
import { foldOptions, foldPage, PICK_PAGE, type PickOption } from "./picker.js";

const list = (count: number): PickOption[] => Array.from({ length: count }, (_, index) => ({ label: "Lugar " + index, value: "o:" + index }));

test("select: até 25 opções a lista fica como está", () => {
  const options = list(PICK_PAGE);
  assert.equal(foldOptions(options), options);
  assert.equal(foldPage("o:3"), undefined);
  assert.equal(foldPage(undefined), undefined);
});

for (const count of [26, 28, 48, 49, 100]) {
  test("select: com " + count + " opções, o Ver mais leva a todas elas e volta ao começo", () => {
    const options = list(count);
    const seen: string[] = [];
    let page = 0;
    for (let turns = 0; turns < 20; turns++) {
      const shown = foldOptions(options, page);
      assert.ok(shown.length <= PICK_PAGE, "cabe num select");
      seen.push(...shown.slice(0, -1).map((option) => option.value));
      page = foldPage(shown.at(-1)!.value)!;
      assert.notEqual(page, undefined, "a última linha é a de virar a lista");
      if (page === 0) break;
    }
    assert.deepEqual(seen, options.map((option) => option.value), "cada opção aparece uma vez, na ordem");
  });
}

test("select: a lista encolheu com a tela aberta: mostra a última parte em vez de uma vazia", () => {
  assert.deepEqual(foldOptions(list(30), 9).map((option) => option.value), ["o:24", "o:25", "o:26", "o:27", "o:28", "o:29", "mais:0"]);
});
