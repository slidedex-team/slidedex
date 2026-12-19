import { useEffect, useState } from "react";

/** O título da aba (o servidor já manda o da primeira tela; navegando, cada tela põe o seu). */
export function useTitle(title: string | undefined): void {
  useEffect(() => {
    if (title) document.title = title === "SlideDex" ? "SlideDex" : title + " · SlideDex";
  }, [title]);
}

/** Um relógio que bate de tempos em tempos ("há 5 min" vira "há 6 min" sem recarregar). */
export function useNow(everyMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(timer);
  }, [everyMs]);
  return now;
}
