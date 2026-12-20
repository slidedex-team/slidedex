export function normalizeName(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/♀/g, "-f")
    .replace(/♂/g, "-m")
    .replace(/[.'’:]/g, "")
    .replace(/[\s_]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

/** O nome só com letras e números, sem acento e sem maiúscula ("Poké Ball" e "pokeball" ficam iguais). */
export function plainName(value: string): string {
  return value.normalize("NFD").replace(/\p{Mn}/gu, "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** Quantas letras trocar, pôr, tirar ou inverter (duas vizinhas) para ir de um texto ao outro. */
export function editDistance(a: string, b: string): number {
  const rows = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) rows[0]![j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let best = Math.min(rows[i - 1]![j]! + 1, rows[i]![j - 1]! + 1, rows[i - 1]![j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) best = Math.min(best, rows[i - 2]![j - 2]! + 1);
      rows[i]![j] = best;
    }
  return rows[a.length]![b.length]!;
}

/**
 * O nome mais parecido com o que foi digitado (para o "Você quis dizer…?"): no máximo 1 letra de diferença em nomes
 * curtos e 2 nos maiores, ou o único que começa com o que foi digitado (de 4 letras para cima). Sem nenhum perto o bastante, nada.
 */
export function closestName<T>(query: string, options: readonly T[], names: (option: T) => readonly string[]): T | undefined {
  const typed = plainName(query);
  if (typed.length < 3) return undefined;
  const limit = typed.length <= 4 ? 1 : 2;
  let best: { option: T; distance: number } | undefined;
  const starts = new Set<T>();
  for (const option of options)
    for (const name of names(option)) {
      const plain = plainName(name);
      if (typed.length >= 4 && plain.startsWith(typed)) starts.add(option);
      const distance = editDistance(typed, plain);
      if (distance <= limit && (!best || distance < best.distance)) best = { option, distance };
    }
  return best?.option ?? (starts.size === 1 ? [...starts][0] : undefined);
}

/** Corta um texto no limite do Discord (descrições de menu: 100) sem partir palavra, com "…" no fim. */
export function clip(text: string, max = 100): string {
  if (text.length <= max) return text;
  let cut = text.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  if (space > max * 0.6) cut = cut.slice(0, space);
  return cut.replace(/[\s,.;:·-]+$/u, "") + "…";
}
