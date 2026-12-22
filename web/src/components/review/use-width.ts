import { useCallback, useState } from "react";

/**
 * Width of a container in real pixels. Charts use it as their own coordinate
 * width (one unit = one pixel), so labels keep their size on every screen.
 */
export function useWidth(initial: number, minimum = 260): [(node: HTMLElement | null) => (() => void) | undefined, number] {
  const [width, setWidth] = useState(initial);
  const ref = useCallback((node: HTMLElement | null) => {
    if (!node) return;
    const apply = () => { if (node.clientWidth) setWidth(Math.max(minimum, Math.round(node.clientWidth))); };
    apply();
    const observer = new ResizeObserver(apply);
    observer.observe(node);
    return () => observer.disconnect();
  }, [minimum]);
  return [ref, width];
}
