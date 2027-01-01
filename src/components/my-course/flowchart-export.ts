export interface FlowchartExportMeta {
  courseTitle: string;
  curriculumCode?: string | null;
}

export async function exportFlowchartPng(
  stageNode: HTMLDivElement | null,
  size: { width: number; height: number },
  { courseTitle, curriculumCode }: FlowchartExportMeta,
): Promise<void> {
  let exportHost: HTMLDivElement | null = null;
  try {
    if (!stageNode) {
      throw new Error("Mapa do fluxograma ainda não foi renderizado.");
    }

    const isDark =
      typeof document !== "undefined" &&
      document.documentElement.classList.contains("dark");
    const exportBg = isDark ? "#0d1321" : "#E8EFF8";
    const inkColor = isDark ? "#F2F0E7" : "#000000";
    const mutedColor = isDark ? "#94A3B8" : "#525252";

    exportHost = document.createElement("div");
    exportHost.style.position = "fixed";
    exportHost.style.left = "-99999px";
    exportHost.style.top = "0";
    exportHost.style.pointerEvents = "none";
    exportHost.style.zIndex = "-1";

    const exportInner = document.createElement("div");
    exportInner.style.width = `${size.width + 40}px`;
    exportInner.style.padding = "20px";
    exportInner.style.background = exportBg;
    exportInner.style.fontFamily = "'Plus Jakarta Sans', system-ui, sans-serif";
    exportInner.style.color = inkColor;

    const header = document.createElement("div");
    header.style.display = "flex";
    header.style.alignItems = "center";
    header.style.justifyContent = "space-between";
    header.style.gap = "12px";
    header.style.marginBottom = "14px";

    const leftGroup = document.createElement("div");
    leftGroup.style.display = "flex";
    leftGroup.style.alignItems = "center";
    leftGroup.style.gap = "10px";
    leftGroup.style.minWidth = "0";

    const logoImg = document.createElement("img");
    logoImg.src = "/sarue-logo.png";
    logoImg.alt = "";
    logoImg.style.width = "36px";
    logoImg.style.height = "36px";
    logoImg.style.borderRadius = "12px";
    logoImg.style.border = `2px solid ${isDark ? "#4A5A7A" : "#000000"}`;
    logoImg.style.objectFit = "cover";
    logoImg.style.flexShrink = "0";

    try {
      const res = await fetch("/sarue-logo.png");
      if (res.ok) {
        const blob = await res.blob();
        const logoDataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onloadend = () => resolve(String(reader.result || ""));
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        });
        if (logoDataUrl) {
          logoImg.src = logoDataUrl;
        }
      }
    } catch {
      // Segue mesmo se o fetch falhar
    }

    const titleWrap = document.createElement("div");
    const titleEl = document.createElement("div");
    titleEl.textContent = courseTitle;
    titleEl.style.fontSize = "18px";
    titleEl.style.fontWeight = "900";
    titleEl.style.lineHeight = "1.2";

    const subEl = document.createElement("div");
    subEl.textContent = curriculumCode
      ? `Fluxograma do Curso • Matriz ${curriculumCode}`
      : "Fluxograma do Curso";
    subEl.style.fontSize = "12px";
    subEl.style.fontWeight = "700";
    subEl.style.color = mutedColor;
    subEl.style.marginTop = "2px";

    titleWrap.appendChild(titleEl);
    titleWrap.appendChild(subEl);
    leftGroup.appendChild(logoImg);
    leftGroup.appendChild(titleWrap);

    const brandText = document.createElement("span");
    brandText.textContent = "sarue.app.br";
    brandText.style.fontSize = "12px";
    brandText.style.fontWeight = "900";
    brandText.style.color = isDark ? "#60A5FA" : "#2563EB";
    brandText.style.letterSpacing = "-0.02em";
    brandText.style.flexShrink = "0";

    header.appendChild(leftGroup);
    header.appendChild(brandText);
    exportInner.appendChild(header);

    const stageClone = stageNode.cloneNode(true) as HTMLDivElement;
    stageClone.style.transform = "none";
    stageClone.style.contain = "none";
    stageClone.style.width = `${size.width}px`;
    stageClone.style.height = `${size.height}px`;
    stageClone.style.minWidth = "0";
    stageClone.style.minHeight = "0";
    stageClone.style.borderRadius = "8px";
    stageClone.style.border = `2px solid ${isDark ? "#4A5A7A" : "#000000"}`;
    stageClone.style.overflow = "hidden";

    const firstChild = stageClone.firstElementChild as HTMLElement | null;
    if (firstChild) {
      firstChild.style.position = "absolute";
      firstChild.style.top = "0";
      firstChild.style.left = "0";
      firstChild.style.marginBottom = "0";
    }
    stageClone
      .querySelectorAll<HTMLElement>("[class*='shadow-']")
      .forEach((el) => {
        el.style.boxShadow = "none";
      });

    exportInner.appendChild(stageClone);
    exportHost.appendChild(exportInner);
    document.body.appendChild(exportHost);

    if (typeof logoImg.decode === "function") {
      await logoImg.decode().catch(() => {});
    }

    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    });

    const { toPng } = await import("html-to-image");
    const dataUrl = await toPng(exportInner, {
      pixelRatio: size.width > 1800 ? 1.5 : 2,
      backgroundColor: exportBg,
    });

    exportHost.remove();
    exportHost = null;

    const slug = courseTitle
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
    const filename = `fluxograma-${slug || "curso"}.png`;
    const shareTitle = `Fluxograma • ${courseTitle}`;

    if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) {
      const { commands } = await import("@/core/infrastructure/bindings");
      const res = await commands.shareImage(dataUrl, filename, shareTitle);
      if (res.status === "error") {
        throw new Error(res.error);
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
  } finally {
    exportHost?.remove();
  }
}
