// Vector SVG Icon Library (Zero Emojis - Crisp SVGs + Kahoot Shapes)
(function () {
  function getDim(cls, defaultPx = 24) {
    if (!cls) return defaultPx;
    if (cls.includes('w-3.5') || cls.includes('w-3')) return 14;
    if (cls.includes('w-4')) return 16;
    if (cls.includes('w-5')) return 20;
    if (cls.includes('w-6')) return 24;
    if (cls.includes('w-7')) return 28;
    if (cls.includes('w-8')) return 32;
    if (cls.includes('w-10')) return 40;
    if (cls.includes('w-12')) return 48;
    if (cls.includes('w-16')) return 64;
    return defaultPx;
  }

  function svgWrap(content, cls = 'w-6 h-6', isFill = false, strokeW = '2') {
    const px = getDim(cls, 24);
    const fillAttr = isFill ? 'fill="currentColor"' : 'fill="none"';
    const strokeAttr = isFill
      ? ''
      : `stroke="currentColor" stroke-width="${strokeW}" stroke-linecap="round" stroke-linejoin="round"`;
    return `<svg class="${cls}" width="${px}" height="${px}" style="width:${px}px;height:${px}px;max-width:${px}px;max-height:${px}px;flex-shrink:0;display:inline-block;vertical-align:middle;" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" ${fillAttr} ${strokeAttr}>${content}</svg>`;
  }

  const Icons = {
    trophy: (cls = 'w-6 h-6') => svgWrap(`
      <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/>
      <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/>
      <path d="M4 22h16"/>
      <path d="M10 14.66V17c0 .55-.45 1-1 1H8c-.55 0-1 .45-1 1v1c0 .55.45 1 1 1h8c.55 0 1-.45 1-1v-1c0-.55-.45-1-1-1h-1c-.55 0-1-.45-1-1v-2.34"/>
      <path d="M18 4H6v7a6 6 0 0 0 12 0V4z"/>
    `, cls),

    crown: (cls = 'w-6 h-6') => svgWrap(`
      <path d="m2 4 3 12h14l3-12-6 7-4-7-4 7-6-7zm3 16h14"/>
    `, cls, false, '2.2'),

    medal1: (cls = 'w-6 h-6') => {
      const px = getDim(cls, 24);
      return `<svg class="${cls}" width="${px}" height="${px}" style="width:${px}px;height:${px}px;flex-shrink:0;display:inline-block;vertical-align:middle;" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">
        <circle cx="12" cy="14" r="7" fill="#FFBD3E" stroke="#D97706" stroke-width="1.5"/>
        <path d="M8.2 2.5 L12 9 L6.5 9 Z" fill="#E21B3C"/>
        <path d="M15.8 2.5 L12 9 L17.5 9 Z" fill="#286EDD"/>
        <text x="12" y="16.5" font-size="7" font-weight="900" font-family="sans-serif" fill="#2A1A00" text-anchor="middle">1º</text>
      </svg>`;
    },

    medal2: (cls = 'w-6 h-6') => {
      const px = getDim(cls, 24);
      return `<svg class="${cls}" width="${px}" height="${px}" style="width:${px}px;height:${px}px;flex-shrink:0;display:inline-block;vertical-align:middle;" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">
        <circle cx="12" cy="14" r="7" fill="#CBD5E1" stroke="#64748B" stroke-width="1.5"/>
        <path d="M8.2 2.5 L12 9 L6.5 9 Z" fill="#E21B3C"/>
        <path d="M15.8 2.5 L12 9 L17.5 9 Z" fill="#286EDD"/>
        <text x="12" y="16.5" font-size="7" font-weight="900" font-family="sans-serif" fill="#0F172A" text-anchor="middle">2º</text>
      </svg>`;
    },

    medal3: (cls = 'w-6 h-6') => {
      const px = getDim(cls, 24);
      return `<svg class="${cls}" width="${px}" height="${px}" style="width:${px}px;height:${px}px;flex-shrink:0;display:inline-block;vertical-align:middle;" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">
        <circle cx="12" cy="14" r="7" fill="#F97316" stroke="#C2410C" stroke-width="1.5"/>
        <path d="M8.2 2.5 L12 9 L6.5 9 Z" fill="#E21B3C"/>
        <path d="M15.8 2.5 L12 9 L17.5 9 Z" fill="#286EDD"/>
        <text x="12" y="16.5" font-size="7" font-weight="900" font-family="sans-serif" fill="#FFFFFF" text-anchor="middle">3º</text>
      </svg>`;
    },

    // Kahoot geometric shapes
    shapeA: (cls = 'w-5 h-5') => svgWrap('<polygon points="12 4 21 20 3 20"/>', cls, true),
    shapeB: (cls = 'w-5 h-5') => svgWrap('<polygon points="12 2.5 21.5 12 12 21.5 2.5 12"/>', cls, true),
    shapeC: (cls = 'w-5 h-5') => svgWrap('<circle cx="12" cy="12" r="8.5"/>', cls, true),
    shapeD: (cls = 'w-5 h-5') => svgWrap('<rect x="4" y="4" width="16" height="16" rx="2"/>', cls, true),

    timer: (cls = 'w-6 h-6') => svgWrap('<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>', cls),
    check: (cls = 'w-6 h-6') => svgWrap('<polyline points="20 6 9 17 4 12"/>', cls, false, '2.5'),
    cross: (cls = 'w-6 h-6') => svgWrap('<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>', cls, false, '2.5'),
    play: (cls = 'w-6 h-6') => svgWrap('<polygon points="5 3 19 12 5 21 5 3"/>', cls, true),
    pause: (cls = 'w-6 h-6') => svgWrap('<rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/>', cls, true),
    stop: (cls = 'w-6 h-6') => svgWrap('<rect x="4" y="4" width="16" height="16" rx="2"/>', cls, true),
    send: (cls = 'w-6 h-6') => svgWrap('<line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>', cls),
    users: (cls = 'w-6 h-6') => svgWrap('<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>', cls),
    userX: (cls = 'w-5 h-5') => svgWrap('<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><line x1="17" y1="8" x2="22" y2="13"/><line x1="22" y1="8" x2="17" y2="13"/>', cls),
    flame: (cls = 'w-4 h-4') => svgWrap('<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"/>', cls, true),
    shield: (cls = 'w-6 h-6') => svgWrap('<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>', cls),
    sparkles: (cls = 'w-6 h-6') => svgWrap('<path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z"/>', cls),
    rotateCcw: (cls = 'w-6 h-6') => svgWrap('<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>', cls),
    chevronRight: (cls = 'w-6 h-6') => svgWrap('<polyline points="9 18 15 12 9 6"/>', cls),
    plus: (cls = 'w-6 h-6') => svgWrap('<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>', cls, false, '2.5'),
    pencil: (cls = 'w-6 h-6') => svgWrap('<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/><path d="m15 5 4 4"/>', cls),
    trash: (cls = 'w-6 h-6') => svgWrap('<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/>', cls),
    screen: (cls = 'w-6 h-6') => svgWrap('<rect x="2" y="3" width="20" height="14" rx="2" ry="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/>', cls),
    smartphone: (cls = 'w-6 h-6') => svgWrap('<rect x="5" y="2" width="14" height="20" rx="2" ry="2"/><line x1="12" y1="18" x2="12.01" y2="18"/>', cls),
    logout: (cls = 'w-5 h-5') => svgWrap('<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>', cls),
    copy: (cls = 'w-4 h-4') => svgWrap('<rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>', cls),
    link: (cls = 'w-4 h-4') => svgWrap('<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>', cls),
    party: (cls = 'w-6 h-6') => svgWrap('<path d="M5.8 11.3 2 22l10.7-3.79"/><path d="M4 3h.01"/><path d="M22 8h.01"/><path d="M15 2h.01"/><path d="M22 20h.01"/><path d="m22 2-2.24.75a2.9 2.9 0 0 0-1.96 3.12v0c.1.86-.57 1.63-1.45 1.63h-.38c-.86 0-1.6.6-1.76 1.44L14 10"/>', cls)
  };

  if (typeof window !== 'undefined') {
    window.Icons = Icons;
  }
})();
