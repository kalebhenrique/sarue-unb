import { toast } from "@/components/ui/toast";

export async function loadLogoDataUrl(src = "/sarue-logo.png"): Promise<string> {
  try {
    const res = await fetch(src);
    if (!res.ok) return src;
    const blob = await res.blob();
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(String(reader.result || ""));
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
    return dataUrl || src;
  } catch {
    return src;
  }
}

export interface ExportNodeToPngOptions {
  node: HTMLElement;
  filename: string;
  shareTitle: string;
  savedToastTitle?: string;
}

export async function exportNodeToPngAndShare({
  node,
  filename,
  shareTitle,
  savedToastTitle,
}: ExportNodeToPngOptions): Promise<void> {
  const imgs = Array.from(node.querySelectorAll("img"));
  await Promise.all(
    imgs.map((img) =>
      typeof img.decode === "function"
        ? img.decode().catch(() => {})
        : Promise.resolve(),
    ),
  );

  await new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  });

  const isDark =
    typeof document !== "undefined" &&
    document.documentElement.classList.contains("dark");
  const backgroundColor = isDark ? "#0d1321" : "#E8EFF8";

  const { toPng } = await import("html-to-image");
  const options = { pixelRatio: 2, backgroundColor };
  // WKWebView/Safari can paint SVG foreignObject <img> blank on the first pass before decoding into cache.
  if (imgs.length > 0) {
    await toPng(node, options);
  }
  const dataUrl = await toPng(node, options);

  if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) {
    const { commands } = await import("@/core/infrastructure/bindings");
    const res = await commands.shareImage(dataUrl, filename, shareTitle);
    if (res.status === "error") {
      throw new Error(res.error);
    }
    if (res.data.outcome === "saved" && savedToastTitle) {
      toast.add({
        title: savedToastTitle,
        description: `Imagem ${filename} salva com sucesso.`,
        type: "success",
      });
    }
    return;
  }

  if (
    typeof navigator !== "undefined" &&
    typeof navigator.share === "function"
  ) {
    const blob = await (await fetch(dataUrl)).blob();
    const file = new File([blob], filename, { type: "image/png" });
    if (
      typeof navigator.canShare !== "function" ||
      navigator.canShare({ files: [file] })
    ) {
      try {
        await navigator.share({ files: [file], title: shareTitle });
        return;
      } catch (shareErr) {
        if (
          shareErr instanceof DOMException &&
          shareErr.name === "AbortError"
        ) {
          return;
        }
      }
    }
  }

  const link = document.createElement("a");
  link.download = filename;
  link.href = dataUrl;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
