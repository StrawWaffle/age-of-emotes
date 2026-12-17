/**
 * Fullscreen on a phone, Android shows the status bar and the navigation buttons for a
 * few seconds when you swipe from an edge, and Chrome shrinks the page while they're up:
 * the whole board would lay itself out again, twice. Like a native game, the page keeps
 * its full size instead and the bars draw over it. A real change (the other orientation,
 * split screen, leaving fullscreen) still resizes it.
 */
export function holdViewport() {
  const root = document.documentElement;
  let held: { w: number; h: number } | null = null;
  const release = () => {
    held = null;
    root.classList.remove('held');
    root.style.removeProperty('--app-w');
    root.style.removeProperty('--app-h');
  };
  const update = () => {
    const full = !!document.fullscreenElement || matchMedia('(display-mode: fullscreen)').matches;
    if (!full || !matchMedia('(pointer: coarse)').matches) { release(); return; }
    const w = innerWidth;
    const h = innerHeight;
    const turned = held && held.w > held.h !== w > h;
    // The bars take a strip along one edge (well under a fifth of the screen); anything
    // bigger, or the page growing, is a real new size.
    const bars = held && !turned && w <= held.w && h <= held.h && w > held.w * 0.8 && h > held.h * 0.8;
    if (!bars) held = { w, h };
    root.classList.add('held');
    root.style.setProperty('--app-w', `${held!.w}px`);
    root.style.setProperty('--app-h', `${held!.h}px`);
  };
  addEventListener('resize', update);
  document.addEventListener('fullscreenchange', update);
  matchMedia('(display-mode: fullscreen)').addEventListener?.('change', update);
  update();
}
