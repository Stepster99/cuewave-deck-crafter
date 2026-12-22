import { useEffect, useState } from "react";

/** Smallest layout that still fits everything; larger windows scale up a little. */
const BASE = { w: 1440, h: 820 };

const calc = (base = BASE) => {
  const W = window.innerWidth;
  const H = window.innerHeight;
  const z = Math.min(1.3, Math.max(0.5, Math.min(W / base.w, H / base.h)));
  return { zoom: z, width: W / z, height: H / z };
};

/** Scales a full-window view so it always fits the window exactly: nothing needs scrolling. */
export function useFitScreen(base = BASE) {
  const [fit, setFit] = useState(() => calc(base));
  useEffect(() => {
    const on = () => setFit(calc(base));
    window.addEventListener("resize", on);
    document.documentElement.style.overflow = "hidden";
    return () => window.removeEventListener("resize", on);
  }, [base]);
  return fit;
}
