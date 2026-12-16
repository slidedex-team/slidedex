/** Memória do processo em MB (RSS é o que a Square Cloud conta no limite do plano). */
export interface MemorySnapshot {
  rssMb: number;
  heapMb: number;
  externalMb: number;
}

const mb = (bytes: number) => Math.round(bytes / 1024 / 1024);

export function memorySnapshot(usage: NodeJS.MemoryUsage = process.memoryUsage()): MemorySnapshot {
  return { rssMb: mb(usage.rss), heapMb: mb(usage.heapUsed), externalMb: mb(usage.external + usage.arrayBuffers) };
}

export function memoryReport(snapshot: MemorySnapshot, limitMb: number): string {
  const percent = Math.round((snapshot.rssMb / limitMb) * 100);
  return "**Memória:** " + snapshot.rssMb + " MB de " + limitMb + " MB (" + percent + "%) · heap " + snapshot.heapMb + " MB · buffers e imagens " + snapshot.externalMb + " MB";
}

export interface MemoryWatchOptions {
  limitMb: number;
  /** Fração do limite que dispara o aviso (padrão 80%). */
  warnRatio?: number;
  intervalMs?: number;
  /** Tempo mínimo entre dois avisos enquanto a memória continua alta. */
  cooldownMs?: number;
  read?: () => MemorySnapshot;
  now?: () => number;
  warn: (text: string) => void | Promise<void>;
}

/** Uma checagem: avisa se passou do limite e o último aviso já tem mais que o cooldown. Devolve se avisou. */
export function createMemoryCheck(options: MemoryWatchOptions): () => Promise<boolean> {
  const { limitMb, warnRatio = 0.8, cooldownMs = 60 * 60_000, read = memorySnapshot, now = Date.now } = options;
  let lastWarn = -Infinity;
  return async () => {
    const snapshot = read();
    if (snapshot.rssMb < limitMb * warnRatio || now() - lastWarn < cooldownMs) return false;
    lastWarn = now();
    await options.warn("⚠️ O SlideDex está perto do limite de memória. " + memoryReport(snapshot, limitMb) + ". Se chegar a 100%, a Square Cloud reinicia o bot.");
    return true;
  };
}

/** Checa a memória a cada intervalo (padrão 5 minutos); devolve a função que para. */
export function startMemoryWatch(options: MemoryWatchOptions): () => void {
  const check = createMemoryCheck(options);
  const timer = setInterval(() => void check().catch(() => undefined), options.intervalMs ?? 5 * 60_000);
  timer.unref();
  return () => clearInterval(timer);
}
