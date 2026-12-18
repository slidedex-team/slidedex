// O site ao vivo, a parte de rede: um WebSocket com o servidor (/api/ao-vivo) e um store dos jogadores e eventos que o
// mapa (e o menu da conta) assinam. Ao conectar (e a cada reconexão) vem a foto inteira (hello); depois, só o que muda.
// As ações vão pelo mesmo canal e voltam com resposta (reply com o mesmo id). Protocolo: src/site/live.ts.
(() => {
  const PROTOCOL = 1;
  const listeners = new Map();
  /** id → jogador como o servidor manda (onde está, forma, estado, viagem). */
  const players = new Map();
  const pending = new Map();
  let socket = null;
  let open = false;
  let attempt = 0;
  let timer = 0;
  let self = null;
  let skew = 0;
  let counter = 0;

  function emit(type, payload) {
    for (const listener of listeners.get(type) || []) {
      try {
        listener(payload);
      } catch (error) {
        console.error(error);
      }
    }
  }

  function receive(message) {
    if (message.v !== PROTOCOL) {
      // a página é de outra versão do site (houve um deploy): recarrega uma vez
      if (message.v > PROTOCOL && !sessionStorage.getItem("slidedex-live-reload")) {
        sessionStorage.setItem("slidedex-live-reload", "1");
        location.reload();
      }
      return;
    }
    sessionStorage.removeItem("slidedex-live-reload");
    if (message.agora) skew = message.agora - Date.now();
    if (message.type === "hello") {
      players.clear();
      for (const entry of message.jogadores) players.set(entry.id, entry);
      emit("players", { all: true, list: message.jogadores });
      self = message.eu || null;
      if (self) {
        emit("self", self);
        window.dispatchEvent(new CustomEvent("slidedex:estado", { detail: self }));
      }
    } else if (message.type === "players") {
      for (const entry of message.jogadores) players.set(entry.id, entry);
      emit("players", { all: false, list: message.jogadores });
    } else if (message.type === "self") {
      self = message.eu;
      emit("self", self);
      window.dispatchEvent(new CustomEvent("slidedex:estado", { detail: self }));
    } else if (message.type === "result") emit("result", message.resultado);
    else if (message.type === "event") emit("event", { kind: message.kind, data: message.data });
    else if (message.type === "reply") {
      const waiting = pending.get(message.id);
      if (waiting) {
        pending.delete(message.id);
        clearTimeout(waiting.timer);
        waiting.resolve({ status: message.status, body: message.body });
      }
    }
  }

  function connect() {
    clearTimeout(timer);
    if (socket && socket.readyState <= 1) return;
    socket = new WebSocket((location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/api/ao-vivo");
    socket.addEventListener("open", () => {
      open = true;
      attempt = 0;
      emit("status", { open: true });
    });
    socket.addEventListener("message", (event) => {
      let message;
      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }
      receive(message);
    });
    socket.addEventListener("close", () => {
      const was = open;
      open = false;
      for (const [id, waiting] of pending) {
        clearTimeout(waiting.timer);
        waiting.reject(new Error("caiu"));
        pending.delete(id);
      }
      if (was) emit("status", { open: false });
      // reconecta sozinho: logo na primeira vez, depois esperando um pouco mais a cada tentativa (até 15 s)
      timer = setTimeout(connect, Math.min(15000, 300 * 2 ** attempt++) + Math.random() * 300);
    });
  }

  /** Uma ação com resposta pelo WebSocket ({ status, body }); rejeita se a conexão não está aberta. */
  function request(action, body, timeoutMs = 10000) {
    if (!open) return Promise.reject(new Error("fechado"));
    const id = String(++counter);
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        pending.delete(id);
        reject(new Error("sem resposta"));
      }, timeoutMs);
      pending.set(id, { resolve, reject, timer: timeout });
      socket.send(JSON.stringify({ v: PROTOCOL, type: "action", id, action, body }));
    });
  }

  function on(type, listener) {
    if (!listeners.has(type)) listeners.set(type, new Set());
    listeners.get(type).add(listener);
    return () => listeners.get(type).delete(listener);
  }

  // de volta à aba (o celular costuma derrubar a conexão em segundo plano): reconecta na hora
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && !open) connect();
  });
  window.addEventListener("online", () => !open && connect());

  window.SlideDexLive = {
    protocol: PROTOCOL,
    players,
    get self() {
      return self;
    },
    get open() {
      return open;
    },
    /** O relógio do servidor (a viagem anda por ele). */
    clock: () => Date.now() + skew,
    on,
    request,
  };
  if ("WebSocket" in window) connect();
})();
