import { describe, expect, it, vi } from "vitest";
import {
  installAndroidBackBridge,
  registerBackHandler,
  runTopBackHandler,
} from "../android-back";

describe("android-back", () => {
  it("retorna false quando a pilha está vazia", () => {
    expect(runTopBackHandler()).toBe(false);
  });

  it("executa handlers em ordem LIFO na mesma prioridade", () => {
    const calls: string[] = [];
    const u1 = registerBackHandler(() => calls.push("first"), "page");
    const u2 = registerBackHandler(() => calls.push("second"), "page");

    expect(runTopBackHandler()).toBe(true);
    expect(calls).toEqual(["second"]);

    u2();
    expect(runTopBackHandler()).toBe(true);
    expect(calls).toEqual(["second", "first"]);

    u1();
    expect(runTopBackHandler()).toBe(false);
  });

  it("prioriza overlays (modal/bottom sheet) acima de subtelas (page)", () => {
    const calls: string[] = [];
    const uPage = registerBackHandler(() => calls.push("page"), "page");
    const uOverlay = registerBackHandler(
      () => calls.push("overlay"),
      "overlay",
    );
    const uLaterPage = registerBackHandler(
      () => calls.push("later-page"),
      "page",
    );

    expect(runTopBackHandler()).toBe(true);
    expect(calls).toEqual(["overlay"]);

    uOverlay();
    expect(runTopBackHandler()).toBe(true);
    expect(calls).toEqual(["overlay", "later-page"]);

    uLaterPage();
    uPage();
  });

  it("instala e limpa a ponte global delegando ao onRootBack quando sem handlers", () => {
    const fakeWindow: { __sarueHandleAndroidBack?: () => boolean } = {};
    vi.stubGlobal("window", fakeWindow);

    try {
      const onRootBack = vi
        .fn()
        .mockReturnValueOnce(true)
        .mockReturnValueOnce(false);
      const onHandled = vi.fn();

      const uninstall = installAndroidBackBridge(onRootBack, onHandled);

      const uPage = registerBackHandler(() => {}, "page");
      expect(fakeWindow.__sarueHandleAndroidBack?.()).toBe(true);
      expect(onHandled).toHaveBeenCalledTimes(1);
      expect(onRootBack).not.toHaveBeenCalled();

      uPage();
      expect(fakeWindow.__sarueHandleAndroidBack?.()).toBe(true);
      expect(fakeWindow.__sarueHandleAndroidBack?.()).toBe(false);
      expect(onRootBack).toHaveBeenCalledTimes(2);

      uninstall();
      expect(fakeWindow.__sarueHandleAndroidBack).toBeUndefined();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
