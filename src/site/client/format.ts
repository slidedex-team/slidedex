/** Números, tempos e datas do jeito do site. */
export const fmt = (value: number) => value.toLocaleString("pt-BR");

export function ago(time: number, now = Date.now()): string {
  const minutes = Math.max(0, Math.round((now - time) / 60000));
  if (minutes < 1) return "agora há pouco";
  if (minutes < 60) return "há " + minutes + " min";
  const hours = Math.round(minutes / 60);
  if (hours < 24) return "há " + hours + " h";
  const days = Math.round(hours / 24);
  return "há " + days + (days === 1 ? " dia" : " dias");
}

/** A hora curta do "Acontecendo": "agora", "5 min", "2 h", "ontem". */
export function short(time: number, now = Date.now()): string {
  const minutes = Math.max(0, Math.round((now - time) / 60000));
  if (minutes < 1) return "agora";
  if (minutes < 60) return minutes + " min";
  const hours = Math.round(minutes / 60);
  if (hours < 24) return hours + " h";
  const days = Math.round(hours / 24);
  return days === 1 ? "ontem" : days + " dias";
}

export function countdown(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = String(total % 60).padStart(2, "0");
  return hours ? hours + ":" + String(minutes).padStart(2, "0") + ":" + seconds : minutes + ":" + seconds;
}

export function duration(ms: number): string {
  if (ms < 59500) return Math.max(1, Math.round(ms / 1000)) + " s";
  const minutes = Math.round(ms / 60000);
  if (minutes < 60) return minutes + " min";
  return Math.floor(minutes / 60) + " h" + (minutes % 60 ? " " + String(minutes % 60).padStart(2, "0") + " min" : "");
}

export const clockAt = (time: number) => new Date(time).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

export function dateOf(time: number | string): string {
  const date = new Date(time);
  return date.getDate() + " " + date.toLocaleDateString("pt-BR", { month: "short" }).replace(".", "") + " " + date.getFullYear();
}

export const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
