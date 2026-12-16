const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 } as const;
export type LogLevel = keyof typeof LEVELS;

export interface Logger {
  debug(message: string, ...meta: unknown[]): void;
  info(message: string, ...meta: unknown[]): void;
  warn(message: string, ...meta: unknown[]): void;
  error(message: string, ...meta: unknown[]): void;
  child(scope: string): Logger;
}

/** Quem mais recebe os avisos e erros (o canal de erros do Discord). */
export type LogSink = (level: "warn" | "error", line: string, meta: unknown[]) => void;
const sinks = new Set<LogSink>();

export function addLogSink(sink: LogSink): () => void {
  sinks.add(sink);
  return () => sinks.delete(sink);
}

export function createLogger(level: LogLevel = "info", scope = "slidedex"): Logger {
  const threshold = LEVELS[level];
  const write =
    (lvl: LogLevel) =>
    (message: string, ...meta: unknown[]) => {
      if (LEVELS[lvl] < threshold) return;
      const line = `${new Date().toISOString()} ${lvl.toUpperCase().padEnd(5)} [${scope}] ${message}`;
      (lvl === "error" ? console.error : lvl === "warn" ? console.warn : console.log)(line, ...meta);
      if (lvl === "warn" || lvl === "error")
        for (const sink of sinks) {
          try {
            sink(lvl, `[${scope}] ${message}`, meta);
          } catch {
            // o canal de erros nunca derruba quem logou
          }
        }
    };
  return {
    debug: write("debug"),
    info: write("info"),
    warn: write("warn"),
    error: write("error"),
    child: (child) => createLogger(level, `${scope}:${child}`),
  };
}
