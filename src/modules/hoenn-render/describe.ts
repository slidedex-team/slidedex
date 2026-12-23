import { wrapBattleText } from "../battle-render/scene.js";

/**
 * A descrição de um item na janelinha do Emerald: inteira na primeira fonte em que couber; se em nenhuma couber, só as
 * frases que cabem; e, se nem a primeira frase couber, até a última palavra inteira.
 */
export function describe<Font>(raw: string, fonts: readonly Font[], fits: (font: Font, line: string) => boolean, lines: number): { font: Font; text: string } {
  const text = raw.replace(/\s+/g, " ").trim();
  const wrapped = (font: Font, part: string) => wrapBattleText(part, (line) => fits(font, line), Infinity);
  const roomy = (part: string) => fonts.find((font) => wrapped(font, part).split("\n").length <= lines);
  const sentences = text.match(/.+?[.!?…]+(?=\s|$)\s*|.+$/g) ?? [text];
  for (let count = sentences.length; count > 0; count--) {
    const part = sentences.slice(0, count).join("").trim();
    const font = roomy(part);
    if (font !== undefined) return { font, text: wrapped(font, part) };
  }
  const font = fonts.at(-1)!;
  const words = sentences[0]!.trim().split(" ");
  const cut = () => words.join(" ").replace(/[.,;:!?]+$/, "") + "…";
  while (words.length > 1 && wrapped(font, cut()).split("\n").length > lines) words.pop();
  return { font, text: wrapped(font, cut()) };
}
