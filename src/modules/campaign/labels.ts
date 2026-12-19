/** "Arvorezinha" vira "Arvorezinha 2"; um nome que já termina em número ganha parênteses ("Route 2 (1)"). */
export function numbered(label: string, index: number): string {
  return label + (/\d$/.test(label) ? " (" + index + ")" : " " + index);
}

/** Tira o número que numbered pôs no fim (as duas formas). */
export function unnumbered(label: string, index: number): string {
  for (const suffix of [" (" + index + ")", " " + index]) if (label.endsWith(suffix)) return label.slice(0, -suffix.length);
  return label;
}
