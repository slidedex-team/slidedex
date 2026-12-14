export class BattleRng {
  private value: number;

  constructor(seed: number) {
    this.value = seed >>> 0;
  }

  get state(): number {
    return this.value;
  }

  random(): number {
    this.value = (Math.imul(this.value, 1103515245) + 24691) >>> 0;
    return this.value >>> 16;
  }
}

export function randomSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0]!;
}
