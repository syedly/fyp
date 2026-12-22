/**
 * Pointer tilt for cards (3D depth). One delegated listener, no per-component code: any stat card, dashboard hero art or
 * element with data-tilt leans toward the mouse and gets a soft light spot (CSS in motion.css). Mouse only; skipped on
 * touch screens and for people who prefer reduced motion.
 */
const TARGETS = '[data-tilt], .feham-stat, .stu-courses-stats > *, .tcourse-stats > *, .mrg-stats > *, .tdash-hero-art, .tdash-course-card, .stu-course-card';
const MAX = 7; // degrees

export function initMotion() {
  if (typeof window === 'undefined') return;
  const fine = window.matchMedia('(hover: hover) and (pointer: fine)');
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  if (!fine.matches || calm.matches) return;
  let frame = 0;
  let active = null;

  const reset = (el) => { el.classList.remove('is-tilting'); el.style.setProperty('--rx', '0deg'); el.style.setProperty('--ry', '0deg'); };

  document.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    const el = e.target instanceof Element ? e.target.closest(TARGETS) : null;
    if (active && active !== el) { reset(active); active = null; }
    if (!el) return;
    if (!el.hasAttribute('data-tilt')) el.setAttribute('data-tilt', '');
    active = el;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      const r = el.getBoundingClientRect();
      const px = (e.clientX - r.left) / r.width;
      const py = (e.clientY - r.top) / r.height;
      // Big elements tilt less so they never feel wobbly.
      const k = Math.min(1, 320 / Math.max(r.width, r.height));
      el.classList.add('is-tilting');
      el.style.setProperty('--ry', `${((px - 0.5) * 2 * MAX * k).toFixed(2)}deg`);
      el.style.setProperty('--rx', `${((0.5 - py) * 2 * MAX * k).toFixed(2)}deg`);
      el.style.setProperty('--mx', `${(px * 100).toFixed(1)}%`);
      el.style.setProperty('--my', `${(py * 100).toFixed(1)}%`);
    });
  }, { passive: true });

  // Only when the mouse leaves the whole page (moving between cards is handled in pointermove above).
  document.documentElement.addEventListener('mouseleave', () => { if (active) { reset(active); active = null; } });
  window.addEventListener('blur', () => { if (active) { reset(active); active = null; } });
}
