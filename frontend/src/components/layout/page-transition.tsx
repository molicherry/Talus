import { useLayoutEffect, useRef, type ReactNode } from "react";
import { useLocation, useNavigationType } from "react-router-dom";

// Keep the outlet mounted. Changing a tab, a query string or a layout preference
// must not restart a terminal or discard an in-progress form.
export function PageTransition({ children }: { children: ReactNode }) {
  const { pathname, hash } = useLocation();
  const action = useNavigationType();
  const previousPath = useRef(pathname);
  const container = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    // In-page links and browser history retain their own scrolling behavior.
    if (previousPath.current !== pathname && !hash && action !== "POP") window.scrollTo(0, 0);
    previousPath.current = pathname;
  }, [action, hash, pathname]);

  useLayoutEffect(() => {
    const element = container.current;
    if (!element?.animate || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // Keep touch controls and hash destinations at their final position during the fade.
    const fadeOnly = Boolean(window.location.hash) || window.matchMedia("(pointer: coarse)").matches;
    const start = fadeOnly ? "none" : "translateY(6px)";
    const animation = element.animate(
      [{ opacity: 0.35, transform: start }, { opacity: 1, transform: "none" }],
      { duration: 200, easing: "cubic-bezier(0.2, 0.75, 0.25, 1)" },
    );
    return () => animation.cancel();
  }, [pathname]);

  return <div ref={container} className="page-content min-w-0">{children}</div>;
}
