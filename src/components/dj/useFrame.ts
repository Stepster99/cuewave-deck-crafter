import { useEffect, useRef } from "react";
import { onFrame } from "@/app/loop";

/** Runs a callback on every animation frame of the engine loop (no React re-render). */
export function useFrame(cb: () => void) {
  const ref = useRef(cb);
  useEffect(() => {
    ref.current = cb;
  });
  useEffect(() => onFrame(() => ref.current()), []);
}

/** Writes text into an element only when it changed. */
export function setText(el: HTMLElement | null, text: string) {
  if (el && el.textContent !== text) el.textContent = text;
}
