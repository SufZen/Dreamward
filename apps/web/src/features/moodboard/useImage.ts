import { useEffect, useState } from 'react';

/** Media paths are relative to the current account. Never reuse them across sessions. */
export function useImage(src: string | undefined): HTMLImageElement | undefined {
  const [loaded, setLoaded] = useState<{ src: string; img: HTMLImageElement }>();

  useEffect(() => {
    if (!src) return;
    const el = new window.Image();
    el.crossOrigin = 'anonymous';
    el.onload = () => setLoaded({ src, img: el });
    el.src = src;
    return () => { el.onload = null; };
  }, [src]);

  return loaded && loaded.src === src ? loaded.img : undefined;
}

/** Promise variant used by the exporter. */
export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const el = new window.Image();
    el.crossOrigin = 'anonymous';
    el.onload = () => resolve(el);
    el.onerror = reject;
    el.src = src;
  });
}
