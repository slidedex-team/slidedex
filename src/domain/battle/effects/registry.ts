import type { MoveContext } from "../move.js";

export type EffectHandler = (ctx: MoveContext) => void;

const handlers = new Map<string, EffectHandler>();

export function registerEffect(effect: string, handler: EffectHandler): void {
  handlers.set(normalizeEffect(effect), handler);
}

export function registerEffects(entries: Record<string, EffectHandler>): void {
  for (const [effect, handler] of Object.entries(entries)) registerEffect(effect, handler);
}

export function effectHandler(effect: string): EffectHandler | undefined {
  return handlers.get(normalizeEffect(effect));
}

export function hasEffectHandler(effect: string): boolean {
  return handlers.has(normalizeEffect(effect));
}

export function registeredEffects(): string[] {
  return [...handlers.keys()].sort();
}

function normalizeEffect(effect: string): string {
  return effect.replace(/^EFFECT_/, "");
}
