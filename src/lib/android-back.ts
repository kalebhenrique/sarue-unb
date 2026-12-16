import { useEffect, useRef } from "react";

export type BackHandlerPriority = "page" | "overlay";

const PRIORITY_RANK: Record<BackHandlerPriority, number> = {
  page: 10,
  overlay: 20,
};

interface BackHandlerEntry {
  id: number;
  priority: BackHandlerPriority;
  handler: () => void;
}

let nextEntryId = 1;
const backStack: BackHandlerEntry[] = [];

declare global {
  interface Window {
    __sarueHandleAndroidBack?: () => boolean;
  }
}

/**
 * Registra um handler na pilha de botão voltar do Android.
 * Prioridade: `overlay` (modais/bottom sheets) > `page` (subtelas com voltar).
 * Dentro da mesma prioridade, vale LIFO (último registrado executa primeiro).
 */
export function registerBackHandler(
  handler: () => void,
  priority: BackHandlerPriority = "page",
): () => void {
  const entry: BackHandlerEntry = {
    id: nextEntryId++,
    priority,
    handler,
  };
  backStack.push(entry);

  return () => {
    const idx = backStack.findIndex((item) => item.id === entry.id);
    if (idx !== -1) {
      backStack.splice(idx, 1);
    }
  };
}

/**
 * Executa o handler no topo da pilha (respeitando prioridade overlay > page).
 * Retorna `true` se algum handler consumiu a ação de voltar.
 */
export function runTopBackHandler(): boolean {
  let winner: BackHandlerEntry | null = null;
  for (const entry of backStack) {
    if (
      winner === null ||
      PRIORITY_RANK[entry.priority] >= PRIORITY_RANK[winner.priority]
    ) {
      winner = entry;
    }
  }
  if (!winner) return false;
  winner.handler();
  return true;
}

/**
 * Instala a ponte `window.__sarueHandleAndroidBack` chamada pela `MainActivity` no Android.
 * Retorna `true` quando o app consumiu o voltar (subtela, overlay ou 1º toque de saída)
 * e `false` quando o sistema operacional deve encerrar/minimizar o app.
 */
export function installAndroidBackBridge(
  onRootBack: () => boolean,
  onHandledBack?: () => void,
): () => void {
  if (typeof window === "undefined") return () => {};

  const bridge = () => {
    if (runTopBackHandler()) {
      onHandledBack?.();
      return true;
    }
    return onRootBack();
  };

  window.__sarueHandleAndroidBack = bridge;

  return () => {
    if (window.__sarueHandleAndroidBack === bridge) {
      delete window.__sarueHandleAndroidBack;
    }
  };
}

/**
 * Hook declarativo para registrar um handler de voltar enquanto `enabled` for verdadeiro.
 * Mantém a posição na pilha estável mesmo que a referência de `handler` mude entre renders.
 */
export function useBackHandler(
  handler: (() => void) | undefined,
  enabled = true,
  priority: BackHandlerPriority = "page",
): void {
  const handlerRef = useRef(handler);

  useEffect(() => {
    handlerRef.current = handler;
  }, [handler]);

  const active = enabled && Boolean(handler);

  useEffect(() => {
    if (!active) return;
    return registerBackHandler(() => {
      handlerRef.current?.();
    }, priority);
  }, [active, priority]);
}
