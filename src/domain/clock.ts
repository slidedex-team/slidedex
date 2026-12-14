export const MINUTES_PER_DAY = 24 * 60;

export interface ClockTime {
  hours: number;
  minutes: number;
}

/** Hora inicial do relógio no começo do jogo (CB2_StartWallClock: tHours = 10, tMinutes = 0). */
export const START_CLOCK: ClockTime = { hours: 10, minutes: 0 };

const minuteOfDay = (date: Date) => date.getUTCHours() * 60 + date.getUTCMinutes();
const wrap = (minutes: number) => ((minutes % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;

/** RtcInitLocalTimeOffset: guarda a diferença entre a hora escolhida e o relógio real. */
export function clockOffsetFor(time: ClockTime, now = new Date()): number {
  return wrap(time.hours * 60 + time.minutes - minuteOfDay(now));
}

/** RtcCalcLocalTime: relógio real + diferença. */
export function gameTime(offset: number, now = new Date()): ClockTime {
  const total = wrap(minuteOfDay(now) + offset);
  return { hours: Math.floor(total / 60), minutes: total % 60 };
}

/** AdvanceClock repetido: minutos passam de 59 para 0 levando a hora junto, e 23:59 vira 0:00. */
export function advanceClock(time: ClockTime, deltaMinutes: number): ClockTime {
  const total = wrap(time.hours * 60 + time.minutes + deltaMinutes);
  return { hours: Math.floor(total / 60), minutes: total % 60 };
}

export function formatClock(time: ClockTime): string {
  return `${String(time.hours).padStart(2, "0")}:${String(time.minutes).padStart(2, "0")}`;
}

export function parseClock(text: string): ClockTime | undefined {
  const match = /^\s*(\d{1,2})\s*[:hH.]\s*(\d{1,2})\s*$/.exec(text) ?? /^\s*(\d{1,2})\s*[hH]?\s*$/.exec(text);
  if (!match) return undefined;
  const hours = Number(match[1]);
  const minutes = Number(match[2] ?? 0);
  if (hours > 23 || minutes > 59) return undefined;
  return { hours, minutes };
}
