export function createProgress(label: string, total: number) {
  let done = 0;
  let lastPrinted = 0;
  return {
    tick() {
      done++;
      const now = Date.now();
      if (done === total || now - lastPrinted > 1000) {
        lastPrinted = now;
        process.stdout.write(`\r${label}: ${done}/${total}`);
        if (done === total) process.stdout.write("\n");
      }
    },
  };
}
