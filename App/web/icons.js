/* Inline icon set — Lucide geometry, single 1.75 stroke weight, 24-grid.
   One family so everything stays optically consistent. */
const ICONS = {
  home:     '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9.5"/>',
  check:    '<path d="M20 6 9 17l-5-5"/>',
  journal:  '<path d="M4 4a2 2 0 0 1 2-2h12v18H6a2 2 0 0 0-2 2z"/><path d="M8 7h7M8 11h7"/>',
  project:  '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M9 4v16"/>',
  goal:     '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.4"/>',
  meeting:  '<path d="M8 2v3M16 2v3"/><rect x="3.5" y="5" width="17" height="16" rx="2"/><path d="M3.5 10h17"/>',
  contact:  '<circle cx="12" cy="8" r="3.6"/><path d="M5 20a7 7 0 0 1 14 0"/>',
  search:   '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.2-3.2"/>',
  refresh:  '<path d="M3 12a9 9 0 0 1 15-6.7L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15 6.7L3 16"/><path d="M3 21v-5h5"/>',
  flag:     '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
  clock:    '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  layers:   '<path d="M12 3 3 8l9 5 9-5-9-5z"/><path d="M3 13l9 5 9-5"/>',
  close:    '<path d="M6 6l12 12M18 6 6 18"/>',
  enter:    '<path d="M9 10l-4 4 4 4"/><path d="M5 14h11a4 4 0 0 0 4-4V6"/>',
  arrow:    '<path d="M5 12h13M13 6l6 6-6 6"/>',
  spark:    '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M18 6l-2.5 2.5M8.5 15.5 6 18"/>',
  activity: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
  hire:     '<path d="M15.5 20a5.5 5.5 0 0 0-11 0"/><circle cx="10" cy="8" r="3.4"/><path d="M18 7.5v5M15.5 10h5"/>',
  chevron:  '<path d="M9 6l6 6-6 6"/>',
  chevronLeft: '<path d="M15 6l-6 6 6 6"/>',
  target:   '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r=".6" fill="currentColor" stroke="none"/>',
  trend:    '<path d="M3 17l6-6 4 4 7-7"/><path d="M17 8h4v4"/>',
  heart:    '<path d="M12 20s-7-4.4-9.3-8.2C1.2 9.1 2.3 6 5.2 5.3 7 4.9 8.9 5.6 12 8.4c3.1-2.8 5-3.5 6.8-3.1 2.9.7 4 3.8 2.5 6.5C19 15.6 12 20 12 20z"/>',
  doc:      '<path d="M7 3h7l5 5v13a0 0 0 0 1 0 0H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M14 3v5h5"/><path d="M9 13h6M9 17h4"/>',
  milestone:'<path d="M5 21V4M5 4h11l-2 3.5L16 11H5"/>',
  overview: '<rect x="3" y="3" width="7" height="7" rx="1.6"/><rect x="14" y="3" width="7" height="7" rx="1.6"/><rect x="3" y="14" width="7" height="7" rx="1.6"/><rect x="14" y="14" width="7" height="7" rx="1.6"/>',
  folder:   '<path d="M3 7a2 2 0 0 1 2-2h4.2l1.8 2H19a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  plus:     '<path d="M12 5v14M5 12h14"/>',
  edit:     '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  trash:    '<path d="M4 7h16"/><path d="M6 7l1 13a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-13"/><path d="M9.5 7V4.5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1V7"/><path d="M10 11v6M14 11v6"/>',
  sidebar:  '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18"/>',
  moreH:    '<circle cx="5" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.6" fill="currentColor" stroke="none"/>',
  peekSide:   '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/>',
  peekCenter: '<rect x="4" y="5" width="16" height="14" rx="2"/>',
  peekFull:   '<path d="M4 9V5a1 1 0 0 1 1-1h4"/><path d="M15 4h4a1 1 0 0 1 1 1v4"/><path d="M20 15v4a1 1 0 0 1-1 1h-4"/><path d="M9 20H5a1 1 0 0 1-1-1v-4"/>',
  extLink:    '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  calendar:   '<rect x="3" y="4.5" width="18" height="16" rx="2"/><path d="M8 2.5v4M16 2.5v4M3 9.5h18"/>',
  send:       '<path d="M4 12 20 4 13 20l-2-7-7-1z"/>',
};
function icon(name, cls = "ic") {
  return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ""}</svg>`;
}

/* Linear-style status glyphs: colored circles that read the workflow at a glance. */
const STATUS_META = {
  pending:     { label: "Todo",        color: "var(--slate-9)"  },
  in_progress: { label: "In Progress", color: "var(--amber-9)"  },
  blocked:     { label: "Blocked",     color: "var(--red-9)"    },
  done:        { label: "Done",        color: "var(--accent-9)" },
  cancelled:   { label: "Cancelled",   color: "var(--slate-8)"  },
};
function statusIcon(status, size = 14) {
  const m = STATUS_META[status] || STATUS_META.pending;
  const c = m.color;
  let inner = "";
  if (status === "pending") {
    inner = `<circle cx="12" cy="12" r="8" fill="none" stroke="${c}" stroke-width="2"/>`;
  } else if (status === "in_progress") {
    inner = `<circle cx="12" cy="12" r="8" fill="none" stroke="${c}" stroke-width="2"/>
             <path d="M12 12 L12 4 A8 8 0 0 1 12 20 Z" fill="${c}"/>`;
  } else if (status === "blocked") {
    inner = `<circle cx="12" cy="12" r="8" fill="none" stroke="${c}" stroke-width="2"/>
             <rect x="8.5" y="8.5" width="7" height="7" rx="1.5" fill="${c}"/>`;
  } else if (status === "done") {
    inner = `<circle cx="12" cy="12" r="8.5" fill="${c}"/>
             <path d="M8.3 12.2 11 15l4.7-5.5" fill="none" stroke="var(--on-accent)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`;
  } else if (status === "cancelled") {
    inner = `<circle cx="12" cy="12" r="8" fill="none" stroke="${c}" stroke-width="2"/>
             <path d="M9 9l6 6M15 9l-6 6" stroke="${c}" stroke-width="2" stroke-linecap="round"/>`;
  }
  return `<svg class="st-glyph" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true">${inner}</svg>`;
}

/* Linear-style priority bars: ascending fill communicates level without words. */
function priorityIcon(priority, size = 14) {
  const level = { high: 3, normal: 2, low: 1 }[priority] || 0;
  const bars = [[6, 14, 6], [10.4, 10, 10], [14.8, 7, 13]]; // x, height, y
  const rects = bars.map((b, i) => {
    const on = i < level;
    return `<rect x="${b[0]}" y="${b[2]}" width="3.2" height="${b[1]}" rx="1"
      fill="${on ? "var(--slate-11)" : "var(--slate-6)"}"/>`;
  }).join("");
  return `<svg class="pr-glyph" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true">${rects}</svg>`;
}
