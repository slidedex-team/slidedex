/**
 * As dicas do site: no lugar da dica do navegador (o title, que demora e sai com a cara do sistema), uma etiqueta do
 * tema que aparece logo ao passar o mouse ou focar com o teclado. Vale para tudo, até o que o mapa monta sozinho: o title
 * vira data-tip na hora em que o mouse chega (o leitor de tela continua com o nome, pelo aria-label).
 */
const SHOW_MS = 250;
const GAP = 8;
let tip: HTMLElement | null = null;
let owner: HTMLElement | null = null;
let timer = 0;

function take(node: HTMLElement): string {
  const title = node.getAttribute("title");
  if (title) {
    node.removeAttribute("title");
    if (title.trim()) {
      node.dataset.tip = title;
      if (!node.hasAttribute("aria-label") && !node.hasAttribute("aria-labelledby") && !(node.textContent ?? "").trim()) node.setAttribute("aria-label", title);
    }
  }
  return node.dataset.tip ?? "";
}

function target(start: EventTarget | null): HTMLElement | null {
  if (!(start instanceof Element)) return null;
  const node = start.closest<HTMLElement>("[title], [data-tip]");
  return node && node.ownerDocument === document ? node : null;
}

function hide() {
  clearTimeout(timer);
  timer = 0;
  owner = null;
  if (tip) tip.hidden = true;
}

function place(node: HTMLElement, text: string) {
  if (!tip) {
    tip = document.createElement("div");
    tip.className = "tip";
    tip.setAttribute("role", "tooltip");
    document.body.append(tip);
  }
  tip.textContent = text;
  tip.hidden = false;
  tip.style.left = "0px";
  tip.style.top = "0px";
  const box = node.getBoundingClientRect();
  const size = tip.getBoundingClientRect();
  const width = document.documentElement.clientWidth;
  const height = window.innerHeight;
  // embaixo do que está apontado; sem espaço, em cima; sempre dentro da tela
  let top = box.bottom + GAP;
  if (top + size.height > height - 4 && box.top - GAP - size.height >= 4) top = box.top - GAP - size.height;
  const left = Math.min(Math.max(4, box.left + box.width / 2 - size.width / 2), Math.max(4, width - size.width - 4));
  tip.style.left = Math.round(left) + "px";
  tip.style.top = Math.round(Math.min(top, height - size.height - 4)) + "px";
}

function show(node: HTMLElement, now = false) {
  const text = take(node);
  if (owner === node) return;
  hide();
  if (!text) return;
  owner = node;
  const open = () => {
    timer = 0;
    if (owner === node && node.isConnected) place(node, node.dataset.tip ?? text);
  };
  if (now) open();
  else timer = window.setTimeout(open, SHOW_MS);
}

export function startTooltips(): void {
  document.addEventListener("pointerover", (event) => {
    if (event.pointerType !== "mouse") return;
    const node = target(event.target);
    if (node) show(node);
    else if (owner) hide();
  });
  document.addEventListener("pointerout", (event) => {
    if (owner && !(event.relatedTarget instanceof Node && owner.contains(event.relatedTarget))) hide();
  });
  document.addEventListener("focusin", (event) => {
    const node = target(event.target);
    if (node && (event.target as Element).matches(":focus-visible")) show(node, true);
  });
  document.addEventListener("focusout", hide);
  // no toque a dica do navegador nem aparece: o title sai para não ficar de pé quando o dedo encosta
  document.addEventListener("pointerdown", (event) => {
    hide();
    const node = target(event.target);
    if (node) take(node);
  }, true);
  document.addEventListener("keydown", (event) => event.key === "Escape" && hide());
  window.addEventListener("scroll", hide, true);
  window.addEventListener("wheel", hide, { passive: true });
  window.addEventListener("blur", hide);
}
