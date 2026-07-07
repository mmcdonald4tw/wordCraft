import type { Engine } from './engine';

/**
 * The single heartbeat: one engine tick per second. Pauses while the tab is
 * hidden — single-player time simply stops, no offline catch-up.
 */
export function startClock(engine: Engine): () => void {
  let id: ReturnType<typeof setInterval> | null = setInterval(() => engine.tick(), 1000);

  const onVisibility = () => {
    if (document.hidden) {
      if (id !== null) clearInterval(id);
      id = null;
    } else if (id === null) {
      id = setInterval(() => engine.tick(), 1000);
    }
  };
  document.addEventListener('visibilitychange', onVisibility);

  return () => {
    if (id !== null) clearInterval(id);
    document.removeEventListener('visibilitychange', onVisibility);
  };
}
