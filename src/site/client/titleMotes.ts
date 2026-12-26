/**
 * O que se move atrás do Pokémon na tela de título: as chamas do FireRed e as folhas e os riscos do LeafGreen, com as
 * contas do cartucho (title_screen.c). O desenho é em pixels do GBA; o CSS amplia o canvas em pixels inteiros.
 */
export type TitleGame = "firered" | "leafgreen";

type Mote = { x: number; y: number; dx: number; dy: number; age: number };

const FLAMES = [4, 16, 26, 32, 48, 200, 216, 224, 232, 60, 76, 92, 108, 128, 144];
const STREAKS = [40, 80, 110, 60, 90, 70, 100, 50];
/** A largura da tela do GBA: numa tela mais larga, as chamas se repetem a cada uma. */
const SCREEN = 240;
/** A faixa clara do cartucho, em pixels: de 30 a 112. */
const BAND_TOP = 30;
const BAND = 82;
const FLAME_LIFE = 57;

const rand = (n: number) => Math.floor(Math.random() * n);

function sheet(name: string): HTMLImageElement {
  const image = new Image();
  image.src = "/img/acesso/" + name + ".png";
  return image;
}

/** Liga o movimento num canvas; devolve como desligar. Com menos movimento pedido, fica um quadro parado. */
export function titleMotes(canvas: HTMLCanvasElement, game: TitleGame): () => void {
  const ink = canvas.getContext("2d");
  if (!ink) return () => {};
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const fire = game === "firered";
  const image = sheet(fire ? "chamas" : "folhas");
  const streak = fire ? undefined : sheet("risco");
  let motes: Mote[] = [];
  let streaks: { x: number; row: number }[] = [];
  let wait = 0;
  let shift = 0;
  let width = 0;
  let height = 0;

  const flames = () => {
    for (let left = 0; left < width; left += SCREEN) {
      const y = height + 4 + rand(3);
      const add = (x: number) => motes.push({ x: left + x, y, dx: (2 - rand(4)) / 16, dy: (rand(8) - 16) / 16, age: 0 });
      if (rand(2)) add(rand(SCREEN));
      for (const x of FLAMES) add(x + shift);
    }
    shift = (shift + 1) % 4;
    wait = 18;
  };
  const leaf = () => {
    const kind = rand(30);
    motes.push({ x: width, y: 2 + rand(height + 6), dx: kind < 6 ? -1 : kind < 12 ? -1.5 : -3, dy: (rand(4) - 2) / 16, age: 0 });
    wait = 6 + rand(6);
  };
  const tick = () => {
    if (--wait <= 0) (fire ? flames : leaf)();
    for (const mote of motes) {
      mote.x += mote.dx;
      mote.y += mote.dy;
      mote.age++;
    }
    motes = motes.filter((mote) => mote.x > -8 && (!fire || mote.age < FLAME_LIFE));
    for (const line of streaks) {
      line.x -= 7;
      if (line.x < -16) {
        line.x = width + 16;
        line.row = (line.row + 1) % STREAKS.length;
      }
    }
  };
  const draw = () => {
    ink.clearRect(0, 0, width, height);
    if (streak?.complete) for (const line of streaks) ink.drawImage(streak, line.x - 16, Math.round(((STREAKS[line.row]! - BAND_TOP) / BAND) * height) - 8);
    if (!image.complete) return;
    for (const mote of motes) {
      const frame = fire ? (mote.age < 3 ? 0 : 1 + Math.floor((mote.age - 3) / 6)) : Math.floor(mote.age / 8) % 11;
      ink.drawImage(image, 0, frame * 16, 16, 16, Math.floor(mote.x) - 8, Math.floor(mote.y) - 8, 16, 16);
    }
  };
  const fit = () => {
    const unit = parseFloat(getComputedStyle(canvas).getPropertyValue("--u")) || 2;
    const box = canvas.parentElement!.getBoundingClientRect();
    const next = [Math.ceil(box.width / unit), Math.ceil(box.height / unit)] as const;
    if (next[0] === width && next[1] === height) return;
    [width, height] = next;
    canvas.width = width;
    canvas.height = height;
    canvas.style.width = width * unit + "px";
    canvas.style.height = height * unit + "px";
    motes = [];
    streaks = fire ? [] : Array.from({ length: Math.ceil(width / SCREEN) * 4 }, (_, index) => ({ x: width + 16 + 40 * index, row: index % STREAKS.length }));
    for (let step = 0; step < (fire ? FLAME_LIFE : width); step++) tick();
    draw();
  };
  const watcher = new ResizeObserver(fit);
  watcher.observe(canvas.parentElement!);
  fit();

  let frame = 0;
  let last = performance.now();
  let owed = 0;
  const loop = (now: number) => {
    owed = Math.min(owed + ((now - last) * 60) / 1000, 5);
    last = now;
    if (owed >= 1) {
      for (; owed >= 1; owed--) tick();
      draw();
    }
    frame = requestAnimationFrame(loop);
  };
  if (still) image.addEventListener("load", draw);
  else frame = requestAnimationFrame(loop);
  return () => {
    cancelAnimationFrame(frame);
    watcher.disconnect();
  };
}
