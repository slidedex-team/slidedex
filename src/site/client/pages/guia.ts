import { toast } from "../shell.js";

/** Como jogar: clicar num comando copia (com o ponto) para colar no Discord. */
export function startGuide(): void {
  for (const button of document.querySelectorAll<HTMLElement>("[data-copy]")) {
    button.addEventListener("click", async () => {
      const text = button.dataset.copy ?? "";
      try {
        await navigator.clipboard.writeText(text);
        toast("Copiado: " + text + ". Cole no Discord.", { icon: "copy" });
      } catch {
        toast("Não deu para copiar. Digite " + text + " no Discord.", { icon: "copy" });
      }
    });
  }
}
