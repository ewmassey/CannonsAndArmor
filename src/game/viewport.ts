import type Phaser from 'phaser';

/**
 * The game is always landscape. When a phone or tablet is held upright (or its rotation lock is
 * on), the whole game is drawn turned 90° clockwise, so it reads correctly once the device is
 * turned on its side. iPhones offer no way to lock a web page's orientation, hence the CSS route.
 */
export function isRotated(): boolean {
  return window.innerHeight > window.innerWidth && window.matchMedia('(pointer: coarse)').matches;
}

/** Size of the game's view in CSS pixels (landscape on touch devices). */
export function viewSize(): { w: number; h: number } {
  const w = window.innerWidth;
  const h = window.innerHeight;
  return isRotated() ? { w: h, h: w } : { w, h };
}

/** Turn the #game element to match the device. Call whenever the window changes size. */
export function layoutView(): void {
  const el = document.getElementById('game');
  if (!el) return;
  const { w, h } = viewSize();
  el.style.width = `${w}px`;
  el.style.height = `${h}px`;
  // local (x, y) -> page (innerWidth - y, x)
  el.style.transform = isRotated() ? `translateX(${window.innerWidth}px) rotate(90deg)` : '';
  document.body.classList.toggle('rotated', isRotated());
}

/** Safe-area insets (notch / home bar) as seen by the game, in CSS pixels. */
export function safeInsets(): { top: number; right: number; bottom: number; left: number } {
  const el = document.getElementById('safe');
  if (!el) return { top: 0, right: 0, bottom: 0, left: 0 };
  const r = el.getBoundingClientRect();
  const page = { top: r.top, left: r.left, right: window.innerWidth - r.right, bottom: window.innerHeight - r.bottom };
  return isRotated() ? { left: page.top, top: page.right, right: page.bottom, bottom: page.left } : page;
}

/** Phaser assumes an unrotated canvas; map touches into the turned view ourselves. */
export function installPointerMapping(game: Phaser.Game, dpr: number): void {
  const input = game.input;
  const original = input.transformPointer.bind(input);
  input.transformPointer = (pointer, pageX, pageY, wasMove) => {
    if (!isRotated()) {
      original(pointer, pageX, pageY, wasMove);
      return;
    }
    pointer.prevPosition.copy(pointer.position);
    pointer.position.set((pageY - window.scrollY) * dpr, (window.innerWidth - (pageX - window.scrollX)) * dpr);
  };
}
