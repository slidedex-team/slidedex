import { AsyncLocalStorage } from "node:async_hooks";
import type { Database } from "./client.js";

interface Scope {
  root: Database;
  tx: Database;
  open: boolean;
  after: (() => void)[];
}

const scopes = new AsyncLocalStorage<Scope>();

const openScope = (db?: Database): Scope | undefined => {
  const scope = scopes.getStore();
  return scope?.open && (!db || scope.root === db) ? scope : undefined;
};

/** O banco que os repositórios usam: dentro de atomically, tudo o que eles fazem vai pela mesma transação. */
export function atomicDatabase(db: Database): Database {
  const proxy: Database = new Proxy(db, {
    get(target, key) {
      const source = openScope(proxy)?.tx ?? target;
      const value = Reflect.get(source, key, source) as unknown;
      return typeof value === "function" && key !== "constructor" ? (value.bind(source) as unknown) : value;
    },
  });
  return proxy;
}

/**
 * Várias gravações que só valem juntas: se uma falha ou o bot cai no meio, nenhuma fica. Regras de quem usa:
 * - a fila do jogador (withCampaignLock e as outras) é pega antes, nunca aqui dentro: a transação segura as linhas do
 *   jogador, e quem está na vez dele pode estar esperando por elas;
 * - nada de Discord nem desenho de imagem aqui dentro (a transação segura uma das poucas conexões do banco);
 * - um erro do banco aqui dentro não pode ser engolido: a transação já se perdeu inteira.
 */
export async function atomically<T>(db: Database, task: () => Promise<T>): Promise<T> {
  if (openScope(db)) return task();
  const after: (() => void)[] = [];
  const result = await db.transaction(async (tx) => {
    const scope: Scope = { root: db, tx: tx as unknown as Database, open: true, after };
    try {
      return await scopes.run(scope, task);
    } finally {
      scope.open = false;
    }
  });
  for (const run of after) run();
  return result;
}

/** O que só pode acontecer com a gravação valendo (avisar o site, o canal de atividade); fora de atomically, é na hora. */
export function afterCommit(run: () => void): void {
  const scope = openScope();
  if (scope) scope.after.push(run);
  else run();
}

/** atomically no banco do bot. Os testes com repositórios de mentira não têm banco: roda direto. */
export function atomic<T>(container: { trainers: { atomic?: <R>(task: () => Promise<R>) => Promise<R> } }, task: () => Promise<T>): Promise<T> {
  return container.trainers.atomic ? container.trainers.atomic(task) : task();
}
