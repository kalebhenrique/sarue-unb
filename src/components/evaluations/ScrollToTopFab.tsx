import React from "react";
import { ArrowUp } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { FloatingActionButton } from "@/components/ui";

const SCROLL_THRESHOLD_PX = 260;

/**
 * FAB neutro no canto inferior direito para retornar suavemente ao topo
 * nas telas de detalhe de Docentes e Disciplinas.
 */
export const ScrollToTopFab: React.FC = () => {
  const [visible, setVisible] = React.useState(false);

  React.useEffect(() => {
    const mainEl = document.querySelector("main");

    const updateVisibility = () => {
      const scrollTop = Math.max(mainEl?.scrollTop ?? 0, window.scrollY ?? 0);
      setVisible(scrollTop > SCROLL_THRESHOLD_PX);
    };

    updateVisibility();
    mainEl?.addEventListener("scroll", updateVisibility, { passive: true });
    window.addEventListener("scroll", updateVisibility, { passive: true });

    return () => {
      mainEl?.removeEventListener("scroll", updateVisibility);
      window.removeEventListener("scroll", updateVisibility);
    };
  }, []);

  const handleScrollToTop = () => {
    const mainEl = document.querySelector("main");
    if (mainEl) {
      mainEl.scrollTo({ top: 0, behavior: "smooth" });
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <AnimatePresence>
      {visible ? (
        <motion.div
          key="scroll-to-top-fab"
          initial={{ opacity: 0, scale: 0.82, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.82, y: 12 }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          className="fixed z-30 right-4 bottom-[calc(5rem+env(safe-area-inset-bottom))] md:bottom-4 md:right-[4.5rem]"
        >
          <FloatingActionButton
            icon={ArrowUp}
            variant="outline"
            onClick={handleScrollToTop}
            aria-label="Voltar para o topo"
            title="Voltar para o topo"
            className="static"
          />
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
};
