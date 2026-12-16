const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 } as const;
export type LogLevel = keyof typeof LEVELS;

export interface Logger {
  debug(message: string, ...meta: unknown[]): void;
  info(message: string, ...meta: unknown[]): void;
  warn(message: string, ...meta: unknown[]): void;
  error(message: string, ...meta: unknown[]): void;
  child(scope: string): Logger;
}

export type LogSink = (level: LogLevel, line: string, meta: unknown[]) => void;
const sinks = new Set<LogSink>();

/** Recebe cada linha de log que passou do nível (além do console), por exemplo o canal de logs do Discord. */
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
      for (const sink of sinks) {
        try {
          sink(lvl, line, meta);
        } catch {
          // um destino com problema não pode derrubar quem está logando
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
