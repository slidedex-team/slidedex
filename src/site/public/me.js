(() => {
  const slot = document.getElementById("me");
  if (!slot) return;
  fetch("/api/eu", { credentials: "same-origin" })
    .then((response) => response.json())
    .then((me) => {
      if (!me.configurado) {
        slot.hidden = true;
        return;
      }
      if (!me.logado) return;
      const link = document.createElement("a");
      link.className = "who";
      link.href = "/mapa?eu=1";
      link.title = me.jogo ? "Ver onde você está no mapa" : "Você ainda não começou o jogo";
      const img = document.createElement("img");
      img.src = me.avatar;
      img.alt = "";
      img.width = 26;
      img.height = 26;
      const name = document.createElement("span");
      name.textContent = me.nome;
      link.append(img, name);
      const out = document.createElement("a");
      out.className = "logout";
      out.href = "/sair";
      out.title = "Sair";
      out.setAttribute("aria-label", "Sair");
      out.innerHTML = '<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/></svg>';
      slot.replaceChildren(link, out);
      document.documentElement.dataset.logado = "1";
      window.dispatchEvent(new CustomEvent("slidedex:eu", { detail: me }));
    })
    .catch(() => {});
})();
