/* ==========================================================================
   فقيه تيوب (Faqieh Tube) — Bespoke Animated 3D Icon Engine
   File: /assets/ft_3d_icons.js
   20 Multi-Layered Isometric/Extruded 3D Islamic Academy SVG Icons with
   Interactive Mouse-Tilt Physics, Moving Specular Sheen & Auto-Hydration.
   ========================================================================== */
(() => {
  const ICON_NAMES = [
    "quran-kitab",
    "scholar-turban",
    "broadcast-minaret",
    "playlist-layers",
    "shorts-bolt",
    "kunashah-scroll",
    "mic-waveform",
    "compass-topics",
    "path-milestone",
    "citation-seal",
    "scissors-clip",
    "pdf-doc",
    "verified-shield",
    "rust-gear",
    "search-lens",
    "heart-gem",
    "clock-history",
    "trophy-star",
    "teleprompter-eye",
    "mini-player-orb",
  ];

  const ALIASES = {
    kitab: "quran-kitab",
    quran: "quran-kitab",
    book: "quran-kitab",
    scholar: "scholar-turban",
    speaker: "scholar-turban",
    turban: "scholar-turban",
    channel: "broadcast-minaret",
    minaret: "broadcast-minaret",
    broadcast: "broadcast-minaret",
    playlist: "playlist-layers",
    series: "playlist-layers",
    shorts: "shorts-bolt",
    kunashah: "kunashah-scroll",
    notebook: "kunashah-scroll",
    scroll: "kunashah-scroll",
    mic: "mic-waveform",
    audio: "mic-waveform",
    topics: "compass-topics",
    compass: "compass-topics",
    path: "path-milestone",
    paths: "path-milestone",
    milestone: "path-milestone",
    citation: "citation-seal",
    seal: "citation-seal",
    quote: "citation-seal",
    clip: "scissors-clip",
    scissors: "scissors-clip",
    pdf: "pdf-doc",
    doc: "pdf-doc",
    verified: "verified-shield",
    shield: "verified-shield",
    rust: "rust-gear",
    gear: "rust-gear",
    engine: "rust-gear",
    search: "search-lens",
    heart: "heart-gem",
    favorite: "heart-gem",
    history: "clock-history",
    clock: "clock-history",
    trophy: "trophy-star",
    star: "trophy-star",
    teleprompter: "teleprompter-eye",
    eye: "teleprompter-eye",
    "mini-player": "mini-player-orb",
    orb: "mini-player-orb",
  };

  function resolveName(raw) {
    const k = String(raw || "").trim().toLowerCase();
    if (ICON_NAMES.includes(k)) return k;
    return ALIASES[k] || "quran-kitab";
  }

  function ensureMasterDefs() {
    if (typeof document === "undefined" || !document.body) return;
    if (document.getElementById("ft-3d-svg-defs")) return;
    const holder = document.createElement("div");
    holder.id = "ft-3d-svg-defs";
    holder.setAttribute("aria-hidden", "true");
    holder.style.cssText =
      "position:absolute;width:0;height:0;overflow:hidden;pointer-events:none;";
    holder.innerHTML = `
      <svg xmlns="http://www.w3.org/2000/svg" width="0" height="0">
        <defs>
          <!-- Ambient Ground Shadow -->
          <radialGradient id="ft3d-ground-shadow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stop-color="#022c22" stop-opacity="0.58"/>
            <stop offset="62%" stop-color="#064e3b" stop-opacity="0.22"/>
            <stop offset="100%" stop-color="#064e3b" stop-opacity="0"/>
          </radialGradient>

          <!-- Extruded Plinth Side & Top -->
          <linearGradient id="ft3d-plinth-side" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#042f24"/>
            <stop offset="50%" stop-color="#064e3b"/>
            <stop offset="100%" stop-color="#021c15"/>
          </linearGradient>
          <linearGradient id="ft3d-plinth-top" x1="15%" y1="5%" x2="85%" y2="95%">
            <stop offset="0%" stop-color="#145a47"/>
            <stop offset="55%" stop-color="#083c2e"/>
            <stop offset="100%" stop-color="#05271e"/>
          </linearGradient>

          <!-- Primary Emerald / Jade 3D Faces -->
          <linearGradient id="ft3d-emerald-face" x1="12%" y1="6%" x2="88%" y2="94%">
            <stop offset="0%" stop-color="#6ee7b7"/>
            <stop offset="38%" stop-color="#10b981"/>
            <stop offset="82%" stop-color="#047857"/>
            <stop offset="100%" stop-color="#064e3b"/>
          </linearGradient>
          <linearGradient id="ft3d-emerald-deep" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#065f46"/>
            <stop offset="100%" stop-color="#022c22"/>
          </linearGradient>

          <!-- Antique Islamic Gold 3D Faces -->
          <linearGradient id="ft3d-gold-face" x1="10%" y1="5%" x2="90%" y2="95%">
            <stop offset="0%" stop-color="#fef3c7"/>
            <stop offset="28%" stop-color="#f5d061"/>
            <stop offset="68%" stop-color="#d4af37"/>
            <stop offset="100%" stop-color="#8c620a"/>
          </linearGradient>
          <linearGradient id="ft3d-gold-deep" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#a67812"/>
            <stop offset="100%" stop-color="#5c3f04"/>
          </linearGradient>
          <linearGradient id="ft3d-gold-emerald-stroke" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#f5d061"/>
            <stop offset="50%" stop-color="#10b981"/>
            <stop offset="100%" stop-color="#d4af37"/>
          </linearGradient>

          <!-- Warm Parchment Ivory Pages -->
          <linearGradient id="ft3d-ivory-face" x1="10%" y1="0%" x2="90%" y2="100%">
            <stop offset="0%" stop-color="#ffffff"/>
            <stop offset="55%" stop-color="#fef9e7"/>
            <stop offset="100%" stop-color="#e9d8a6"/>
          </linearGradient>

          <!-- Crimson / Gem Accent for Heart & Seals -->
          <linearGradient id="ft3d-gem-face" x1="15%" y1="10%" x2="85%" y2="92%">
            <stop offset="0%" stop-color="#fda4af"/>
            <stop offset="40%" stop-color="#e11d48"/>
            <stop offset="100%" stop-color="#881337"/>
          </linearGradient>

          <!-- Frosted Glassmorphic Specular Surface -->
          <linearGradient id="ft3d-glass-frost" x1="0%" y1="0%" x2="80%" y2="100%">
            <stop offset="0%" stop-color="#ffffff" stop-opacity="0.58"/>
            <stop offset="45%" stop-color="#d1fae5" stop-opacity="0.20"/>
            <stop offset="100%" stop-color="#10b981" stop-opacity="0.06"/>
          </linearGradient>

          <!-- Radial Core Glow -->
          <radialGradient id="ft3d-aura-glow" cx="50%" cy="45%" r="50%">
            <stop offset="0%" stop-color="#fde68a" stop-opacity="0.85"/>
            <stop offset="55%" stop-color="#34d399" stop-opacity="0.32"/>
            <stop offset="100%" stop-color="#10b981" stop-opacity="0"/>
          </radialGradient>

          <!-- Soft 3D Elevation Drop Shadow Filter -->
          <filter id="ft3d-elevate" x="-20%" y="-20%" width="140%" height="150%">
            <feDropShadow dx="0" dy="3.2" stdDeviation="2.4" flood-color="#021c15" flood-opacity="0.48"/>
          </filter>
        </defs>
      </svg>
    `;
    document.body.prepend(holder);
  }

  /* Shared 3D Isometric Squircle Plinth Base */
  function squirclePlinth() {
    return `
      <ellipse class="ft-anim-shadow" cx="32" cy="57.5" rx="21" ry="4.5" fill="url(#ft3d-ground-shadow)"/>
      <!-- Extruded 3D Plinth Side -->
      <rect x="9" y="13.5" width="46" height="42" rx="14" fill="url(#ft3d-plinth-side)"/>
      <rect x="9" y="13.5" width="46" height="42" rx="14" fill="none" stroke="url(#ft3d-gold-deep)" stroke-width="0.9" stroke-opacity="0.7"/>
      <!-- Beveled Top Plinth Deck -->
      <rect x="9" y="9.5" width="46" height="42" rx="14" fill="url(#ft3d-plinth-top)" stroke="url(#ft3d-gold-emerald-stroke)" stroke-width="1.15"/>
      <!-- Inner Glass Specular Rim -->
      <rect x="11.2" y="11.5" width="41.6" height="38" rx="12" fill="none" stroke="#ffffff" stroke-opacity="0.2" stroke-width="0.8"/>
      <circle cx="32" cy="29" r="16" fill="url(#ft3d-aura-glow)" opacity="0.38"/>
    `;
  }

  /* Shared 3D Octagonal Rub-el-Hizb Scholarly Plinth Base */
  function octagonalPlinth() {
    return `
      <ellipse class="ft-anim-shadow" cx="32" cy="58" rx="21.5" ry="4.5" fill="url(#ft3d-ground-shadow)"/>
      <!-- Extruded 3D Octagon Base -->
      <polygon points="21,12 43,12 54,23 54,44 43,55 21,55 10,44 10,23" fill="url(#ft3d-plinth-side)" stroke="url(#ft3d-gold-deep)" stroke-width="1"/>
      <!-- Beveled Octagon Top Deck -->
      <polygon points="21,8.5 43,8.5 54,19.5 54,40.5 43,51.5 21,51.5 10,40.5 10,19.5" fill="url(#ft3d-plinth-top)" stroke="url(#ft3d-gold-face)" stroke-width="1.25"/>
      <polygon points="22.4,11 41.6,11 51.2,20.6 51.2,39.4 41.6,49 22.4,49 12.8,39.4 12.8,20.6" fill="none" stroke="#ffffff" stroke-opacity="0.22" stroke-width="0.75"/>
      <circle cx="32" cy="29" r="16" fill="url(#ft3d-aura-glow)" opacity="0.44"/>
    `;
  }

  /* 20 Bespoke Multi-Layered 3D SVG Artworks (viewBox="0 0 64 64") */
  const ARTWORKS = {
    /* 1. quran-kitab: Extruded 3D Open Mushaf on Golden Rehal Stand + Glowing Pages */
    "quran-kitab": () => `
      ${octagonalPlinth()}
      <g filter="url(#ft3d-elevate)">
        <!-- Golden Rehal (رحل) X-Stand -->
        <path d="M18 44 L29 34 L35 34 L46 44 L43 46.5 L32 37.5 L21 46.5 Z" fill="url(#ft3d-gold-deep)"/>
        <path d="M18 42.5 L29 32.5 L35 32.5 L46 42.5 L43.2 45 L32 36 L20.8 45 Z" fill="url(#ft3d-gold-face)"/>
        <!-- Extruded Emerald Leather Cover -->
        <path d="M14 22 C20 20 27 21.5 32 25 C37 21.5 44 20 50 22 L50 38.5 C44 36.5 37 38 32 41.5 C27 38 20 36.5 14 38.5 Z" fill="url(#ft3d-emerald-deep)"/>
        <!-- Open Ivory Parchment Pages -->
        <g class="ft-anim-float">
          <path d="M15.5 19.5 C21 17.5 27.5 19 32 22.5 L32 38.5 C27.5 35 21 33.8 15.5 35.5 Z" fill="url(#ft3d-ivory-face)" stroke="url(#ft3d-gold-face)" stroke-width="0.8"/>
          <path d="M48.5 19.5 C43 17.5 36.5 19 32 22.5 L32 38.5 C36.5 35 43 33.8 48.5 35.5 Z" fill="url(#ft3d-ivory-face)" stroke="url(#ft3d-gold-face)" stroke-width="0.8"/>
          <!-- Spine & Golden Script Lines -->
          <line x1="32" y1="22" x2="32" y2="39" stroke="url(#ft3d-gold-deep)" stroke-width="1.3"/>
          <path d="M19 24.5 Q24 23.5 28.5 25.5 M19 28.5 Q24 27.5 28.5 29.5 M19 32.2 Q24 31.2 28.5 33" stroke="#047857" stroke-width="1.2" stroke-linecap="round" fill="none"/>
          <path d="M45 24.5 Q40 23.5 35.5 25.5 M45 28.5 Q40 27.5 35.5 29.5 M45 32.2 Q40 31.2 35.5 33" stroke="#047857" stroke-width="1.2" stroke-linecap="round" fill="none"/>
          <!-- Floating Golden Noor Gem above Kitab -->
          <polygon class="ft-anim-pulse" points="32,11.5 34.4,15.5 32,19.5 29.6,15.5" fill="url(#ft3d-gold-face)"/>
        </g>
      </g>
    `,

    /* 2. scholar-turban: 3D Scholarly Mihrab Crest, Imama Turban Folds & Wisdom Halo */
    "scholar-turban": () => `
      ${octagonalPlinth()}
      <g filter="url(#ft3d-elevate)">
        <!-- Pulsing Golden Wisdom Halo -->
        <circle class="ft-anim-pulse" cx="32" cy="24" r="14.5" fill="none" stroke="url(#ft3d-gold-face)" stroke-width="1.2" stroke-dasharray="3 2.5"/>
        <!-- 3D Scholarly Robe Shoulders / Cloak -->
        <path d="M17 44 C18 36.5 24 33.5 32 33.5 C40 33.5 46 36.5 47 44 Z" fill="url(#ft3d-emerald-face)" stroke="url(#ft3d-gold-face)" stroke-width="1"/>
        <path d="M27.5 33.8 L32 43.5 L36.5 33.8" fill="none" stroke="url(#ft3d-gold-face)" stroke-width="1.4"/>
        <!-- Extruded 3D Scholarly Imama / Turban Dome -->
        <g class="ft-anim-float">
          <path d="M28.5 15 C28.5 12.2 35.5 12.2 35.5 15 L36 20 L28 20 Z" fill="url(#ft3d-emerald-face)" stroke="url(#ft3d-gold-face)" stroke-width="0.8"/>
          <ellipse cx="32" cy="24.5" rx="11.5" ry="7.2" fill="url(#ft3d-ivory-face)" stroke="#d4af37" stroke-width="0.9"/>
          <!-- Layered Turban Folds -->
          <path d="M21 24 C25 20.5 33 20.5 42.8 24.8" fill="none" stroke="#d4af37" stroke-width="1.15"/>
          <path d="M21.8 27.2 C27.5 24 36.5 24 42.2 27.2" fill="none" stroke="#047857" stroke-width="1.1" stroke-opacity="0.65"/>
          <path d="M24 29.8 C29 27.8 35 27.8 40 29.8" fill="none" stroke="#d4af37" stroke-width="1"/>
          <circle cx="32" cy="19.5" r="2.1" fill="url(#ft3d-gold-face)"/>
        </g>
      </g>
    `,

    /* 3. broadcast-minaret: Isometric 3D Minaret Spire & Dome + Animated Broadcast Rings */
    "broadcast-minaret": () => `
      ${squirclePlinth()}
      <g filter="url(#ft3d-elevate)">
        <!-- Concentric Animated Broadcast Waves -->
        <path class="ft-anim-pulse" d="M21 23 A13 13 0 0 1 21 11" fill="none" stroke="url(#ft3d-gold-face)" stroke-width="1.6" stroke-linecap="round"/>
        <path class="ft-anim-pulse" d="M43 11 A13 13 0 0 1 43 23" fill="none" stroke="url(#ft3d-gold-face)" stroke-width="1.6" stroke-linecap="round"/>
        <path class="ft-anim-pulse-delayed" d="M17 26 A18 18 0 0 1 17 8" fill="none" stroke="#34d399" stroke-width="1.3" stroke-linecap="round"/>
        <path class="ft-anim-pulse-delayed" d="M47 8 A18 18 0 0 1 47 26" fill="none" stroke="#34d399" stroke-width="1.3" stroke-linecap="round"/>
        <!-- 3D Extruded Minaret Base & Tower -->
        <rect x="24.5" y="34" width="15" height="12" rx="2" fill="url(#ft3d-emerald-face)" stroke="url(#ft3d-gold-face)" stroke-width="0.9"/>
        <path d="M29.5 46 V39.5 A2.5 2.5 0 0 1 34.5 39.5 V46 Z" fill="url(#ft3d-plinth-side)" stroke="url(#ft3d-gold-face)" stroke-width="0.8"/>
        <!-- Balcony Gallery -->
        <rect x="22.5" y="31" width="19" height="3.4" rx="1.5" fill="url(#ft3d-gold-face)"/>
        <!-- Upper Lantern Shaft & Ribbed Gold Dome -->
        <rect x="26.5" y="22.5" width="11" height="8.5" fill="url(#ft3d-ivory-face)" stroke="#d4af37" stroke-width="0.8"/>
        <path d="M26 22.5 C26 16.5 32 14.5 32 13 C32 14.5 38 16.5 38 22.5 Z" fill="url(#ft3d-gold-face)"/>
        <!-- Finial Crescent Spire -->
        <line x1="32" y1="9.5" x2="32" y2="13.5" stroke="#fef3c7" stroke-width="1.4" stroke-linecap="round"/>
        <circle cx="32" cy="9.2" r="1.5" fill="#fef3c7"/>
      </g>
    `,

    /* 4. playlist-layers: Extruded 3D Stacked Isometric Cards + Floating Play Prism */
    "playlist-layers": () => `
      ${squirclePlinth()}
      <g filter="url(#ft3d-elevate)">
        <!-- Bottom Layer 3 -->
        <path d="M32 45 L15 36.5 L32 28 L49 36.5 Z" fill="url(#ft3d-emerald-deep)" stroke="#34d399" stroke-width="0.9"/>
        <!-- Middle Layer 2 (Gold) -->
        <path d="M32 39 L15 30.5 L32 22 L49 30.5 Z" fill="url(#ft3d-gold-face)" stroke="#fef3c7" stroke-width="0.85"/>
        <!-- Top Floating Glass-Emerald Layer 1 -->
        <g class="ft-anim-float">
          <path d="M32 33 L15 24.5 L32 16 L49 24.5 Z" fill="url(#ft3d-emerald-face)" stroke="#ffffff" stroke-opacity="0.65" stroke-width="1"/>
          <!-- 3D Play Triangle Emblem on Top Deck -->
          <polygon points="29,21 37.5,24.6 29,28.2" fill="url(#ft3d-ivory-face)" stroke="url(#ft3d-gold-deep)" stroke-width="0.6"/>
        </g>
      </g>
    `,

    /* 5. shorts-bolt: 3D Vertical Glass Frame + Levitating Antique-Gold Lightning Prism */
    "shorts-bolt": () => `
      ${squirclePlinth()}
      <g filter="url(#ft3d-elevate)">
        <!-- 3D Extruded Vertical Reel Card -->
        <rect x="20.5" y="14.5" width="25" height="34" rx="6" fill="url(#ft3d-emerald-deep)"/>
        <rect x="19" y="13" width="25" height="34" rx="6" fill="url(#ft3d-emerald-face)" stroke="url(#ft3d-gold-face)" stroke-width="1.15"/>
        <rect x="21" y="15" width="21" height="30" rx="4.5" fill="url(#ft3d-glass-frost)"/>
        <!-- Animated Golden Lightning / Spark Prism -->
        <g class="ft-anim-float">
          <polygon points="34,17 24.5,30.5 31,30.5 28.5,42 38.5,28 32,28" fill="url(#ft3d-gold-deep)" transform="translate(1.2, 1.5)"/>
          <polygon points="34,17 24.5,30.5 31,30.5 28.5,42 38.5,28 32,28" fill="url(#ft3d-gold-face)" stroke="#ffffff" stroke-width="0.7" stroke-linejoin="round"/>
        </g>
      </g>
    `,

    /* 6. kunashah-scroll: Extruded 3D Scholarly Scroll + Floating Golden Fountain Nib */
    "kunashah-scroll": () => `
      ${squirclePlinth()}
      <g filter="url(#ft3d-elevate)">
        <!-- Rolled Parchment Manuscript -->
        <rect x="18" y="16" width="24" height="30" rx="3" fill="url(#ft3d-ivory-face)" stroke="url(#ft3d-gold-deep)" stroke-width="1"/>
        <!-- Top & Bottom 3D Scroll Rollers -->
        <rect x="15.5" y="14" width="29" height="4.8" rx="2.4" fill="url(#ft3d-gold-face)" stroke="#5c3f04" stroke-width="0.7"/>
        <rect x="15.5" y="43.5" width="29" height="4.8" rx="2.4" fill="url(#ft3d-gold-face)" stroke="#5c3f04" stroke-width="0.7"/>
        <!-- Manuscript Ruling Lines -->
        <line x1="22" y1="23.5" x2="37" y2="23.5" stroke="#047857" stroke-width="1.5" stroke-linecap="round"/>
        <line x1="22" y1="28.5" x2="35" y2="28.5" stroke="#047857" stroke-width="1.4" stroke-linecap="round" stroke-opacity="0.75"/>
        <line class="ft-anim-shimmer" x1="22" y1="33.5" x2="33" y2="33.5" stroke="#d4af37" stroke-width="1.7" stroke-linecap="round"/>
        <line x1="22" y1="38.5" x2="30" y2="38.5" stroke="#047857" stroke-width="1.3" stroke-linecap="round" stroke-opacity="0.55"/>
        <!-- Animated Floating 3D Fountain Pen Nib -->
        <g class="ft-anim-float">
          <path d="M45 18 L50 23 L38.5 34.5 L33 36 L34.5 30.5 Z" fill="url(#ft3d-emerald-face)" stroke="url(#ft3d-gold-face)" stroke-width="0.9"/>
          <polygon points="33,36 38.5,34.5 34.5,30.5" fill="url(#ft3d-gold-face)"/>
        </g>
      </g>
    `,

    /* 7. mic-waveform: 3D Condenser Studio Microphone + Animated Equalizer Sound Bars */
    "mic-waveform": () => `
      ${squirclePlinth()}
      <g filter="url(#ft3d-elevate)">
        <!-- Left & Right Animated 3D Equalizer Bars -->
        <rect class="ft-anim-wave-1" x="14.5" y="25" width="3.2" height="12" rx="1.6" fill="url(#ft3d-gold-face)"/>
        <rect class="ft-anim-wave-2" x="19.5" y="21" width="3.2" height="18" rx="1.6" fill="#34d399"/>
        <rect class="ft-anim-wave-3" x="41.3" y="21" width="3.2" height="18" rx="1.6" fill="#34d399"/>
        <rect class="ft-anim-wave-1" x="46.3" y="25" width="3.2" height="12" rx="1.6" fill="url(#ft3d-gold-face)"/>
        <!-- 3D Microphone Capsule & Gold Yoke -->
        <rect x="27" y="14.5" width="10" height="18.5" rx="5" fill="url(#ft3d-emerald-face)" stroke="url(#ft3d-gold-face)" stroke-width="1.15"/>
        <line x1="28.5" y1="20" x2="35.5" y2="20" stroke="#fef3c7" stroke-width="0.9" stroke-opacity="0.7"/>
        <line x1="28.5" y1="23.5" x2="35.5" y2="23.5" stroke="#fef3c7" stroke-width="0.9" stroke-opacity="0.7"/>
        <line x1="28.5" y1="27" x2="35.5" y2="27" stroke="#fef3c7" stroke-width="0.9" stroke-opacity="0.7"/>
        <path d="M23.5 28 A8.5 8.5 0 0 0 40.5 28" fill="none" stroke="url(#ft3d-gold-face)" stroke-width="2.1" stroke-linecap="round"/>
        <line x1="32" y1="36.5" x2="32" y2="43.5" stroke="url(#ft3d-gold-face)" stroke-width="2.2"/>
        <rect x="26" y="42.5" width="12" height="3.2" rx="1.6" fill="url(#ft3d-gold-face)"/>
      </g>
    `,

    /* 8. compass-topics: Isometric 3D Astrolabe Compass + Animated Rotating Needle Star */
    "compass-topics": () => `
      ${octagonalPlinth()}
      <g filter="url(#ft3d-elevate)">
        <!-- Brass Astrolabe Outer Bezel -->
        <circle cx="32" cy="30" r="15.5" fill="url(#ft3d-gold-face)" stroke="#5c3f04" stroke-width="0.9"/>
        <circle cx="32" cy="30" r="12.5" fill="url(#ft3d-emerald-deep)" stroke="#34d399" stroke-width="0.8"/>
        <!-- Cardinal Tick Marks -->
        <path d="M32 18.8 V21 M32 39 V41.2 M20.8 30 H23 M41 30 H43.2" stroke="#fef3c7" stroke-width="1.3" stroke-linecap="round"/>
        <!-- Animated Compass Needle & Rub-el-Hizb Center -->
        <g class="ft-anim-needle">
          <polygon points="32,19.5 35.2,30 32,28.2 28.8,30" fill="url(#ft3d-gold-face)"/>
          <polygon points="32,40.5 35.2,30 32,31.8 28.8,30" fill="#6ee7b7"/>
          <circle cx="32" cy="30" r="2.3" fill="#ffffff" stroke="#8c620a" stroke-width="0.8"/>
        </g>
      </g>
    `,

    /* 9. path-milestone: 3D Ascending Emerald Staircase + Glowing Golden Milestone Flag */
    "path-milestone": () => `
      ${squirclePlinth()}
      <g filter="url(#ft3d-elevate)">
        <!-- 3D Stepped Ascending Blocks -->
        <rect x="15" y="37" width="9.5" height="8" rx="1.8" fill="url(#ft3d-emerald-deep)" stroke="#34d399" stroke-width="0.8"/>
        <rect x="25.5" y="31.5" width="9.5" height="13.5" rx="1.8" fill="url(#ft3d-emerald-face)" stroke="#6ee7b7" stroke-width="0.85"/>
        <rect x="36" y="25.5" width="10.5" height="19.5" rx="2" fill="url(#ft3d-emerald-face)" stroke="url(#ft3d-gold-face)" stroke-width="1"/>
        <!-- Animated Milestone Flag on Summit -->
        <g class="ft-anim-float">
          <line x1="40" y1="13.5" x2="40" y2="26" stroke="url(#ft3d-gold-face)" stroke-width="1.9" stroke-linecap="round"/>
          <path d="M40 14 L50.5 17.5 L40 21 Z" fill="url(#ft3d-gold-face)" stroke="#ffffff" stroke-width="0.6"/>
          <circle class="ft-anim-pulse" cx="40" cy="13.2" r="1.8" fill="#fef3c7"/>
        </g>
      </g>
    `,

    /* 10. citation-seal: Extruded 3D Octagonal Gold Wax Seal + Quote Marks + Shimmer */
    "citation-seal": () => `
      ${octagonalPlinth()}
      <g filter="url(#ft3d-elevate)">
        <!-- 8-Pointed Rub-el-Hizb Gold Seal -->
        <g class="ft-anim-spin">
          <rect x="20.5" y="18.5" width="23" height="23" rx="3" fill="url(#ft3d-gold-face)" stroke="#fef3c7" stroke-width="0.8"/>
          <rect x="20.5" y="18.5" width="23" height="23" rx="3" fill="url(#ft3d-gold-face)" stroke="#fef3c7" stroke-width="0.8" transform="rotate(45 32 30)"/>
        </g>
        <!-- Inner Emerald Medallion with Golden Quotation Marks -->
        <circle cx="32" cy="30" r="9.8" fill="url(#ft3d-emerald-deep)" stroke="url(#ft3d-gold-face)" stroke-width="1.2"/>
        <path class="ft-anim-shimmer" d="M27.2 28.5 C27.2 26.2 29 25 30.8 25 L30.8 26.8 C29.7 26.8 29.2 27.4 29.2 28.3 H30.8 V32.8 H27.2 Z M33.2 28.5 C33.2 26.2 35 25 36.8 25 L36.8 26.8 C35.7 26.8 35.2 27.4 35.2 28.3 H36.8 V32.8 H33.2 Z" fill="url(#ft3d-gold-face)"/>
      </g>
    `,

    /* 11. scissors-clip: 3D Golden Shears Slicing Glowing Emerald Audio Waveform */
    "scissors-clip": () => `
      ${squirclePlinth()}
      <g filter="url(#ft3d-elevate)">
        <!-- Glowing Emerald Audio Ribbon -->
        <rect x="14.5" y="25" width="35" height="10" rx="5" fill="url(#ft3d-emerald-deep)" stroke="#34d399" stroke-width="0.9"/>
        <path class="ft-anim-shimmer" d="M18 30 H21 L22.5 26.5 L24.5 33.5 L26.5 27.5 L28.5 32.5 L30.5 30 H46" fill="none" stroke="#6ee7b7" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
        <!-- 3D Golden Scissors Blades & Handles -->
        <g class="ft-anim-float">
          <line x1="25" y1="39" x2="43" y2="18" stroke="url(#ft3d-gold-face)" stroke-width="2.4" stroke-linecap="round"/>
          <line x1="25" y1="21" x2="43" y2="42" stroke="url(#ft3d-gold-face)" stroke-width="2.4" stroke-linecap="round"/>
          <circle cx="22.5" cy="19" r="4.2" fill="none" stroke="url(#ft3d-gold-face)" stroke-width="2.2"/>
          <circle cx="22.5" cy="41" r="4.2" fill="none" stroke="url(#ft3d-gold-face)" stroke-width="2.2"/>
          <circle cx="33" cy="30" r="1.8" fill="#ffffff"/>
        </g>
      </g>
    `,

    /* 12. pdf-doc: Extruded 3D Ivory-Emerald Folio Document + Gold Ribbon + Scan Beam */
    "pdf-doc": () => `
      ${squirclePlinth()}
      <g filter="url(#ft3d-elevate)">
        <!-- Extruded Back Sheet -->
        <rect x="21" y="15.5" width="24" height="31" rx="3.5" fill="url(#ft3d-emerald-face)"/>
        <!-- Front Ivory Folio with Folded Corner -->
        <path d="M19 14 H36 L43 21 V44.5 A2.5 2.5 0 0 1 40.5 47 H19 A2.5 2.5 0 0 1 16.5 44.5 V16.5 A2.5 2.5 0 0 1 19 14 Z" fill="url(#ft3d-ivory-face)" stroke="url(#ft3d-gold-deep)" stroke-width="0.9"/>
        <path d="M36 14 V21 H43 Z" fill="url(#ft3d-gold-face)"/>
        <!-- Emerald Pill Badge & Ruling -->
        <rect x="20" y="24" width="14" height="5.5" rx="2" fill="url(#ft3d-emerald-deep)"/>
        <line x1="20.5" y1="33.5" x2="38.5" y2="33.5" stroke="#047857" stroke-width="1.5" stroke-linecap="round"/>
        <line x1="20.5" y1="37.8" x2="35.5" y2="37.8" stroke="#047857" stroke-width="1.4" stroke-linecap="round" stroke-opacity="0.7"/>
        <!-- Animated Scan / Export Highlight Bar -->
        <rect class="ft-anim-scan" x="19" y="31" width="21.5" height="2.2" rx="1.1" fill="url(#ft3d-gold-face)" opacity="0.88"/>
      </g>
    `,

    /* 13. verified-shield: 3D Faceted Emerald-Gold Shield + Glowing Checkmark Crest */
    "verified-shield": () => `
      ${octagonalPlinth()}
      <g filter="url(#ft3d-elevate)">
        <!-- Outer Gold Bevel Shield -->
        <path d="M32 13 L46 18.5 V29.5 C46 38.5 39.8 44.8 32 47.5 C24.2 44.8 18 38.5 18 29.5 V18.5 Z" fill="url(#ft3d-gold-face)" stroke="#5c3f04" stroke-width="0.85"/>
        <!-- Inner Faceted Emerald Shield -->
        <path d="M32 15.8 L43.2 20.3 V29.3 C43.2 36.6 38.2 41.9 32 44.3 C25.8 41.9 20.8 36.6 20.8 29.3 V20.3 Z" fill="url(#ft3d-emerald-face)"/>
        <path d="M32 15.8 V44.3 C25.8 41.9 20.8 36.6 20.8 29.3 V20.3 Z" fill="url(#ft3d-glass-frost)" opacity="0.5"/>
        <!-- Animated Crisp Checkmark -->
        <path class="ft-anim-float" d="M25.8 29.8 L30.2 34.2 L38.8 24.8" fill="none" stroke="#ffffff" stroke-width="3.1" stroke-linecap="round" stroke-linejoin="round"/>
      </g>
    `,

    /* 14. rust-gear: Extruded 3D Precision Gold-Emerald Cogwheel + Rotating Core */
    "rust-gear": () => `
      ${squirclePlinth()}
      <g filter="url(#ft3d-elevate)">
        <g class="ft-anim-spin">
          <!-- 8-Tooth Machined 3D Gear -->
          <path d="M30 13 H34 L35.2 17.2 A12.5 12.5 0 0 1 38.8 18.7 L42.6 16.2 L45.4 19 L42.9 22.8 A12.5 12.5 0 0 1 44.4 26.4 L48.6 27.6 V31.6 L44.4 32.8 A12.5 12.5 0 0 1 42.9 36.4 L45.4 40.2 L42.6 43 L38.8 40.5 A12.5 12.5 0 0 1 35.2 42 L34 46.2 H30 L28.8 42 A12.5 12.5 0 0 1 25.2 40.5 L21.4 43 L18.6 40.2 L21.1 36.4 A12.5 12.5 0 0 1 19.6 32.8 L15.4 31.6 V27.6 L19.6 26.4 A12.5 12.5 0 0 1 21.1 22.8 L18.6 19 L21.4 16.2 L25.2 18.7 A12.5 12.5 0 0 1 28.8 17.2 Z" fill="url(#ft3d-gold-face)" stroke="#5c3f04" stroke-width="0.85" stroke-linejoin="round"/>
          <circle cx="32" cy="29.6" r="8.8" fill="url(#ft3d-emerald-deep)" stroke="#34d399" stroke-width="1.2"/>
        </g>
        <!-- Pulsing Lightning Bolt Core -->
        <polygon class="ft-anim-pulse" points="33.2,24 28.8,30 32,30 30.8,35.4 35.4,29.2 32.2,29.2" fill="#fef3c7"/>
      </g>
    `,

    /* 15. search-lens: 3D Thick Beveled Optical Magnifier + Gold Handle + Scanning Arc */
    "search-lens": () => `
      ${squirclePlinth()}
      <g filter="url(#ft3d-elevate)">
        <g class="ft-anim-float">
          <!-- Extruded Gold Handle -->
          <line x1="37.5" y1="35.5" x2="46.5" y2="44.5" stroke="url(#ft3d-gold-deep)" stroke-width="5.2" stroke-linecap="round"/>
          <line x1="37" y1="35" x2="46" y2="44" stroke="url(#ft3d-gold-face)" stroke-width="3.8" stroke-linecap="round"/>
          <!-- 3D Optical Bezel & Frosted Lens -->
          <circle cx="28.5" cy="26.5" r="11.5" fill="url(#ft3d-emerald-deep)" stroke="url(#ft3d-gold-face)" stroke-width="2.8"/>
          <circle cx="28.5" cy="26.5" r="9.6" fill="url(#ft3d-glass-frost)"/>
          <!-- Refractive Specular Glint -->
          <path class="ft-anim-shimmer" d="M22.5 22.5 A7 7 0 0 1 31.5 19.8" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round"/>
          <line x1="24" y1="27" x2="33" y2="27" stroke="#6ee7b7" stroke-width="1.4" stroke-linecap="round"/>
          <line x1="25.5" y1="30.2" x2="31.5" y2="30.2" stroke="#fde68a" stroke-width="1.3" stroke-linecap="round"/>
        </g>
      </g>
    `,

    /* 16. heart-gem: Faceted 3D Cut Gemstone Heart Levitating with Inner Radiance */
    "heart-gem": () => `
      ${squirclePlinth()}
      <g filter="url(#ft3d-elevate)">
        <g class="ft-anim-float">
          <!-- Outer Gold Bezel Heart -->
          <path d="M32 44.5 L18.8 31.5 A8.4 8.4 0 0 1 31.2 19.8 L32 20.8 L32.8 19.8 A8.4 8.4 0 0 1 45.2 31.5 Z" fill="url(#ft3d-gold-face)" stroke="#ffffff" stroke-width="0.7" stroke-opacity="0.6"/>
          <!-- Faceted Ruby-Crimson Gem Core -->
          <path d="M32 42.2 L20.5 30.8 A6.8 6.8 0 0 1 30.8 21.6 L32 23 L33.2 21.6 A6.8 6.8 0 0 1 43.5 30.8 Z" fill="url(#ft3d-gem-face)"/>
          <!-- Crystalline Gem Facets -->
          <polygon points="32,23 26,28.5 32,42.2 38,28.5" fill="#ffffff" opacity="0.18"/>
          <path d="M23 25.5 A4.2 4.2 0 0 1 28.5 23.5" fill="none" stroke="#ffffff" stroke-width="1.5" stroke-linecap="round" opacity="0.75"/>
        </g>
      </g>
    `,

    /* 17. clock-history: 3D Emerald-Gold Chronometer Dial + Sweeping Hands + Rewind Arc */
    "clock-history": () => `
      ${squirclePlinth()}
      <g filter="url(#ft3d-elevate)">
        <!-- Rewind Gold Arc Arrow -->
        <path d="M18.2 23 A15 15 0 1 1 17.5 34.5" fill="none" stroke="url(#ft3d-gold-face)" stroke-width="2.3" stroke-linecap="round"/>
        <polygon points="15,24.5 21.2,25.5 18.8,19.2" fill="url(#ft3d-gold-face)"/>
        <!-- Inner 3D Clock Face -->
        <circle cx="32" cy="30" r="11.2" fill="url(#ft3d-emerald-deep)" stroke="#34d399" stroke-width="1.1"/>
        <!-- Animated Clock Hands -->
        <line x1="32" y1="30" x2="32" y2="22.8" stroke="#fef3c7" stroke-width="2" stroke-linecap="round"/>
        <g class="ft-anim-needle">
          <line x1="32" y1="30" x2="37.5" y2="32.8" stroke="url(#ft3d-gold-face)" stroke-width="2" stroke-linecap="round"/>
        </g>
        <circle cx="32" cy="30" r="1.9" fill="#ffffff"/>
      </g>
    `,

    /* 18. trophy-star: Extruded 3D Pedestal Chalice Crowned with Rotating 8-Point Gold Star */
    "trophy-star": () => `
      ${octagonalPlinth()}
      <g filter="url(#ft3d-elevate)">
        <!-- 3D Pedestal Base & Emerald Stem -->
        <rect x="24" y="42" width="16" height="3.8" rx="1.8" fill="url(#ft3d-gold-face)"/>
        <path d="M27.5 42 L29.5 34.5 H34.5 L36.5 42 Z" fill="url(#ft3d-emerald-face)" stroke="url(#ft3d-gold-face)" stroke-width="0.8"/>
        <!-- Levitating 8-Point Islamic Star of Mastery -->
        <g class="ft-anim-float">
          <g class="ft-anim-spin">
            <rect x="23.5" y="16.5" width="17" height="17" rx="2" fill="url(#ft3d-gold-face)" stroke="#ffffff" stroke-width="0.7"/>
            <rect x="23.5" y="16.5" width="17" height="17" rx="2" fill="url(#ft3d-gold-face)" stroke="#ffffff" stroke-width="0.7" transform="rotate(45 32 25)"/>
          </g>
          <circle cx="32" cy="25" r="4.5" fill="url(#ft3d-emerald-face)" stroke="#fef3c7" stroke-width="0.9"/>
        </g>
      </g>
    `,

    /* 19. teleprompter-eye: 3D Reading Lens Stage + Scrolling Golden Spotlight Lines */
    "teleprompter-eye": () => `
      ${squirclePlinth()}
      <g filter="url(#ft3d-elevate)">
        <!-- 3D Reading Screen Frame -->
        <rect x="15.5" y="16.5" width="33" height="27" rx="6" fill="url(#ft3d-emerald-deep)" stroke="url(#ft3d-gold-face)" stroke-width="1.2"/>
        <!-- Highlighted Active Spotlight Row -->
        <rect class="ft-anim-scan" x="18.5" y="26.5" width="27" height="6.8" rx="3.2" fill="url(#ft3d-gold-face)" opacity="0.28"/>
        <line x1="21" y1="22" x2="43" y2="22" stroke="#6ee7b7" stroke-width="1.5" stroke-linecap="round" opacity="0.5"/>
        <line class="ft-anim-shimmer" x1="20" y1="30" x2="44" y2="30" stroke="#fef3c7" stroke-width="2.3" stroke-linecap="round"/>
        <line x1="21" y1="38" x2="39" y2="38" stroke="#6ee7b7" stroke-width="1.5" stroke-linecap="round" opacity="0.5"/>
        <!-- Focus Iris Badge -->
        <circle class="ft-anim-pulse" cx="44" cy="18.5" r="3.2" fill="url(#ft3d-gold-face)"/>
      </g>
    `,

    /* 20. mini-player-orb: Levitating 3D Jade Glass Orb + Orbiting Gold Audio Ring + Play Crystal */
    "mini-player-orb": () => `
      ${squirclePlinth()}
      <g filter="url(#ft3d-elevate)">
        <!-- Orbiting Gold Ring (Back) -->
        <ellipse class="ft-anim-pulse" cx="32" cy="30" rx="18" ry="6.8" fill="none" stroke="url(#ft3d-gold-face)" stroke-width="1.5" transform="rotate(-18 32 30)"/>
        <!-- 3D Levitating Jade Sphere -->
        <g class="ft-anim-float">
          <circle cx="32" cy="29.5" r="12.2" fill="url(#ft3d-emerald-face)" stroke="#ffffff" stroke-opacity="0.55" stroke-width="0.9"/>
          <ellipse cx="28" cy="24.5" rx="5.2" ry="3" fill="#ffffff" opacity="0.32" transform="rotate(-25 28 24.5)"/>
          <!-- 3D Gold Play Prism Inside Orb -->
          <polygon points="29.5,24.8 37.5,29.5 29.5,34.2" fill="url(#ft3d-ivory-face)" stroke="url(#ft3d-gold-deep)" stroke-width="0.7" stroke-linejoin="round"/>
        </g>
      </g>
    `,
  };

  function buildInnerHtml(name, indexHint = 0) {
    const canonical = resolveName(name);
    const artFn = ARTWORKS[canonical] || ARTWORKS["quran-kitab"];
    const delay = ((indexHint % 7) * 0.35).toFixed(2);
    return `
      <span class="ft-3d-rig" style="--ft-float-delay:${delay}s">
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" class="ft-3d-svg" aria-hidden="true" focusable="false">
          ${artFn()}
        </svg>
        <span class="ft-3d-sheen" aria-hidden="true"></span>
      </span>
    `;
  }

  function svg(name, opts = {}) {
    const canonical = resolveName(name);
    const size = opts.size || "md";
    const extraCls = opts.className ? ` ${opts.className}` : "";
    const labelAttr = opts.label
      ? ` role="img" aria-label="${String(opts.label).replace(/"/g, "&quot;")}"`
      : ' aria-hidden="true"';
    return `<span class="ft-3d-icon${extraCls}" data-ft-icon="${canonical}" data-ft-size="${size}" data-ft-hydrated="1"${labelAttr}>${buildInnerHtml(
      canonical,
      opts.index || 0
    )}</span>`;
  }

  const reducedMotionQuery =
    typeof window !== "undefined" && window.matchMedia
      ? window.matchMedia("(prefers-reduced-motion: reduce)")
      : null;

  function attachTiltPhysics(el) {
    if (!el || el.dataset.ftTiltBound === "1") return;
    el.dataset.ftTiltBound = "1";

    const host =
      el.closest(".ft-topic-card, .ft-path-card, .ft-card-3d, .kpi-card-3d, .ft-stat-pill-3d") ||
      el;

    const onMove = (ev) => {
      if (reducedMotionQuery && reducedMotionQuery.matches) return;
      const rect = host.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const nx = (ev.clientX - rect.left) / rect.width - 0.5;
      const ny = (ev.clientY - rect.top) / rect.height - 0.5;
      const ry = (nx * 24).toFixed(2);
      const rx = (-ny * 22).toFixed(2);
      const sx = Math.round((nx + 0.5) * 100);
      const sy = Math.round((ny + 0.5) * 100);
      el.classList.add("is-tilting");
      el.style.setProperty("--ft-rx", `${rx}deg`);
      el.style.setProperty("--ft-ry", `${ry}deg`);
      el.style.setProperty("--ft-sheen-x", `${sx}%`);
      el.style.setProperty("--ft-sheen-y", `${sy}%`);
    };

    const onLeave = () => {
      el.classList.remove("is-tilting");
      el.style.setProperty("--ft-rx", "0deg");
      el.style.setProperty("--ft-ry", "0deg");
      el.style.setProperty("--ft-sheen-x", "30%");
      el.style.setProperty("--ft-sheen-y", "25%");
    };

    host.addEventListener("pointermove", onMove, { passive: true });
    host.addEventListener("pointerleave", onLeave, { passive: true });
  }

  function hydrate(root = document) {
    if (typeof document === "undefined") return;
    ensureMasterDefs();
    const scope = root && root.querySelectorAll ? root : document;
    const nodes = scope.querySelectorAll(".ft-3d-icon[data-ft-icon], [data-ft-icon]");
    nodes.forEach((el, idx) => {
      if (!el.classList.contains("ft-3d-icon")) {
        el.classList.add("ft-3d-icon");
      }
      if (!el.dataset.ftSize) {
        el.dataset.ftSize = "md";
      }
      const iconName = resolveName(el.dataset.ftIcon);
      if (el.dataset.ftHydrated !== "1" || !el.querySelector("svg.ft-3d-svg")) {
        el.innerHTML = buildInnerHtml(iconName, idx);
        el.dataset.ftHydrated = "1";
      }
      attachTiltPhysics(el);
    });
  }

  let moScheduled = false;
  function setupObserver() {
    if (typeof MutationObserver === "undefined" || !document.body || window.__ft3dObserverSet) return;
    window.__ft3dObserverSet = true;
    const obs = new MutationObserver((mutations) => {
      if (moScheduled) return;
      for (const m of mutations) {
        for (const n of m.addedNodes) {
          if (
            n.nodeType === 1 &&
            ((n.dataset && n.dataset.ftIcon) ||
              (n.querySelector && n.querySelector("[data-ft-icon]")))
          ) {
            moScheduled = true;
            requestAnimationFrame(() => {
              moScheduled = false;
              hydrate(document);
            });
            return;
          }
        }
      }
    });
    obs.observe(document.body, { childList: true, subtree: true });
  }

  function boot() {
    hydrate(document);
    setupObserver();
  }

  window.FT3DIcons = {
    NAMES: ICON_NAMES,
    resolveName,
    ensureMasterDefs,
    svg,
    hydrate,
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
  document.addEventListener("turbo:load", boot);
  document.addEventListener("turbo:frame-load", () => hydrate(document));
  document.addEventListener("turbo:render", boot);
})();
