/**
 * Phone helpers shared by every page, so no screen needs its own code. The look is in mobile.css.
 *
 * 1. Tables with four or more columns become cards on phones: each cell gets its column's heading (data-label), and the
 *    table gets data-cards. Smaller tables get data-fit: they stay tables and fit the screen.
 * 2. Tab bars that scroll sideways keep the open tab in view.
 *
 * Timetable sheets, availability grids and tables inside AI replies draw themselves and are left alone.
 */
const PHONE = '(max-width: 640px)';
const NARROW = '(max-width: 1023px)';
const SKIP = '.tts-table, .tt-avail, .feham-ai-panel table, [data-no-cards]';
const BARS = '.hub-tabs, .feham-tabs, .tcourse-tabs, .tstud-tabs, .tclasses-tabs, .afac-tabs';
const OPEN_TAB = '[aria-selected="true"], [aria-current="page"], .is-active';
const LONG = 26; // characters: a longer value takes the whole width of the card

const words = (el) => {
  const parts = [];
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) { const t = walk.currentNode.nodeValue.trim(); if (t) parts.push(t); }
  return parts.join(' ');
};
const set = (el, name, value) => {
  if (value == null) { if (el.hasAttribute(name)) el.removeAttribute(name); } else if (el.getAttribute(name) !== value) el.setAttribute(name, value);
};
const only = (el, selector) => el.querySelector(selector) && !words(el);

function labelTable(table) {
  const heads = [...(table.tHead?.rows[0]?.cells || [])];
  if (!heads.length) return;
  if (heads.length < 4) { set(table, 'data-fit', ''); return; }
  const labels = heads.map(words);
  set(table, 'data-cards', '');
  set(table, 'role', 'table');
  for (const body of table.tBodies) {
    set(body, 'role', 'rowgroup');
    for (const row of body.rows) {
      set(row, 'role', 'row');
      let column = 0;
      let titled = false;
      for (const cell of row.cells) {
        const label = labels[column] || '';
        const last = column === heads.length - 1;
        set(cell, 'role', 'cell');
        let kind = '';
        if (cell.colSpan > 1 && !label) kind = 'full';
        else if (cell.colSpan >= heads.length) kind = 'full';
        else if (only(cell, 'input[type="checkbox"]')) kind = 'check';
        else if (!titled) { kind = 'title'; titled = true; } else if (last && (!label || /^(actions?|review|details)$/i.test(label)) && cell.querySelector('button, a')) kind = 'actions';
        else if (cell.querySelector('input:not([type="checkbox"]), textarea, select, .tt-progress') || words(cell).length > LONG) kind = 'wide';
        if (last && /^actions?$/i.test(label) && words(cell) === '—') kind = 'none'; // nothing this account may do here
        if (!kind && !words(cell) && !cell.querySelector('button, a, input, img, svg, [class]')) kind = 'none';
        set(cell, 'data-cell', kind || 'half');
        set(cell, 'data-label', label || null);
        column += cell.colSpan;
      }
    }
  }
}

const centred = new WeakMap(); // tab bar → the tab (and its position) last brought into view
function centreTab(bar) {
  const tab = bar.querySelector(OPEN_TAB);
  if (!tab || bar.scrollWidth <= bar.clientWidth + 1) return;
  const mark = `${tab.textContent}|${tab.offsetLeft}|${bar.clientWidth}`;
  if (centred.get(bar) === mark) return; // the user may have scrolled the bar since: leave it there
  centred.set(bar, mark);
  const b = bar.getBoundingClientRect();
  const t = tab.getBoundingClientRect();
  bar.scrollLeft += t.left - b.left - (b.width - t.width) / 2;
}

export function initMobileLayout() {
  if (typeof window === 'undefined' || !window.MutationObserver) return;
  const phone = window.matchMedia(PHONE);
  const narrow = window.matchMedia(NARROW);
  let timer = 0;

  const run = () => {
    timer = 0;
    if (phone.matches) for (const t of document.querySelectorAll('table')) if (!t.matches(SKIP)) labelTable(t);
    if (narrow.matches) document.querySelectorAll(BARS).forEach(centreTab);
  };
  // At most once every 60 ms, however often the page changes (an AI reply being written changes it constantly).
  const soon = () => { if (!timer) timer = window.setTimeout(run, 60); };

  const observer = new MutationObserver(soon);
  const start = () => {
    observer.disconnect();
    if (!narrow.matches) return;
    observer.observe(document.documentElement, {
      childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['aria-selected', 'data-text-size'],
    });
    soon();
  };
  start();
  narrow.addEventListener('change', start);
  phone.addEventListener('change', soon);
  window.addEventListener('resize', soon);
  document.fonts?.ready?.then(soon);
}
