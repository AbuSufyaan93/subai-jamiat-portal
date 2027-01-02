/**
 * ============================================================================
 * SALAFI TUBE (v18/v19) -> JAMIAT TUBE 1:1 YOUTUBE KEVLAR 2026 UI ENGINE
 * ============================================================================
 * Provides:
 *  1. Authentic 24x24 YouTube Kevlar Monochrome Vector SVG Icon Library (YT_PATHS)
 *  2. 56px Frosted Masthead Dropdowns, 3-Theme Switcher (Dark/Light/Comfort) & Nastaliq Mode
 *  3. Collapsible 240px / 72px RTL Guide Sidebar, Watch Slide-Over Drawer & 52px Mobile Nav
 *  4. Sticky 56px Chips Scroll, Custom Prompt Feeds (+ اپنی فیڈ بنائیں) & Dismissible Shorts Shelf
 *  5. Card 420ms Inline Hover Preview + 3-Dot Context Menu (Not Interested / Hide Speaker + Undo)
 *  6. Custom Playback Queue, Playlist Detail View, Shuffle/Repeat & 5s Up-Next Countdown
 *  7. 1:1 Kevlar Shorts Vertical Reel (3-Iframe Pre-Warmed Window, Wheel Physics, 9-Row Popover,
 *     Double-Tap Heart Burst, Scrubber, Live CC & 376px Slide-Out Comments/Desc/Transcript Drawer)
 *  8. 2-Column RTL Watch Flexy Tools (0.25x-3x Fine Speed, Space-Hold 2x Boost, Stats for Nerds,
 *     Share/Embed Modal, Provenance Modal, Related Filter Chips, Draggable Miniplayer & Shortcuts)
 */
(function () {
  'use strict';

  /* ==================== 1. AUTHENTIC YOUTUBE KEVLAR 24x24 VECTOR SVG LIBRARY ==================== */
  const YT_PATHS = {
    menu: 'M21 6H3V5h18v1zm0 5H3v1h18v-1zm0 6H3v1h18v-1z',
    homeIcon: 'M4 21V10.08l8-6.96 8 6.96V21h-6v-6h-4v6H4z',
    shortsOutline: 'M10 14.65v-5.3L15 12l-5 2.65zm7.77-4.33-1.2-.5L18 9.06c1.84-.96 2.53-3.23 1.56-5.06s-3.24-2.53-5.07-1.56L6 6.94c-1.29.68-2.07 2.04-2 3.49.07 1.42.93 2.67 2.22 3.25l1.2.5L6 14.93c-1.83.97-2.53 3.24-1.56 5.07.97 1.83 3.24 2.53 5.07 1.56l8.5-4.5c1.29-.68 2.06-2.04 1.99-3.49-.07-1.42-.94-2.68-2.23-3.25z',
    subsOutline: 'M10 18v-6l5 3-5 3zm7-15H7v1h10V3zm3 3H4v1h16V6zm2 3H2v12h20V9zM3 10h18v10H3V10z',
    account: 'M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 1c4.96 0 9 4.04 9 9 0 1.42-.34 2.76-.93 3.96-1.53-1.72-3.98-2.89-7.38-3.03A3.996 3.996 0 0016 9c0-2.21-1.79-4-4-4S8 6.79 8 9c0 1.97 1.43 3.6 3.31 3.93-3.4.14-5.85 1.31-7.38 3.03C3.34 14.76 3 13.42 3 12c0-4.96 4.04-9 9-9zM9 9c0-1.65 1.35-3 3-3s3 1.35 3 3-1.35 3-3 3-3-1.35-3-3zm3 12c-3.16 0-5.94-1.64-7.55-4.12C6.01 14.93 8.61 13.9 12 13.9c3.39 0 5.99 1.03 7.55 2.98C17.94 19.36 15.16 21 12 21z',
    dots: 'M12 16.5c.83 0 1.5.67 1.5 1.5s-.67 1.5-1.5 1.5-1.5-.67-1.5-1.5.67-1.5 1.5-1.5zM10.5 12c0 .83.67 1.5 1.5 1.5s1.5-.67 1.5-1.5-.67-1.5-1.5-1.5-1.5.67-1.5 1.5zm0-6c0 .83.67 1.5 1.5 1.5s1.5-.67 1.5-1.5-.67-1.5-1.5-1.5-1.5.67-1.5 1.5z',
    moreHoriz: 'M7.5 12c0 .83-.67 1.5-1.5 1.5s-1.5-.67-1.5-1.5.67-1.5 1.5-1.5 1.5.67 1.5 1.5zm6 0c0 .83-.67 1.5-1.5 1.5s-1.5-.67-1.5-1.5.67-1.5 1.5-1.5 1.5.67 1.5 1.5zm6 0c0 .83-.67 1.5-1.5 1.5s-1.5-.67-1.5-1.5.67-1.5 1.5-1.5 1.5.67 1.5 1.5z',
    queue: 'M21 16h-7v-1h7v1zm0-5H9v1h12v-1zm0-4H3v1h18V7zm-11 8-7-4v8l7-4z',
    watchLater: 'M14.97 16.95L10 13.87V7h2v5.76l4.03 2.49-1.06 1.7zM12 3c-4.96 0-9 4.04-9 9s4.04 9 9 9 9-4.04 9-9-4.04-9-9-9m0-1c5.52 0 10 4.48 10 10s-4.48 10-10 10S2 17.52 2 12 6.48 2 12 2z',
    save: 'M22 13h-4v4h-2v-4h-4v-2h4V7h2v4h4v2zm-8-6H2v1h12V7zM2 12h8v-1H2v1zm0 4h8v-1H2v1z',
    share: 'M15 5.63 20.66 12 15 18.37V14h-1c-3.96 0-7.14 1-9.75 3.09 1.84-4.07 5.11-6.4 9.89-7.1l.86-.13V5.63M14 3v6C6.22 10.13 3.11 15.33 2 21c2.78-3.97 6.44-6 12-6v6l8-9-8-9z',
    notInterested: 'M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 1c4.96 0 9 4.04 9 9 0 2.3-.87 4.4-2.3 5.99L6.01 5.3C7.6 3.87 9.7 3 12 3zm0 18c-4.96 0-9-4.04-9-9 0-2.3.87-4.4 2.3-5.99L17.99 18.7C16.4 20.13 14.3 21 12 21z',
    dontRecommend: 'M12 3c-4.96 0-9 4.04-9 9s4.04 9 9 9 9-4.04 9-9-4.04-9-9-9m0-1c5.52 0 10 4.48 10 10s-4.48 10-10 10S2 17.52 2 12 6.48 2 12 2zm5 11H7v-2h10v2z',
    flag: 'M13.18 4l.24 1.2.16.8H19v7h-5.18l-.24-1.2-.16-.8H6V4h7.18M14 3H5v18h1v-9h6.6l.4 2h7V5h-5.6L14 3z',
    like: 'M18.77 11h-4.23l1.52-4.94C16.38 5.03 15.54 4 14.38 4c-.58 0-1.14.24-1.52.65L7 11H3v10h4h1h9.43c1.06 0 1.98-.67 2.19-1.61l1.34-6C21.23 12.15 20.18 11 18.77 11zM7 20H4v-8h3v8zm12.98-6.83-1.34 6c-.1.48-.61.83-1.21.83H8v-8.61l5.6-6.06c.19-.21.48-.33.78-.33.26 0 .5.11.63.3.07.1.15.26.09.47l-1.52 4.94-.4 1.29h1.35 4.23c.41 0 .8.17 1.03.46.12.15.25.4.18.72z',
    likeFilled: 'M3 11h3v10H3V11zm15.77 0h-4.23l1.52-4.94C16.38 5.03 15.54 4 14.38 4c-.58 0-1.14.24-1.52.65L7 11v10h10.43c1.06 0 1.98-.67 2.19-1.61l1.34-6C21.23 12.15 20.18 11 18.77 11z',
    dislike: 'M17 4h-1H6.57C5.5 4 4.59 4.67 4.38 5.61l-1.34 6C2.77 12.85 3.82 14 5.23 14h4.23l-1.52 4.94C7.62 19.97 8.46 21 9.62 21c.58 0 1.14-.24 1.52-.65L17 14h4V4h-4zm-6.6 15.67c-.19.21-.48.33-.78.33-.26 0-.5-.11-.63-.3-.07-.1-.15-.26-.09-.47l1.52-4.94.4-1.29H9.46 5.23c-.41 0-.8-.17-1.03-.46-.12-.15-.25-.4-.18-.72l1.34-6c.1-.47.61-.82 1.21-.82H16v8.61l-5.6 6.06zM20 13h-3V5h3v8z',
    dislikeFilled: 'M21 4h-3v10h3V4zM5.23 14h4.23l-1.52 4.94C7.62 19.97 8.46 21 9.62 21c.58 0 1.14-.24 1.52-.65L17 14V4H6.57C5.5 4 4.59 4.67 4.38 5.61l-1.34 6C2.77 12.85 3.82 14 5.23 14z',
    download: 'M17 18v1H6v-1h11zm-.5-6.6-.7-.7-3.8 3.7V4h-1v10.4l-3.8-3.8-.7.7 5 5 5-4.9z',
    clip: 'M8 7c0 .55-.45 1-1 1s-1-.45-1-1 .45-1 1-1 1 .45 1 1zm-1 9c-.55 0-1 .45-1 1s.45 1 1 1 1-.45 1-1-.45-1-1-1zm3.79-7.77L21 18.44V20h-3.27l-5.76-5.76-1.27 1.27c.19.46.3.96.3 1.49 0 2.21-1.79 4-4 4s-4-1.79-4-4 1.79-4 4-4c.42 0 .81.08 1.19.2l1.37-1.37-1.11-1.11C8 10.89 7.51 11 7 11c-2.21 0-4-1.79-4-4s1.79-4 4-4 4 1.79 4 4c0 .43-.09.84-.21 1.23zM17.73 4H21v1.56l-5.52 5.52-2.41-2.41L17.73 4z',
    bell: 'M10 20h4c0 1.1-.9 2-2 2s-2-.9-2-2zm10-2.65V19H4v-1.65l2-1.88v-5.15C6 7.4 7.56 5.1 10 4.34v-.38c0-1.42 1.49-2.5 2.99-1.76.65.32 1.01 1.03 1.01 1.76v.39c2.44.75 4 3.06 4 5.98v5.15l2 1.87zm-1 .42-2-1.88v-5.47c0-2.47-1.19-4.36-3.13-5.1-1.26-.53-2.64-.5-3.84.03C8.15 6.11 7 7.99 7 10.42v5.47l-2 1.88V18h14v-.23z',
    bellAll: 'M7.58 4.08L6.15 2.65C3.75 4.48 2.17 7.3 2.03 10.5h2a8.445 8.445 0 013.55-6.42zm12.39 6.42h2c-.15-3.2-1.73-6.02-4.12-7.85l-1.42 1.43a8.495 8.495 0 013.54 6.42zM18 11c0-3.07-1.64-5.64-4.5-6.32V4c0-.83-.67-1.5-1.5-1.5s-1.5.67-1.5 1.5v.68C7.63 5.36 6 7.92 6 11v5l-2 2v1h16v-1l-2-2v-5zm-6 11c.14 0 .27-.01.4-.04.65-.14 1.18-.58 1.44-1.18.1-.24.15-.5.15-.78h-4c.01 1.1.9 2 2.01 2z',
    bellOff: 'M3.85 3.15l-.7.7L6.7 7.4C6.26 8.3 6 9.33 6 10.42v5.47l-2 1.88V19h14.3l1.85 1.85.7-.7L3.85 3.15zM5 18v-.23l2-1.88v-5.47c0-.76.14-1.47.39-2.1L17.3 18H5zm5 2h4c0 1.1-.9 2-2 2s-2-.9-2-2z',
    chevronDown: 'M12 15.7 5.6 9.4l.7-.7 5.6 5.6 5.6-5.6.7.7-6.2 6.3z',
    chevronUp: 'M18.4 14.6 12 8.3l-6.4 6.3.8.8L12 9.7l5.6 5.7.8-.8z',
    chevronLeft: 'M14.96 18.96 8 12l6.96-6.96.71.71L9.41 12l6.25 6.25-.7.71z',
    chevronRight: 'M9.4 18.4l-.7-.7 5.6-5.6-5.7-5.7.7-.7 6.4 6.4-6.3 6.3z',
    search: 'M20.87 20.17l-5.59-5.59C16.35 13.35 17 11.75 17 10c0-3.87-3.13-7-7-7s-7 3.13-7 7 3.13 7 7 7c1.75 0 3.35-.65 4.58-1.71l5.59 5.59.7-.71zM10 16c-3.31 0-6-2.69-6-6s2.69-6 6-6 6 2.69 6 6-2.69 6-6 6z',
    mic: 'M12 3c-1.66 0-3 1.37-3 3.07v5.86c0 1.7 1.34 3.07 3 3.07s3-1.37 3-3.07V6.07C15 4.37 13.66 3 12 3zm6.5 9h-1c0 3.03-2.47 5.5-5.5 5.5S6.5 15.03 6.5 12h-1c0 3.42 2.61 6.24 5.95 6.48V21h1.1v-2.52c3.34-.24 5.95-3.06 5.95-6.48z',
    history: 'M14.97 16.95L10 13.87V7h2v5.76l4.03 2.49-1.06 1.7zM22 12c0 5.51-4.49 10-10 10S2 17.51 2 12h1c0 4.96 4.04 9 9 9s9-4.04 9-9-4.04-9-9-9C8.81 3 5.92 4.64 4.28 7.38L3.94 8H8v1H1.96V3h1v4.74C5.22 3.86 8.51 2 12 2c5.51 0 10 4.49 10 10z',
    filter: 'M15 17h6v1h-6v-1zm-4 0H3v1h8v2h1v-5h-1v2zm3-9h1V3h-1v2H3v1h11v2zm4-3v1h3V5h-3zM6 14h1v-5H6v2H3v1h3v2zm4-2h11v-1H10v1z',
    theater: 'M21 5H3v14h18V5zm-1 13H4V6h16v12z',
    miniplayer: 'M21 5H3v14h18V5zm-1 13H4V6h16v12zm-2-6h-6v4h6v-4z',
    fullscreen: 'M7 11H6V6h5v1H7v4zm10-5h-5v1h4v4h1V6zM7 13H6v5h5v-1H7v-4zm10 0h-1v4h-4v1h5v-5z',
    loop: 'M21 13h1v5L3.93 18.03l2.62 2.62-.71.71L1.99 17.5l3.85-3.85.71.71-2.67 2.67L21 17v-4zm-3-9.35-.71.71 2.67 2.67L3 7v4H2V6l18.07-.03-2.62-2.62.71-.71L22.01 6.5 18 10.35z',
    shuffle: 'M18.15 13.65l3.85 3.85-3.85 3.85-.71-.71L20.09 18H19c-2.84 0-5.53-1.23-7.39-3.38l.76-.65C14.03 15.89 16.45 17 19 17h1.09l-2.65-2.65.71-.7zM19 7h1.09l-2.65 2.65.71.71 3.85-3.86-3.85-3.85-.71.71L20.09 6H19c-3.58 0-6.86 1.95-8.57 5.09l-.73 1.34C8.16 15.25 5.21 17 2 17v1c3.58 0 6.86-1.95 8.57-5.09l.73-1.34C12.84 8.75 15.79 7 19 7zM8.59 9.98l.75-.66C7.49 7.21 4.81 6 2 6v1c2.52 0 4.92 1.09 6.59 2.98z',
    headphones: 'M12 3a9 9 0 0 0-9 9v7c0 1.1.9 2 2 2h3v-8H4v-1a8 8 0 1 1 16 0v1h-4v8h3c1.1 0 2-.9 2-2v-7a9 9 0 0 0-9-9zm-5 11v6H5a1 1 0 0 1-1-1v-5h3zm13 5a1 1 0 0 1-1 1h-2v-6h3v5z',
    book: 'M4 3h13a3 3 0 0 1 3 3v15H7a3 3 0 0 0-3 3V3zm1 1v14.17c.59-.11 1.25-.17 2-.17h12V6a2 2 0 0 0-2-2H5zm3 3h8v1H8V7zm0 3h8v1H8v-1zm0 3h5v1H8v-1z',
    sparkle: 'M12 2l1.8 5.4L19 9.2l-5.2 1.8L12 16.4l-1.8-5.4L5 9.2l5.2-1.8L12 2zm7 12l.9 2.7 2.7.9-2.7.9L19 21.2l-.9-2.7-2.7-.9 2.7-.9L19 14z',
    comment: 'M20 2H4c-1.1 0-2 .9-2 2v18l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm1 14c0 .55-.45 1-1 1H5.59L3 19.59V4c0-.55.45-1 1-1h16c.55 0 1 .45 1 1v12zM7 9h10v1H7V9zm0 3h7v1H7v-1z',
    play: 'M6 4l12 8-12 8V4z',
    pause: 'M9 19H7V5h2v14zm8-14h-2v14h2V5z',
    next: 'M6 18l8.5-6L6 6v12zm10-12v12h2V6h-2z',
    prev: 'M6 6h2v12H6V6zm3.5 6 8.5 6V6l-8.5 6z',
    close: 'm12.71 12 8.15 8.15-.71.71L12 12.71l-8.15 8.15-.71-.71L11.29 12 3.15 3.85l.71-.71L12 11.29l8.15-8.15.71.71L12.71 12z',
    heart: 'M16.5 3c-1.74 0-3.41.88-4.5 2.28C10.91 3.88 9.24 3 7.5 3 4.42 3 2 5.64 2 8.99c0 4.12 3.4 7.48 8.55 12.58L12 23l1.45-1.44C18.6 16.47 22 13.11 22 8.99 22 5.64 19.58 3 16.5 3z',
    heartFilled: 'M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z',
    studio: 'M12 2L3.34 7v10L12 22l8.66-5V7L12 2zm7.66 14.42L12 20.84l-7.66-4.42V7.58L12 3.16l7.66 4.42v8.84zM10 15.5l6-3.5-6-3.5v7z',
    shield: 'M12 2L4 5v6.09c0 5.05 3.41 9.76 8 10.91 4.59-1.15 8-5.86 8-10.91V5l-8-3zm-1.5 12.5-2.8-2.8-.7.7 3.5 3.5 6.5-6.5-.7-.7-5.8 5.8z',
    settings: 'M12 9.5c1.38 0 2.5 1.12 2.5 2.5s-1.12 2.5-2.5 2.5-2.5-1.12-2.5-2.5 1.12-2.5 2.5-2.5M14 2h-4l-.74 2.96c-.73.27-1.4.66-2 1.14l-2.92-.83-2 3.46 2.19 2.13c-.06.37-.09.75-.09 1.14s.03.77.09 1.14l-2.19 2.13 2 3.46 2.92-.83c.6.48 1.27.87 2 1.14L10 22h4l.74-2.96c.73-.27 1.4-.66 2-1.14l2.92.83 2-3.46-2.19-2.13c.06-.37.09-.75.09-1.14s-.03-.77-.09-1.14l2.19-2.13-2-3.46-2.92.83c-.6-.48-1.27-.87-2-1.14L14 2z',
    moon: 'M12.74 3.04A9 9 0 1 0 20.96 15.26 7.5 7.5 0 0 1 12.74 3.04z',
    sun: 'M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zm-.5-5h1v3h-1V2zm0 17h1v3h-1v-3zM2 11.5h3v1H2v-1zm17 0h3v1h-3v-1z',
    eyeComfort: 'M12 5c-4.97 0-9.19 3.11-10.8 7.5C2.81 16.89 7.03 20 12 20s9.19-3.11 10.8-7.5C21.19 8.11 16.97 5 12 5zm0 12.5a5 5 0 1 1 0-10 5 5 0 0 1 0 10z',
    keyboard: 'M20 5H4c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm-9 3h2v2h-2V8zm0 3h2v2h-2v-2zM8 8h2v2H8V8zm0 3h2v2H8v-2zm0 4h8v1H8v-1zm6-7h2v2h-2V8zm0 3h2v2h-2v-2z',
    playlist: 'M22 7H2v1h20V7zm-9 5H2v-1h11v1zm0 4H2v-1h11v1zm2 3v-8l7 4-7 4z',
    live: 'M14 12c0 1.1-.9 2-2 2s-2-.9-2-2 .9-2 2-2 2 .9 2 2zM8.48 8.45l-.71-.7C6.68 8.83 6 10.34 6 12s.68 3.17 1.77 4.25l.71-.71C7.57 14.64 7 13.39 7 12s.57-2.64 1.48-3.55zm7.75-.7-.71.71c.91.9 1.48 2.15 1.48 3.54s-.57 2.64-1.48 3.55l.71.71C17.32 15.17 18 13.66 18 12s-.68-3.17-1.77-4.25z',
    transcript: 'M4 4h16v16H4V4zm1 1v14h14V5H5zm2 3h10v1H7V8zm0 3h10v1H7v-1zm0 3h6v1H7v-1z',
    note: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6zm4 18H6V4h7v5h5v11z',
    check: 'M9 16.2 4.8 12l-.7.7L9 17.6 20.1 6.5l-.7-.7L9 16.2z',
    plus: 'M20 12h-8v8h-1v-8H3v-1h8V3h1v8h8v1z',
    link: 'M3.9 12c0-1.71 1.39-3.1 3.1-3.1h4V7H7a5 5 0 0 0 0 10h4v-1.9H7c-1.71 0-3.1-1.39-3.1-3.1zM8 13h8v-2H8v2zm9-6h-4v1.9h4c1.71 0 3.1 1.39 3.1 3.1s-1.39 3.1-3.1 3.1h-4V17h4a5 5 0 0 0 0-10z',
    upload: 'M9 16h6v-6h4l-7-7-7 7h4v6zm-4 2h14v1H5v-1z',
    volumeOn: 'M14.5 12c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM5 9v6h4l5 5V4L9 9H5zm11.5-5.77v1.04c2.89.86 5 3.54 5 6.73s-2.11 5.85-5 6.71v1.04c3.45-.89 6-4.01 6-7.75s-2.55-6.86-6-7.77z',
    volumeOff: 'M3.15 3.85l.7-.7 17 17-.7.7-4.09-4.09A8.74 8.74 0 0 1 14 18.77v-1.05c.54-.17 1.05-.42 1.52-.73l-1.52-1.52V20l-5-5H5V9h3.29L3.15 3.85zM14 4v5.73l-2.8-2.8L14 4z',
    focus: 'M4 4h6v1H5v5H4V4zm10 0h6v6h-1V5h-5V4zM4 14h1v5h5v1H4v-6zm15 5v-5h1v6h-6v-1h5zM8 8h8v8H8V8z',
    copy: 'M11 2H4v14h1V3h6V2zm9 4H8v16h12V6zm-1 15H9V7h10v14z',
    cc: 'M4 5h16v14H4V5zm1 1v12h14V6H5zm2 3h4v2H9.5v-1h-1v4h1v-1H11v2H7V9zm6 0h4v2h-1.5v-1h-1v4h1v-1H17v2h-4V9z',
    descLines: 'M21 6H3v1.6h18V6zm0 5.2H3v1.6h18v-1.6zM21 16.4H9V18h12v-1.6z',
    bookmark: 'M17 3H7c-1.1 0-2 .9-2 2v16l7-3 7 3V5c0-1.1-.9-2-2-2zm0 15.82-5-2.14-5 2.14V5h10v13.82z',
    ccBox: 'M19 4H5c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zM7 9.5c0-.55.45-1 1-1h2c.55 0 1 .45 1 1v.75H9.5v-.5h-1v4.5h1v-.5H11v.75c0 .55-.45 1-1 1H8c-.55 0-1-.45-1-1v-5zm6 0c0-.55.45-1 1-1h2c.55 0 1 .45 1 1v.75h-1.5v-.5h-1v4.5h1v-.5H17v.75c0 .55-.45 1-1 1h-2c-.55 0-1-.45-1-1v-5z',
    expandDiag: 'M5 5h5.5v1.6H7.73l4.64 4.64-1.13 1.13L6.6 7.73V10.5H5V5zm14 14h-5.5v-1.6h2.77l-4.64-4.64 1.13-1.13 4.64 4.64V13.5H19V19z',
    speedPlay: 'M10 8v8l6-4-6-4zm2-6v1.8c4.52 0 8.2 3.68 8.2 8.2s-3.68 8.2-8.2 8.2V22c5.52 0 10-4.48 10-10S17.52 2 12 2z',
    people: 'M16 11c1.66 0 2.99-1.34 2.99-3S17.66 5 16 5s-3 1.34-3 3 1.34 3 3 3zm-8 0c1.66 0 2.99-1.34 2.99-3S9.66 5 8 5 5 6.34 5 8s1.34 3 3 3zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5c0-2.33-4.67-3.5-7-3.5zm8 0c-.29 0-.62.02-.97.05 1.16.84 1.97 1.97 1.97 3.45V19h6v-2.5c0-2.33-4.67-3.5-7-3.5z',
    school: 'M12 3 1 9l4 2.18v6L12 21l7-3.82v-6l2-1.09V17h2V9L12 3zm6.82 6L12 12.72 5.18 9 12 5.28 18.82 9zM17 15.99l-5 2.73-5-2.73v-3.72L12 15l5-2.73v3.72z',
    video: 'M10 8l6 4-6 4V8zm11-5v18H3V3h18zm-1 1H4v16h16V4z',
    embedCode: 'M9.4 16.6 4.8 12l4.6-4.6L8 6l-6 6 6 6 1.4-1.4zm5.2 0 4.6-4.6-4.6-4.6L16 6l6 6-6 6-1.4-1.4z',
    statsNerds: 'M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zM9 17H7v-7h2v7zm4 0h-2V7h2v10zm4 0h-2v-4h2v4z',
    gridView: 'M3 3h8v8H3V3zm10 0h8v8h-8V3zM3 13h8v8H3v-8zm10 0h8v8h-8v-8z',
    sync: 'M12 4V1L8 5l4 4V6c3.31 0 6 2.69 6 6 0 1.01-.25 1.97-.7 2.8l1.46 1.46A7.93 7.93 0 0 0 20 12c0-4.42-3.58-8-8-8zm0 14c-3.31 0-6-2.69-6-6 0-1.01.25-1.97.7-2.8L5.24 7.74A7.93 7.93 0 0 0 4 12c0 4.42 3.58 8 8 8v3l4-4-4-4v3z',
    external: 'M19 19H5V5h7V3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14c1.1 0 2-.9 2-2v-7h-2v7zM14 3v2h3.59l-9.83 9.83 1.41 1.41L19 6.41V10h2V3h-7z'
  };

  window.ytIcon = function (name, size, cls) {
    const s = size || 20;
    const p = YT_PATHS[name] || YT_PATHS.video;
    return `<svg class="yt-svg ${cls || ''}" width="${s}" height="${s}" viewBox="0 0 24 24" aria-hidden="true"><path d="${p}"/></svg>`;
  };

  window.YT_VERIFIED_SVG = `<svg class="yt-svg" width="14" height="14" viewBox="0 0 24 24" style="display:inline-block;vertical-align:middle;opacity:0.85" aria-label="تصدیق شدہ"><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10 10-4.5 10-10S17.5 2 12 2zM9.8 17.3l-4.2-4.1L7 11.8l2.8 2.7L17 7.4l1.4 1.4-8.6 8.5z"/></svg>`;
  window.YT_SHORTS_SVG = `<svg width="24" height="24" viewBox="0 0 24 24" style="flex-shrink:0"><path fill="#ff0033" d="M17.77 10.32l-1.2-.5L18 9.06c1.84-.96 2.53-3.23 1.56-5.06s-3.24-2.53-5.07-1.56L6 6.94c-1.29.68-2.07 2.04-2 3.49.07 1.42.93 2.67 2.22 3.25.03.01 1.2.5 1.2.5L6 14.93c-1.83.97-2.53 3.24-1.56 5.07.97 1.83 3.24 2.53 5.07 1.56l8.5-4.5c1.29-.68 2.06-2.04 1.99-3.49-.07-1.42-.94-2.68-2.23-3.25z"/><path fill="#fff" d="M10 14.65v-5.3L15 12l-5 2.65z"/></svg>`;

  /* ==================== 2. KEVLAR STATE & LOCAL PREFERENCES ==================== */
  const KSTATE = {
    guideMini: localStorage.getItem('sj_yt_guide_mini') === '1',
    guideScholarsExpanded: false,
    nastaliqMode: localStorage.getItem('sj_yt_nastaliq') !== '0',
    hoverPreviewEnabled: localStorage.getItem('sj_yt_hover_preview') === '1',
    hoverUnmuted: localStorage.getItem('sj_yt_hover_unmuted') === '1',
    hoverTimer: null,
    activeHoverId: null,
    shortsShelfDismissed: localStorage.getItem('sj_yt_hide_shorts_shelf') === '1',
    customFeeds: readLs('sj_yt_custom_feeds_v1', []),
    activeCustomFeed: null,
    hiddenVideos: new Set(readLs('sj_yt_hidden_videos_v1', [])),
    hiddenSpeakers: new Set(readLs('sj_yt_hidden_speakers_v1', [])),
    queue: readLs('sj_yt_custom_queue_v1', []),
    shuffle: false,
    repeat: 'off', // 'off' | 'all' | 'one'
    bellLevel: localStorage.getItem('sj_yt_bell_level') || 'all',
    ambientEnabled: localStorage.getItem('sj_yt_ambient') !== '0',
    statsForNerdsOpen: false,
    watchRelFilter: 'all',
    upNextTimer: null,
    upNextCountdown: 5,
    spaceHoldTimer: null,
    spaceBoosting: false,
    preBoostSpeed: 1,
    // Shorts 1:1 Vertical Reel State
    shortsDisplayMode: 'reel', // 'reel' | 'grid'
    shortsList: [],
    shortIdx: 0,
    shortPaused: false,
    shortMuted: false,
    shortVolume: 100,
    shortSpeed: 1,
    shortAutoScroll: localStorage.getItem('sj_yt_short_autoscroll') === '1',
    shortCaptionsOn: false,
    shortCaptionsCache: {},
    shortCurTime: 0,
    shortDuration: 58,
    shortSideTab: '',
    shortSideId: '',
    shortObserver: null,
    shortTickTimer: null,
    lastShortYtInfoTs: 0,
    userInteracted: false
  };
  window.KevlarState = KSTATE;

  function readLs(k, fb) {
    try {
      const v = localStorage.getItem(k);
      return v ? JSON.parse(v) : fb;
    } catch (_) {
      return fb;
    }
  }
  function writeLs(k, v) {
    try {
      localStorage.setItem(k, JSON.stringify(v));
    } catch (_) {}
  }
  function core() {
    return window.JamiatTubeCore || null;
  }
  function esc(s) {
    return String(s === undefined || s === null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }
  function urNum(n) {
    const c = core();
    return c && c.toUrduDigits ? c.toUrduDigits(n) : String(n ?? '');
  }
  function fmtMmSs(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    const pad = x => (x < 10 ? '0' + x : String(x));
    return h > 0 ? `${h}:${pad(m)}:${pad(r)}` : `${m}:${pad(r)}`;
  }
  function ytOriginParams() {
    if (location.protocol === 'http:' || location.protocol === 'https:') {
      return `&origin=${encodeURIComponent(location.origin)}&widget_referrer=${encodeURIComponent(location.href)}`;
    }
    return '';
  }

  /* ==================== 3. TOP PROGRESS BAR, DROPDOWNS & 3-MODE THEME ==================== */
  window.startKevlarNavProgress = function () {
    const bar = document.getElementById('ytNavProgress');
    if (!bar) return;
    bar.classList.add('active');
    bar.style.width = '68%';
    clearTimeout(window.__kevNavT);
    window.__kevNavT = setTimeout(() => {
      bar.style.width = '100%';
      setTimeout(() => {
        bar.classList.remove('active');
        bar.style.width = '0%';
      }, 180);
    }, 180);
  };

  window.closeAllKevlarDropdowns = function () {
    document.querySelectorAll('.yt-dropdown.open, .yt-ctx-menu.open, .yt-short-popover.open').forEach(el => {
      el.classList.remove('open');
    });
    document.querySelectorAll('.yt-short-frame.menu-open').forEach(el => el.classList.remove('menu-open'));
    document.querySelectorAll('.yt-short-dots-btn.open').forEach(el => el.classList.remove('open'));
  };

  window.toggleKevlarDropdown = function (id, ev) {
    if (ev) ev.stopPropagation();
    const el = document.getElementById(id);
    if (!el) return;
    const wasOpen = el.classList.contains('open');
    window.closeAllKevlarDropdowns();
    if (!wasOpen) {
      if (id === 'themeMenu') renderKevlarThemeMenu();
      el.classList.add('open');
    }
  };

  document.addEventListener('click', e => {
    if (!e.target.closest('.yt-dropdown, .yt-ctx-menu, .yt-short-popover, .yt-upload-btn, #ytThemeToggleBtn, #watchMoreBtn, .bell-wrap, .yt-card-dots, .yt-short-dots-btn')) {
      window.closeAllKevlarDropdowns();
    }
  });

  function currentThemeMode() {
    const attr = document.documentElement.getAttribute('data-theme');
    if (attr === 'light' || attr === 'comfort' || attr === 'dark') return attr;
    return 'dark';
  }

  window.setKevlarTheme = function (mode) {
    const norm = (mode === 'sepia' || mode === 'comfort') ? 'comfort' : (mode === 'light' ? 'light' : 'dark');
    document.documentElement.setAttribute('data-theme', norm);
    document.body.classList.toggle('yt-dark-mode', norm === 'dark');
    document.body.classList.toggle('yt-sepia-mode', norm === 'comfort');
    document.body.classList.toggle('urdu-nastaliq', KSTATE.nastaliqMode);
    localStorage.setItem('sj_yt_theme_v2', norm === 'comfort' ? 'sepia' : norm);
    const ic = document.getElementById('themeHeaderIcon');
    if (ic) {
      ic.innerHTML = window.ytIcon(norm === 'dark' ? 'moon' : (norm === 'comfort' ? 'eyeComfort' : 'sun'), 22);
    }
    const lbl = document.getElementById('ytThemeLabel');
    if (lbl) {
      lbl.textContent = norm === 'dark' ? 'تاریک موڈ' : (norm === 'comfort' ? 'قرطاس موڈ' : 'روشن موڈ');
    }
    renderKevlarThemeMenu();
  };

  function renderKevlarThemeMenu() {
    const menu = document.getElementById('themeMenu');
    if (!menu) return;
    const cur = currentThemeMode();
    menu.innerHTML = `
      <div style="padding:8px 16px;font-size:12px;font-weight:600;color:var(--yt-text-secondary)">ظاہری تھیم اور مطالعہ ترتیبات</div>
      <button type="button" class="yt-menu-item" onclick="setKevlarTheme('dark');closeAllKevlarDropdowns()">
        ${window.ytIcon('moon', 20)}<span style="flex:1">تاریک سنیما موڈ (Dark)</span>${cur === 'dark' ? window.ytIcon('check', 18) : ''}
      </button>
      <button type="button" class="yt-menu-item" onclick="setKevlarTheme('light');closeAllKevlarDropdowns()">
        ${window.ytIcon('sun', 20)}<span style="flex:1">روشن موڈ (Light)</span>${cur === 'light' ? window.ytIcon('check', 18) : ''}
      </button>
      <button type="button" class="yt-menu-item" onclick="setKevlarTheme('comfort');closeAllKevlarDropdowns()">
        ${window.ytIcon('eyeComfort', 20)}<span style="flex:1">راحتِ نظر قرطاس موڈ (Comfort)</span>${cur === 'comfort' ? window.ytIcon('check', 18) : ''}
      </button>
      <div class="yt-menu-div"></div>
      <button type="button" class="yt-menu-item" onclick="toggleKevlarNastaliqMode()">
        ${window.ytIcon('book', 20)}<span style="flex:1">نستعلیق مطالعہ خط</span>${KSTATE.nastaliqMode ? window.ytIcon('check', 18) : ''}
      </button>
      <button type="button" class="yt-menu-item" onclick="toggleKevlarHoverPreviewPref()">
        ${window.ytIcon('play', 20)}<span style="flex:1">کارڈ ہوور پیش نظارہ</span>${KSTATE.hoverPreviewEnabled ? window.ytIcon('check', 18) : ''}
      </button>
      <div class="yt-menu-div"></div>
      <button type="button" class="yt-menu-item" onclick="closeAllKevlarDropdowns();openKevlarShortcutsModal()">
        ${window.ytIcon('keyboard', 20)}<span>کی بورڈ شارٹ کٹس (?)</span>
      </button>
    `;
  }

  window.toggleKevlarNastaliqMode = function () {
    KSTATE.nastaliqMode = !KSTATE.nastaliqMode;
    localStorage.setItem('sj_yt_nastaliq', KSTATE.nastaliqMode ? '1' : '0');
    document.body.classList.toggle('urdu-nastaliq', KSTATE.nastaliqMode);
    renderKevlarThemeMenu();
    if (window.showYtToast) window.showYtToast(KSTATE.nastaliqMode ? 'نستعلیق مطالعہ موڈ فعال' : 'معیاری نسخ خط فعال');
  };

  window.toggleKevlarHoverPreviewPref = function () {
    KSTATE.hoverPreviewEnabled = !KSTATE.hoverPreviewEnabled;
    localStorage.setItem('sj_yt_hover_preview', KSTATE.hoverPreviewEnabled ? '1' : '0');
    if (!KSTATE.hoverPreviewEnabled) window.stopAllKevlarHoverPreviews();
    renderKevlarThemeMenu();
    if (window.showYtToast) window.showYtToast(KSTATE.hoverPreviewEnabled ? 'ہوور ویڈیو پیش نظارہ فعال' : 'ہوور پیش نظارہ بند');
  };

  /* ==================== 4. COLLAPSIBLE GUIDE SIDEBAR & DRAWER ==================== */
  window.toggleKevlarGuide = function () {
    const isWatchOrOverlay = document.body.classList.contains('watch-mode') || window.innerWidth <= 1312;
    if (isWatchOrOverlay) {
      const open = !document.body.classList.contains('drawer-open');
      document.body.classList.toggle('drawer-open', open);
      document.getElementById('scrim')?.classList.toggle('open', open);
      return;
    }
    KSTATE.guideMini = !KSTATE.guideMini;
    localStorage.setItem('sj_yt_guide_mini', KSTATE.guideMini ? '1' : '0');
    document.body.classList.toggle('guide-mini', KSTATE.guideMini);
  };

  window.closeKevlarDrawer = function () {
    document.body.classList.remove('drawer-open');
    document.getElementById('scrim')?.classList.remove('open');
  };

  window.syncKevlarActiveNav = function (tabName) {
    document.querySelectorAll('[data-kev-nav]').forEach(el => {
      el.classList.toggle('active', el.getAttribute('data-kev-nav') === tabName);
    });
    document.querySelectorAll('.yt-ch-tab[data-tab]').forEach(el => {
      el.classList.toggle('active', el.getAttribute('data-tab') === tabName);
    });
  };

  window.populateKevlarGuideScholars = function () {
    const box = document.getElementById('guideScholarsList');
    const c = core();
    if (!box || !c || !c.getAllItems) return;
    const counts = {};
    c.getAllItems().forEach(it => {
      const sp = String(it.speaker || '').trim();
      if (window.isOfficialScholarName && window.isOfficialScholarName(sp)) {
        counts[sp] = (counts[sp] || 0) + 1;
      }
    });
    const sorted = Object.entries(counts).sort((a, b) => b[1] - a[1]);
    const vis = KSTATE.guideScholarsExpanded ? sorted : sorted.slice(0, 7);
    const colors = ['#059669', '#0284c7', '#7c3aed', '#b45309', '#be123c', '#0f766e', '#4338ca'];
    let html = vis.map(([name, cnt], idx) => {
      const shortLbl = name.replace(/^فضیلۃ\s+الشیخ\s+/, '').replace(/\s+حفظہ\s+اللہ|\s+رحمہ\s+اللہ/g, '');
      const ch = shortLbl.trim().charAt(0) || 'ع';
      return `
        <button type="button" class="yt-guide-item" onclick="closeKevlarDrawer();exitWatchIfActive();filterBySpeakerName('${esc(name)}')" title="${esc(name)}">
          <span class="yt-ch-pic" style="width:24px;height:24px;font-size:11.5px;background:${colors[idx % colors.length]}">${esc(ch)}</span>
          <span class="guide-lbl">${esc(shortLbl)}</span>
          <span class="guide-cnt yt-num">${urNum(cnt)}</span>
        </button>
      `;
    }).join('');
    if (sorted.length > 7) {
      html += `
        <button type="button" class="yt-guide-item" onclick="window.__toggleGuideScholarsExpand()">
          ${window.ytIcon(KSTATE.guideScholarsExpanded ? 'chevronUp' : 'chevronDown', 20)}
          <span class="guide-lbl">${KSTATE.guideScholarsExpanded ? 'کم دکھائیں' : `مزید ${urNum(sorted.length - 7)} مشائخ دکھائیں`}</span>
        </button>
      `;
    }
    box.innerHTML = html;
  };

  window.__toggleGuideScholarsExpand = function () {
    KSTATE.guideScholarsExpanded = !KSTATE.guideScholarsExpanded;
    window.populateKevlarGuideScholars();
  };

  window.exitWatchIfActive = function () {
    if (document.body.classList.contains('watch-mode') && window.closeWatchTheater) {
      window.closeWatchTheater();
    }
  };

  window.openGlobalTranscriptSearchFocus = function () {
    window.closeKevlarDrawer();
    window.exitWatchIfActive();
    if (document.body.classList.contains('shorts-mode') && window.switchYtTab) {
      window.switchYtTab('home');
    }
    const sec = document.getElementById('jtGlobalTranscriptSearchSection');
    if (sec) sec.style.display = 'block';
    const inp = document.getElementById('jtGlobalTranscriptSearchInput');
    if (inp) {
      inp.focus();
      sec?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  };

  /* ==================== 5. CHIPS SCROLL, CUSTOM PROMPT FEEDS & GENERIC KEVLAR MODAL ==================== */
  window.scrollKevlarChips = function (trackId, dir) {
    const row = document.getElementById(trackId);
    if (!row) return;
    const step = Math.max(240, row.clientWidth * 0.55);
    row.scrollBy({ left: dir * step, behavior: 'smooth' });
  };

  window.openKevlarModal = function (html) {
    const bg = document.getElementById('kevlarModalBg');
    const body = document.getElementById('kevlarModalBody');
    if (!bg || !body) return;
    body.innerHTML = html;
    bg.classList.add('open');
  };

  window.closeKevlarModal = function () {
    document.getElementById('kevlarModalBg')?.classList.remove('open');
  };

  window.openCustomFeedModal = function () {
    window.openKevlarModal(`
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">
        <h3 style="font-size:18px;font-weight:700;margin:0;display:flex;align-items:center;gap:8px">${window.ytIcon('sparkle', 22)}<span>اپنی مرضی کی علمی فیڈ بنائیں</span></h3>
        <button type="button" class="yt-icon-btn" onclick="closeKevlarModal()">${window.ytIcon('close', 20)}</button>
      </div>
      <p style="font-size:13px;color:var(--yt-text-secondary);margin-bottom:14px">اپنے مطلوبہ موضوع، شیخ یا دورانیے کی تفصیل لکھیں؛ یہ ٹیب آپ کے ہوم بار میں محفوظ ہو جائے گا۔</p>
      <input id="cfTitleIn" class="yt-in" placeholder="مختصر ٹیب نام (مثلاً: مختصر دروسِ توحید)" style="margin-bottom:8px">
      <textarea id="cfPromptIn" class="yt-in" rows="2" placeholder="کلیدی الفاظ لکھیں (مثلاً: توحید عقیدہ، یا سورۃ الحجرات، یا شیخ عبد السلام سلفی)" style="margin-bottom:10px"></textarea>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:14px">
        <button type="button" class="yt-chip" onclick="document.getElementById('cfTitleIn').value='توحید و عقیدہ';document.getElementById('cfPromptIn').value='توحید عقیدہ منہج'">توحید و عقیدہ</button>
        <button type="button" class="yt-chip" onclick="document.getElementById('cfTitleIn').value='تفسیرِ قرآن';document.getElementById('cfPromptIn').value='تفسیر سورۃ قرآن'">تفسیرِ قرآن</button>
        <button type="button" class="yt-chip" onclick="document.getElementById('cfTitleIn').value='فقہ و رمضان';document.getElementById('cfPromptIn').value='نماز زکوٰۃ رمضان روزہ'">فقہ و مسائل</button>
      </div>
      <button type="button" class="yt-sub-pill" style="width:100%;justify-content:center" onclick="saveCustomFeedPrompt()">کسٹم فیڈ محفوظ اور فعال کریں</button>
    `);
  };

  window.saveCustomFeedPrompt = function () {
    const prompt = (document.getElementById('cfPromptIn')?.value || '').trim();
    const title = (document.getElementById('cfTitleIn')?.value || prompt.slice(0, 24)).trim();
    if (!prompt) {
      if (window.showYtToast) window.showYtToast('براہِ کرم اپنی فیڈ کی تفصیل لکھیں');
      return;
    }
    if (KSTATE.customFeeds.length >= 6) KSTATE.customFeeds.shift();
    const entry = { id: Date.now(), title, prompt };
    KSTATE.customFeeds.push(entry);
    writeLs('sj_yt_custom_feeds_v1', KSTATE.customFeeds);
    window.closeKevlarModal();
    window.renderCustomFeedChips();
    window.activateCustomFeed(entry.id);
    if (window.showYtToast) window.showYtToast(`کسٹم فیڈ «${title}» ہوم بار میں شامل ہو گئی`);
  };

  window.renderCustomFeedChips = function () {
    const host = document.getElementById('customFeedsChipSlot');
    if (!host) return;
    host.innerHTML = KSTATE.customFeeds.map(cf => `
      <button type="button" class="yt-chip ${KSTATE.activeCustomFeed && KSTATE.activeCustomFeed.id === cf.id ? 'active' : ''}" onclick="activateCustomFeed(${cf.id})">
        ${window.ytIcon('sparkle', 14)}<span>${esc(cf.title)}</span>
        <span style="opacity:0.75;display:inline-flex" onclick="deleteCustomFeedChip(event, ${cf.id})" title="ہٹائیں">${window.ytIcon('close', 13)}</span>
      </button>
    `).join('');
  };

  window.activateCustomFeed = function (id) {
    const cf = KSTATE.customFeeds.find(x => x.id === id) || null;
    KSTATE.activeCustomFeed = cf;
    const inp = document.getElementById('ytSearchInput');
    if (inp && cf) {
      inp.value = cf.prompt;
      inp.dispatchEvent(new Event('input', { bubbles: true }));
    }
    window.renderCustomFeedChips();
  };

  window.deleteCustomFeedChip = function (ev, id) {
    ev.stopPropagation();
    KSTATE.customFeeds = KSTATE.customFeeds.filter(x => x.id !== id);
    writeLs('sj_yt_custom_feeds_v1', KSTATE.customFeeds);
    if (KSTATE.activeCustomFeed && KSTATE.activeCustomFeed.id === id) {
      KSTATE.activeCustomFeed = null;
      if (window.clearYtSearch) window.clearYtSearch();
    }
    window.renderCustomFeedChips();
  };

  window.dismissKevlarShortsShelf = function (hide) {
    KSTATE.shortsShelfDismissed = Boolean(hide);
    localStorage.setItem('sj_yt_hide_shorts_shelf', hide ? '1' : '0');
    const c = core();
    if (c && c.renderAllSections) c.renderAllSections();
    if (window.showYtToast) window.showYtToast(hide ? 'شارٹس شیلف چھپا دیا گیا' : 'شارٹس شیلف بحال کر دیا گیا');
  };

  /* ==================== 6. CARD HOVER PREVIEW, 3-DOT MENU & NOT-INTERESTED + UNDO ==================== */
  window.isKevlarItemHidden = function (v) {
    if (!v) return false;
    if (KSTATE.hiddenVideos.has(v.id)) return true;
    if (v.speaker && KSTATE.hiddenSpeakers.has(String(v.speaker).trim())) return true;
    return false;
  };

  window.stopAllKevlarHoverPreviews = function () {
    clearTimeout(KSTATE.hoverTimer);
    KSTATE.activeHoverId = null;
    document.querySelectorAll('.yt-hover-stage').forEach(el => el.remove());
  };

  window.onKevlarCardHoverIn = function (cardEl, itemId, ytId) {
    if (!KSTATE.hoverPreviewEnabled || !ytId) return;
    if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) return;
    clearTimeout(KSTATE.hoverTimer);
    KSTATE.hoverTimer = setTimeout(() => {
      if (!cardEl.matches(':hover')) return;
      window.stopAllKevlarHoverPreviews();
      KSTATE.activeHoverId = itemId;
      const thumb = cardEl.querySelector('.yt-thumb');
      if (!thumb) return;
      const startMuted = KSTATE.hoverUnmuted ? 0 : 1;
      const src = `https://www.youtube.com/embed/${encodeURIComponent(ytId)}?autoplay=1&mute=${startMuted}&controls=0&fs=0&rel=0&modestbranding=1&iv_load_policy=3&playsinline=1&enablejsapi=1${ytOriginParams()}`;
      const stage = document.createElement('div');
      stage.className = 'yt-hover-stage';
      stage.innerHTML = `
        <iframe id="hoverIfr_${esc(ytId)}" src="${esc(src)}" allow="autoplay; encrypted-media"></iframe>
        <div class="yt-hover-click-layer" onclick="event.stopPropagation();stopAllKevlarHoverPreviews();playYtItem('${esc(itemId)}')"></div>
        <div class="yt-hover-controls">
          <button type="button" class="yt-hover-pill" id="hoverVol_${esc(ytId)}" onclick="toggleKevlarHoverSound(event,'${esc(ytId)}')">
            ${window.ytIcon(startMuted ? 'volumeOff' : 'volumeOn', 17)}
            ${startMuted ? '' : '<span class="yt-eq-bars"><i></i><i></i><i></i></span>'}
          </button>
        </div>
      `;
      thumb.appendChild(stage);
      requestAnimationFrame(() => stage.classList.add('live'));
    }, 420);
  };

  window.onKevlarCardHoverOut = function (cardEl, itemId) {
    clearTimeout(KSTATE.hoverTimer);
    if (KSTATE.activeHoverId === itemId) KSTATE.activeHoverId = null;
    cardEl.querySelectorAll('.yt-hover-stage').forEach(el => el.remove());
  };

  window.toggleKevlarHoverSound = function (ev, ytId) {
    ev.stopPropagation();
    KSTATE.userInteracted = true;
    KSTATE.hoverUnmuted = !KSTATE.hoverUnmuted;
    localStorage.setItem('sj_yt_hover_unmuted', KSTATE.hoverUnmuted ? '1' : '0');
    const ifr = document.getElementById('hoverIfr_' + ytId);
    if (ifr && ifr.contentWindow) {
      ifr.contentWindow.postMessage(JSON.stringify({ event: 'command', func: KSTATE.hoverUnmuted ? 'unMute' : 'mute', args: [] }), '*');
      if (KSTATE.hoverUnmuted) ifr.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'playVideo', args: [] }), '*');
    }
    const btn = document.getElementById('hoverVol_' + ytId);
    if (btn) {
      btn.innerHTML = `${window.ytIcon(KSTATE.hoverUnmuted ? 'volumeOn' : 'volumeOff', 17)}${KSTATE.hoverUnmuted ? '<span class="yt-eq-bars"><i></i><i></i><i></i></span>' : ''}`;
    }
  };

  window.openKevlarCardMenu = function (ev, itemId) {
    ev.stopPropagation();
    ev.preventDefault();
    const c = core();
    const item = c && c.getAllItems ? c.getAllItems().find(v => v.id === itemId) : null;
    if (!item) return;
    const menu = document.getElementById('cardCtxMenu');
    if (!menu) return;
    const safeSpk = String(item.speaker || '').trim();
    menu.innerHTML = `
      <button type="button" class="yt-menu-item" onclick="addToKevlarQueue('${esc(item.id)}');closeAllKevlarDropdowns()">${window.ytIcon('queue', 20)}<span>قطار میں شامل کریں</span></button>
      <button type="button" class="yt-menu-item" onclick="quickToggleSave('${esc(item.id)}');closeAllKevlarDropdowns()">${window.ytIcon('watchLater', 20)}<span>بعد میں دیکھیں میں محفوظ کریں</span></button>
      <button type="button" class="yt-menu-item" onclick="closeAllKevlarDropdowns();if(window.openAddToCustomPlaylistPrompt){playYtItem('${esc(item.id)}');setTimeout(()=>openAddToCustomPlaylistPrompt(),220);}else{quickToggleSave('${esc(item.id)}');}">${window.ytIcon('save', 20)}<span>پلے لسٹ میں محفوظ کریں</span></button>
      <button type="button" class="yt-menu-item" onclick="closeAllKevlarDropdowns();openKevlarShareModal('${esc(item.id)}')">${window.ytIcon('share', 20)}<span>شیئر کریں</span></button>
      <div class="yt-menu-div"></div>
      <button type="button" class="yt-menu-item" onclick="closeAllKevlarDropdowns();hideKevlarFeedItem('video','${esc(item.id)}')">${window.ytIcon('notInterested', 20)}<span>دلچسپی نہیں</span></button>
      ${safeSpk ? `<button type="button" class="yt-menu-item" onclick="closeAllKevlarDropdowns();hideKevlarFeedItem('speaker','${esc(safeSpk)}')">${window.ytIcon('dontRecommend', 20)}<span>اس مقرر کی تجاویز کم کریں</span></button>` : ''}
      <button type="button" class="yt-menu-item" onclick="closeAllKevlarDropdowns();playYtItem('${esc(item.id)}');setTimeout(()=>switchJtWorkspaceTab&&switchJtWorkspaceTab('comments'),350)">${window.ytIcon('flag', 20)}<span>مسئلہ رپورٹ کریں</span></button>
    `;
    const x = Math.min(window.innerWidth - 282, Math.max(10, ev.clientX - 135));
    const y = Math.min(window.innerHeight - 315, Math.max(60, ev.clientY + 6));
    menu.style.left = x + 'px';
    menu.style.top = y + 'px';
    menu.classList.add('open');
  };

  window.hideKevlarFeedItem = function (kind, target) {
    if (kind === 'speaker') {
      KSTATE.hiddenSpeakers.add(target);
      writeLs('sj_yt_hidden_speakers_v1', [...KSTATE.hiddenSpeakers]);
    } else {
      KSTATE.hiddenVideos.add(target);
      writeLs('sj_yt_hidden_videos_v1', [...KSTATE.hiddenVideos]);
      document.getElementById('card_' + target)?.remove();
    }
    const c = core();
    if (kind === 'speaker' && c && c.renderAllSections) c.renderAllSections();
    showKevlarUndoToast(
      kind === 'speaker' ? 'اس مقرر کی تجاویز ہوم فیڈ سے چھپا دی گئیں' : 'ویڈیو فیڈ سے ہٹا دی گئی',
      () => {
        if (kind === 'speaker') {
          KSTATE.hiddenSpeakers.delete(target);
          writeLs('sj_yt_hidden_speakers_v1', [...KSTATE.hiddenSpeakers]);
        } else {
          KSTATE.hiddenVideos.delete(target);
          writeLs('sj_yt_hidden_videos_v1', [...KSTATE.hiddenVideos]);
        }
        if (c && c.renderAllSections) c.renderAllSections();
        if (window.showYtToast) window.showYtToast('تبدیلی واپس لے لی گئی');
      }
    );
  };

  function showKevlarUndoToast(msg, onUndo) {
    const toast = document.getElementById('ytToast');
    const txt = document.getElementById('ytToastText');
    const act = document.getElementById('ytToastAction');
    if (!toast || !txt) return;
    txt.textContent = msg;
    if (act) {
      act.innerHTML = '';
      if (typeof onUndo === 'function') {
        const b = document.createElement('button');
        b.type = 'button';
        b.style.cssText = 'color:var(--yt-blue);font-weight:700;padding:2px 8px;border-radius:6px;background:transparent;';
        b.textContent = 'واپس لائیں';
        b.onclick = () => {
          toast.classList.remove('show');
          act.innerHTML = '';
          onUndo();
        };
        act.appendChild(b);
      }
    }
    toast.classList.add('show');
    clearTimeout(window.__ytToastTimer);
    window.__ytToastTimer = setTimeout(() => {
      toast.classList.remove('show');
      if (act) act.innerHTML = '';
    }, 5200);
  }

  /* ==================== 7. CUSTOM PLAYBACK QUEUE & PLAYLIST DETAIL VIEW ==================== */
  window.addToKevlarQueue = function (itemId) {
    const c = core();
    const item = c && c.getAllItems ? c.getAllItems().find(v => v.id === itemId) : null;
    if (!item) return;
    if (!KSTATE.queue.some(q => q.id === item.id)) {
      KSTATE.queue.push({
        id: item.id,
        youtubeId: item.youtubeId || '',
        title: item.title || '',
        speaker: item.speaker || '',
        thumb: item.thumbnailUrl || (item.youtubeId ? `https://img.youtube.com/vi/${item.youtubeId}/hqdefault.jpg` : '')
      });
      writeLs('sj_yt_custom_queue_v1', KSTATE.queue);
    }
    window.updateKevlarQueueBadge();
    if (window.showYtToast) window.showYtToast('ویڈیو پلے بیک قطار میں شامل کر دی گئی');
  };

  window.updateKevlarQueueBadge = function () {
    const btn = document.getElementById('queueHeaderBtn');
    const badge = document.getElementById('queueBadge');
    if (btn && badge) {
      btn.style.display = KSTATE.queue.length ? 'inline-flex' : 'none';
      badge.textContent = urNum(KSTATE.queue.length);
    }
    const mq = document.getElementById('miniQueueInfo');
    if (mq) mq.textContent = KSTATE.queue.length ? `قطار: ${urNum(KSTATE.queue.length)}` : '';
  };

  window.openKevlarQueueModal = function () {
    window.openKevlarModal(`
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;flex-wrap:wrap;gap:8px">
        <h3 style="font-size:18px;font-weight:700;margin:0;display:flex;align-items:center;gap:8px">${window.ytIcon('queue', 22)}<span>پلے بیک قطار (<span class="yt-num">${urNum(KSTATE.queue.length)}</span>)</span></h3>
        <div style="display:flex;gap:6px;align-items:center">
          <button type="button" class="yt-pill sm ${KSTATE.shuffle ? 'active' : ''}" onclick="KevlarState.shuffle=!KevlarState.shuffle;openKevlarQueueModal()">${window.ytIcon('shuffle', 16)}<span>شفل</span></button>
          <button type="button" class="yt-pill sm ${KSTATE.repeat !== 'off' ? 'active' : ''}" onclick="KevlarState.repeat=KevlarState.repeat==='off'?'all':(KevlarState.repeat==='all'?'one':'off');openKevlarQueueModal()">${window.ytIcon('loop', 16)}<span>لوپ: ${esc(KSTATE.repeat)}</span></button>
          <button type="button" class="yt-pill sm" onclick="clearKevlarQueue();closeKevlarModal()">صاف کریں</button>
          <button type="button" class="yt-icon-btn" onclick="closeKevlarModal()">${window.ytIcon('close', 20)}</button>
        </div>
      </div>
      ${KSTATE.queue.map((q, i) => `
        <div style="display:flex;align-items:center;gap:12px;padding:8px 0;border-bottom:1px solid var(--yt-border)">
          <span class="yt-num" style="color:var(--yt-text-secondary);width:20px">${urNum(i + 1)}</span>
          <img src="${esc(q.thumb)}" style="width:84px;height:47px;object-fit:cover;border-radius:6px" alt="">
          <div style="flex:1;min-width:0;cursor:pointer;font-weight:500" onclick="closeKevlarModal();playYtItem('${esc(q.id)}')">${esc(q.title)}</div>
          <button type="button" class="yt-icon-btn" style="width:32px;height:32px" onclick="removeKevlarQueueIdx(${i})">${window.ytIcon('close', 18)}</button>
        </div>
      `).join('') || '<p style="color:var(--yt-text-secondary)">قطار خالی ہے۔ کسی بھی ویڈیو کے ۳-نقطہ مینو سے ویڈیوز شامل کریں۔</p>'}
    `);
  };

  window.clearKevlarQueue = function () {
    KSTATE.queue = [];
    writeLs('sj_yt_custom_queue_v1', []);
    window.updateKevlarQueueBadge();
  };

  window.removeKevlarQueueIdx = function (idx) {
    KSTATE.queue.splice(idx, 1);
    writeLs('sj_yt_custom_queue_v1', KSTATE.queue);
    window.updateKevlarQueueBadge();
    window.openKevlarQueueModal();
  };

  window.openPlaylistDetailView = function (playlistId) {
    const c = core();
    if (!c || !c.getAllItems) return;
    const pl = c.getAllItems().find(x => x.id === playlistId);
    if (!pl) return;
    window.exitWatchIfActive();
    if (window.switchYtTab) window.switchYtTab('playlists');
    const detail = document.getElementById('playlistDetailView');
    const gridWrap = document.getElementById('playlistsMainGridWrap');
    if (!detail) {
      window.playYtItem(playlistId);
      return;
    }
    const eps = window.getSeriesEpisodesForPlaylist ? window.getSeriesEpisodesForPlaylist(pl) : [];
    const listToRender = eps.length ? eps : [pl];
    const firstId = listToRender[0].id;
    const randId = listToRender[Math.floor(Math.random() * listToRender.length)].id;
    if (gridWrap) gridWrap.style.display = 'none';
    detail.style.display = 'block';
    detail.innerHTML = `
      <div class="yt-box" style="margin-top:12px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:14px">
        <div>
          <button type="button" class="yt-pill sm" style="margin-bottom:10px" onclick="closePlaylistDetailView()">← تمام پلے لسٹس پر واپس</button>
          <h2 class="yt-h2">${window.ytIcon('playlist', 24)}<span>${esc(pl.title)}</span></h2>
          <div style="color:var(--yt-text-secondary);font-size:13px;margin-top:4px">${esc(pl.speaker || 'صوبائی جمعیت اہل حدیث ممبئی')} • <span class="yt-num">${urNum(Math.max(listToRender.length, Number(pl.videosInPlaylist) || 1))}</span> دروس</div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button type="button" class="yt-sub-pill" onclick="playYtItem('${esc(firstId)}')">${window.ytIcon('play', 18)}<span>سبھی چلائیں</span></button>
          <button type="button" class="yt-pill" onclick="KevlarState.shuffle=true;playYtItem('${esc(randId)}')">${window.ytIcon('shuffle', 18)}<span>شفل</span></button>
          <button type="button" class="yt-pill" onclick="quickToggleSave('${esc(pl.id)}')">${window.ytIcon('save', 18)}<span>محفوظ کریں</span></button>
          <button type="button" class="yt-pill" onclick="openKevlarShareModal('${esc(pl.id)}')">${window.ytIcon('share', 18)}<span>شیئر</span></button>
        </div>
      </div>
      <div style="display:grid;gap:8px;margin-bottom:24px">
        ${listToRender.map((ep, idx) => {
          const th = ep.thumbnailUrl || (ep.youtubeId ? `https://img.youtube.com/vi/${ep.youtubeId}/hqdefault.jpg` : '');
          return `
            <div class="yt-box" style="margin:0;padding:10px 14px;display:flex;align-items:center;gap:14px;cursor:pointer" onclick="playYtItem('${esc(ep.id)}')">
              <span class="yt-num" style="color:var(--yt-text-secondary);width:24px">${urNum(idx + 1)}</span>
              <img src="${esc(th)}" style="width:136px;height:76px;object-fit:cover;border-radius:8px;flex-shrink:0" loading="lazy" alt="">
              <div style="flex:1;min-width:0">
                <div style="font-size:15px;font-weight:500;line-height:22px">${esc(ep.title)}</div>
                <div style="font-size:12.5px;color:var(--yt-text-secondary);margin-top:3px">${esc(ep.speaker || '')} • <span class="yt-num">${esc(ep.duration || '')}</span> ${ep.hasTranscript ? '• تفریغ موجود' : ''}</div>
              </div>
              <button type="button" class="yt-icon-btn" onclick="openKevlarCardMenu(event,'${esc(ep.id)}')">${window.ytIcon('dots', 20)}</button>
            </div>
          `;
        }).join('')}
      </div>
    `;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  window.closePlaylistDetailView = function () {
    const detail = document.getElementById('playlistDetailView');
    const gridWrap = document.getElementById('playlistsMainGridWrap');
    if (detail) detail.style.display = 'none';
    if (gridWrap) gridWrap.style.display = 'block';
  };

  /* ==================== 8. COMPLETE 1:1 YOUTUBE SHORTS VERTICAL REEL ENGINE ==================== */
  window.teardownKevlarShorts = function () {
    if (KSTATE.shortObserver) {
      try { KSTATE.shortObserver.disconnect(); } catch (_) {}
      KSTATE.shortObserver = null;
    }
    if (KSTATE.shortTickTimer) {
      clearInterval(KSTATE.shortTickTimer);
      KSTATE.shortTickTimer = null;
    }
    KSTATE.shortSideTab = '';
    KSTATE.shortSideId = '';
    document.querySelectorAll('[id^="shortMount_"]').forEach(m => { m.innerHTML = ''; });
  };

  window.setShortsDisplayMode = function (mode) {
    KSTATE.shortsDisplayMode = mode === 'grid' ? 'grid' : 'reel';
    const vp = document.getElementById('shortsViewport');
    const gw = document.getElementById('shortsGridWrap');
    if (KSTATE.shortsDisplayMode === 'grid') {
      window.teardownKevlarShorts();
      document.body.classList.remove('shorts-mode');
      if (vp) vp.style.display = 'none';
      if (gw) gw.style.display = 'block';
      if (window.renderReelsTab) window.renderReelsTab();
    } else {
      if (gw) gw.style.display = 'none';
      if (vp) vp.style.display = 'flex';
      window.renderKevlarShortsStage(KSTATE.shortIdx || 0);
    }
  };

  function buildShortEmbedSrc(s, isActive) {
    const ytId = s.youtubeId || '';
    const muteFlag = (!isActive || KSTATE.shortMuted) ? 1 : 0;
    const loopExtra = KSTATE.shortAutoScroll ? 'loop=0' : `loop=1&playlist=${encodeURIComponent(ytId)}`;
    return `https://www.youtube.com/embed/${encodeURIComponent(ytId)}?autoplay=${isActive ? 1 : 0}&mute=${muteFlag}&controls=0&disablekb=1&fs=0&rel=0&modestbranding=1&iv_load_policy=3&playsinline=1&enablejsapi=1&${loopExtra}${ytOriginParams()}`;
  }

  function formatShortTitleHashtags(title) {
    const txt = esc(title || '');
    return txt.replace(/#([\u0600-\u06FF\w]+)/g, (m, tg) => `<a href="javascript:void(0)" style="color:#b3e5fc;font-weight:600" onclick="event.stopPropagation();pickKevlarHashtag('${esc(tg)}')">${m}</a>`);
  }

  window.pickKevlarHashtag = function (tag) {
    window.teardownKevlarShorts();
    document.body.classList.remove('shorts-mode');
    if (window.switchYtTab) window.switchYtTab('videos');
    const inp = document.getElementById('ytSearchInput');
    if (inp) {
      inp.value = tag;
      inp.dispatchEvent(new Event('input', { bubbles: true }));
    }
  };

  function renderShortSlideHtml(s, i) {
    const thumb = s.thumbnailUrl || (s.youtubeId ? `https://img.youtube.com/vi/${s.youtubeId}/hqdefault.jpg` : '');
    const spk = s.speaker || 'صوبائی جمعیت اہل حدیث ممبئی';
    const shortSpk = spk.replace(/^فضیلۃ\s+الشیخ\s+/, '').replace(/\s+حفظہ\s+اللہ|\s+رحمہ\s+اللہ/g, '');
    const volIcon = KSTATE.shortMuted ? 'volumeOff' : 'volumeOn';
    const isLiked = window.isItemLiked ? window.isItemLiked(s.id) : false;
    const likeCnt = Number(s.likesCount || 15) + (isLiked ? 1 : 0);

    return `
      <section class="yt-short-slide" id="shortSlide_${i}" data-idx="${i}" data-id="${esc(s.id)}">
        <div class="yt-short-unit" id="shortUnit_${i}">
          <div class="yt-short-frame" id="shortFrame_${i}">
            <img class="yt-short-bg-blur" src="${esc(thumb)}" alt="" loading="${i < 3 ? 'eager' : 'lazy'}">
            <img class="yt-short-poster-layer" id="shortPoster_${i}" src="${esc(thumb)}" alt="" loading="${i < 3 ? 'eager' : 'lazy'}">
            <div id="shortMount_${i}"></div>

            <div class="yt-short-gesture"
                 onclick="onKevlarShortStageClick(event, ${i})"
                 ondblclick="onKevlarShortStageDblClick(event, ${i}, '${esc(s.id)}')"></div>

            <div class="yt-short-center-fx" id="shortCenterFx_${i}">${window.ytIcon('play', 32)}</div>

            <div class="yt-short-top-bar">
              <div class="yt-short-top-cluster">
                <button type="button" class="yt-short-hud-btn" id="shortPlayBtn_${i}" onclick="event.stopPropagation();toggleKevlarShortPlay(${i}, true)" title="پلے / توقف (K)">
                  <span id="shortPlayIcon_${i}">${window.ytIcon('pause', 22)}</span>
                </button>
                <div class="yt-short-vol-pill" onclick="event.stopPropagation()">
                  <button type="button" class="yt-short-hud-btn" style="background:transparent" id="shortMuteBtn_${i}" onclick="toggleKevlarShortMute(${i})" title="آواز خاموش / چالو (M)">
                    <span id="shortVolIcon_${i}">${window.ytIcon(volIcon, 22)}</span>
                  </button>
                  <input type="range" class="yt-short-vol-slider" id="shortVolRange_${i}" min="0" max="100" value="${KSTATE.shortMuted ? 0 : KSTATE.shortVolume}" oninput="setKevlarShortVolume(this.value, ${i})">
                </div>
              </div>
              <div class="yt-short-top-cluster">
                <button type="button" class="yt-short-hud-btn yt-short-dots-btn" id="shMoreBtn_${i}" onclick="openKevlarShortMoreMenu(event, ${i})" title="مزید اختیارات">
                  ${window.ytIcon('dots', 22)}
                </button>
              </div>
            </div>

            <div class="yt-short-popover" id="shortPopover_${i}" onclick="event.stopPropagation()"></div>
            <div class="yt-short-cc-box" id="shortCcBox_${i}" style="display:${KSTATE.shortCaptionsOn ? 'block' : 'none'}"></div>

            <div class="yt-short-meta" id="shortMeta_${i}">
              <div class="yt-short-ch-row">
                <span class="yt-ch-pic" style="width:32px;height:32px;font-size:13px" onclick="event.stopPropagation();selectShortSpeaker('${esc(spk)}')">${esc(shortSpk.charAt(0) || 'ج')}</span>
                <div style="min-width:0;cursor:pointer;display:flex;align-items:center;gap:4px" onclick="event.stopPropagation();selectShortSpeaker('${esc(spk)}')">
                  <span style="font-weight:700;font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(shortSpk)}</span>
                  ${window.YT_VERIFIED_SVG}
                </div>
                <a class="yt-short-sub-btn" href="https://www.youtube.com/@SubaiJamiatAhleHadeesMumbai?sub_confirmation=1" target="_blank" rel="noopener" onclick="event.stopPropagation()">سبسکرائب</a>
              </div>
              <div class="yt-short-title-line" onclick="event.stopPropagation();openShortSidePanel('desc', '${esc(s.id)}')" title="تفصیل دیکھنے کے لیے کلک کریں">
                ${formatShortTitleHashtags(s.title)}
              </div>
            </div>

            <div class="yt-short-scrubber" id="shortScrubber_${i}"
                 onmousemove="onKevlarShortScrubHover(event, ${i})"
                 onclick="onKevlarShortScrubSeek(event, ${i})">
              <div class="yt-short-scrub-tip yt-num" id="shortScrubTip_${i}">0:00</div>
              <div class="yt-short-scrub-track">
                <div class="yt-short-scrub-fill" id="shortScrubFill_${i}" style="width:0%"></div>
              </div>
            </div>
          </div>

          <!-- Exact 5-Item YouTube Shorts Left Action Rail -->
          <div class="yt-short-rail">
            <button type="button" class="yt-short-act" onclick="reactKevlarShort('${esc(s.id)}', ${i})" title="پسند کریں (L)">
              <div class="yt-short-act-btn ${isLiked ? 'liked' : ''}" id="shLikeBtn_${i}">${isLiked ? window.ytIcon('heartFilled', 24) : window.ytIcon('heart', 24)}</div>
              <span id="shLikes_${i}" class="yt-num">${urNum(likeCnt)}</span>
            </button>
            <button type="button" class="yt-short-act" onclick="openShortSidePanel('comments', '${esc(s.id)}')" title="تبصرے کھولیں">
              <div class="yt-short-act-btn">${window.ytIcon('comment', 22)}</div>
              <span>تبصرے</span>
            </button>
            <button type="button" class="yt-short-act" onclick="openShortSidePanel('transcript', '${esc(s.id)}')" title="تفریغ و متن کھولیں">
              <div class="yt-short-act-btn">${window.ytIcon('transcript', 22)}</div>
              <span>تفریغ</span>
            </button>
            <button type="button" class="yt-short-act" onclick="openKevlarShareModal('${esc(s.id)}')" title="شیئر کریں">
              <div class="yt-short-act-btn">${window.ytIcon('share', 23)}</div>
              <span>شیئر</span>
            </button>
            <div class="yt-audio-disc" onclick="selectShortSpeaker('${esc(spk)}')" title="اس شیخ کے تمام دروس و شارٹس">
              <img src="${esc(thumb)}" style="width:100%;height:100%;object-fit:cover" alt="" onerror="this.onerror=null;this.src='${esc((window.__SJAHM_REL_PREFIX__ || '.') + '/images/youtube-channel-logo.jpg')}'">
            </div>
          </div>
        </div>
      </section>
    `;
  }

  window.selectShortSpeaker = function (spk) {
    window.teardownKevlarShorts();
    document.body.classList.remove('shorts-mode');
    if (window.isOfficialScholarName && window.isOfficialScholarName(spk) && window.filterBySpeakerName) {
      window.filterBySpeakerName(spk);
    } else if (window.switchYtTab) {
      window.switchYtTab('speakers');
    }
  };

  window.renderKevlarShortsStage = function (startIndexOrId) {
    const c = core();
    if (!c || !c.getReels) return;
    window.teardownKevlarShorts();
    window.stopAllKevlarHoverPreviews();
    if (window.closeWatchTheater) window.closeWatchTheater();
    if (window.closeMiniPlayer) window.closeMiniPlayer();

    KSTATE.shortsList = c.getReels();
    if (!KSTATE.shortsList.length) return;

    let startIdx = 0;
    if (typeof startIndexOrId === 'number') {
      startIdx = Math.max(0, Math.min(KSTATE.shortsList.length - 1, startIndexOrId));
    } else if (typeof startIndexOrId === 'string' && startIndexOrId) {
      const f = KSTATE.shortsList.findIndex(r => r.id === startIndexOrId || r.youtubeId === startIndexOrId);
      if (f >= 0) startIdx = f;
    }

    KSTATE.shortsDisplayMode = 'reel';
    KSTATE.shortIdx = startIdx;
    KSTATE.shortPaused = false;
    KSTATE.shortCurTime = 0;
    KSTATE.shortDuration = 58;

    document.body.classList.remove('watch-mode');
    document.body.classList.add('shorts-mode');

    const vp = document.getElementById('shortsViewport');
    const gw = document.getElementById('shortsGridWrap');
    if (gw) gw.style.display = 'none';
    if (vp) vp.style.display = 'flex';

    const reel = document.getElementById('shortsReel');
    if (!reel) return;
    reel.innerHTML = KSTATE.shortsList.map((s, i) => renderShortSlideHtml(s, i)).join('');

    if (startIdx > 0) {
      const sl = document.getElementById('shortSlide_' + startIdx);
      if (sl) reel.scrollTo({ top: sl.offsetTop, behavior: 'instant' });
    }
    reel.focus({ preventScroll: true });

    syncShortWindowDom(startIdx);
    attachShortsObserverAndWheel(reel);
    startShortTicker();
    updateShortFloatButtons(startIdx);
  };

  function syncShortWindowDom(activeIdx) {
    const total = KSTATE.shortsList.length;
    for (let i = 0; i < total; i++) {
      const mount = document.getElementById('shortMount_' + i);
      if (!mount) continue;
      const inWindow = Math.abs(i - activeIdx) <= 1;
      const existing = document.getElementById('shortIframe_' + i);
      if (inWindow && !existing) {
        const s = KSTATE.shortsList[i];
        const src = buildShortEmbedSrc(s, i === activeIdx);
        mount.innerHTML = `<iframe class="yt-short-iframe" id="shortIframe_${i}" tabindex="-1" data-ytid="${esc(s.youtubeId || '')}" src="${esc(src)}" allow="autoplay; encrypted-media; fullscreen" onload="window.__onKevlarShortIframeLoad(${i}, '${esc(s.youtubeId || '')}')"></iframe>`;
      } else if (!inWindow && existing) {
        mount.innerHTML = '';
        const poster = document.getElementById('shortPoster_' + i);
        if (poster) poster.style.opacity = '1';
      }
    }
  }

  window.__onKevlarShortIframeLoad = function (idx, ytId) {
    const f = document.getElementById('shortIframe_' + idx);
    if (!f || !f.contentWindow) return;
    const sendBridge = () => {
      if (!f.contentWindow) return;
      try {
        f.contentWindow.postMessage(JSON.stringify({ event: 'listening', id: 'sh_' + ytId, channel: 'widget' }), '*');
        f.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'addEventListener', args: ['onStateChange'], id: 'sh_' + ytId, channel: 'widget' }), '*');
      } catch (_) {}
    };
    sendBridge();
    setTimeout(sendBridge, 350);
    setTimeout(sendBridge, 950);

    const poster = document.getElementById('shortPoster_' + idx);
    if (idx === KSTATE.shortIdx) {
      setTimeout(() => {
        if (!KSTATE.shortPaused) shortPlayerCmd('playVideo', [], idx);
        if (KSTATE.shortMuted) shortPlayerCmd('mute', [], idx);
        else { shortPlayerCmd('unMute', [], idx); shortPlayerCmd('setVolume', [KSTATE.shortVolume], idx); }
        if (KSTATE.shortSpeed !== 1) shortPlayerCmd('setPlaybackRate', [KSTATE.shortSpeed], idx);
      }, 180);
      setTimeout(() => { if (poster && KSTATE.shortIdx === idx) poster.style.opacity = '0'; }, 680);
    } else {
      setTimeout(() => { shortPlayerCmd('pauseVideo', [], idx); shortPlayerCmd('mute', [], idx); }, 200);
    }
  };

  function shortPlayerCmd(func, args, idx) {
    const targetIdx = idx === undefined ? KSTATE.shortIdx : idx;
    const f = document.getElementById('shortIframe_' + targetIdx);
    if (f && f.contentWindow) {
      try { f.contentWindow.postMessage(JSON.stringify({ event: 'command', func, args: args || [] }), '*'); } catch (_) {}
    }
  }
  window.shortPlayerCmd = shortPlayerCmd;

  function updateShortFloatButtons(idx) {
    const prevBtn = document.getElementById('shortFloatPrevBtn');
    const nextBtn = document.getElementById('shortFloatNextBtn');
    if (prevBtn) prevBtn.disabled = idx <= 0;
    if (nextBtn) nextBtn.disabled = idx >= KSTATE.shortsList.length - 1;
  }

  function activateShortSlide(newIdx) {
    if (newIdx < 0 || newIdx >= KSTATE.shortsList.length || newIdx === KSTATE.shortIdx) return;
    window.closeAllKevlarDropdowns();
    const prevIdx = KSTATE.shortIdx;
    shortPlayerCmd('pauseVideo', [], prevIdx);
    shortPlayerCmd('mute', [], prevIdx);

    KSTATE.shortIdx = newIdx;
    KSTATE.shortPaused = false;
    KSTATE.shortCurTime = 0;
    KSTATE.shortDuration = 58;

    syncShortWindowDom(newIdx);
    const poster = document.getElementById('shortPoster_' + newIdx);
    if (poster) setTimeout(() => { if (KSTATE.shortIdx === newIdx) poster.style.opacity = '0'; }, 480);

    shortPlayerCmd('seekTo', [0, true], newIdx);
    if (KSTATE.shortMuted) shortPlayerCmd('mute', [], newIdx);
    else { shortPlayerCmd('unMute', [], newIdx); shortPlayerCmd('setVolume', [KSTATE.shortVolume], newIdx); }
    if (KSTATE.shortSpeed !== 1) shortPlayerCmd('setPlaybackRate', [KSTATE.shortSpeed], newIdx);
    shortPlayerCmd('playVideo', [], newIdx);

    refreshShortPlayUi(newIdx);
    refreshShortAudioUi(newIdx);
    updateShortFloatButtons(newIdx);

    const activeShort = KSTATE.shortsList[newIdx];
    if (KSTATE.shortCaptionsOn && activeShort) ensureShortCaptionsLoaded(activeShort);
    if (KSTATE.shortSideTab && activeShort) {
      window.openShortSidePanel(KSTATE.shortSideTab, activeShort.id, true);
    }
  }

  function attachShortsObserverAndWheel(reel) {
    if (!reel) return;
    if ('IntersectionObserver' in window) {
      KSTATE.shortObserver = new IntersectionObserver(entries => {
        for (const ent of entries) {
          if (ent.isIntersecting && ent.intersectionRatio >= 0.56) {
            const idx = parseInt(ent.target.getAttribute('data-idx') || '0', 10);
            if (!Number.isNaN(idx)) activateShortSlide(idx);
          }
        }
      }, { root: reel, threshold: [0.58] });
      reel.querySelectorAll('.yt-short-slide').forEach(sl => KSTATE.shortObserver.observe(sl));
    }

    if (reel.__kevWheelBound) return;
    reel.__kevWheelBound = true;
    let lastGestureTs = 0;
    let lastEventTs = 0;
    let lastDir = 0;
    let peakAbs = 0;
    reel.addEventListener('wheel', e => {
      if (!document.body.classList.contains('shorts-mode')) return;
      if (e.target.closest('.yt-short-side-panel')) return;
      e.preventDefault();
      const absY = Math.abs(e.deltaY);
      if (absY < 8) return;
      const now = Date.now();
      const dir = e.deltaY > 0 ? 1 : -1;
      const gap = now - lastEventTs;
      lastEventTs = now;
      KSTATE.userInteracted = true;
      const isNotched = e.deltaMode === 1 || (Number.isInteger(e.deltaY) && absY >= 50);
      const minCooldown = isNotched ? 310 : 410;
      const isFresh = (now - lastGestureTs > minCooldown) || (dir !== lastDir && now - lastGestureTs > 150) || (gap > 135 && now - lastGestureTs > 200) || (absY > peakAbs * 1.4 && now - lastGestureTs > 210);
      if (absY > peakAbs || gap > 180) peakAbs = absY;
      if (!isFresh) return;
      lastGestureTs = now;
      lastDir = dir;
      peakAbs = absY;
      window.stepKevlarShort(dir);
    }, { passive: false });
  }

  window.stepKevlarShort = function (delta) {
    if (!KSTATE.shortsList.length) return;
    const next = Math.max(0, Math.min(KSTATE.shortsList.length - 1, KSTATE.shortIdx + delta));
    const reel = document.getElementById('shortsReel');
    const slide = document.getElementById('shortSlide_' + next);
    if (reel && slide) {
      reel.scrollTo({ top: slide.offsetTop, behavior: 'smooth' });
    }
  };

  function startShortTicker() {
    clearInterval(KSTATE.shortTickTimer);
    KSTATE.shortTickTimer = setInterval(() => {
      if (!document.body.classList.contains('shorts-mode') || !KSTATE.shortsList.length) return;
      const idx = KSTATE.shortIdx;
      const dur = Math.max(5, KSTATE.shortDuration || 58);
      if (!KSTATE.shortPaused && Date.now() - KSTATE.lastShortYtInfoTs > 450) {
        KSTATE.shortCurTime += 0.1;
        if (KSTATE.shortCurTime >= dur) {
          if (KSTATE.shortAutoScroll && idx < KSTATE.shortsList.length - 1) {
            KSTATE.shortCurTime = 0;
            window.stepKevlarShort(1);
            return;
          }
          KSTATE.shortCurTime = 0;
        }
      }
      const pct = Math.min(100, Math.max(0, (KSTATE.shortCurTime / dur) * 100));
      const fill = document.getElementById('shortScrubFill_' + idx);
      if (fill) fill.style.width = pct.toFixed(2) + '%';
      if (KSTATE.shortCaptionsOn) renderActiveShortCaptionLine(idx, KSTATE.shortCurTime);
      syncActiveShortDrawerCue(KSTATE.shortCurTime);
    }, 100);
  }

  window.addEventListener('message', e => {
    if (!document.body.classList.contains('shorts-mode')) return;
    if (typeof e.data !== 'string' || !e.data.startsWith('{')) return;
    try {
      const msg = JSON.parse(e.data);
      const active = KSTATE.shortsList[KSTATE.shortIdx];
      if (!active) return;
      const activeFrame = document.getElementById('shortIframe_' + KSTATE.shortIdx);
      if (!activeFrame || e.source !== activeFrame.contentWindow) return;
      if (msg.event === 'infoDelivery' && msg.info) {
        KSTATE.lastShortYtInfoTs = Date.now();
        if (typeof msg.info.currentTime === 'number') KSTATE.shortCurTime = msg.info.currentTime;
        if (typeof msg.info.duration === 'number' && msg.info.duration > 0) KSTATE.shortDuration = msg.info.duration;
        if (typeof msg.info.playerState === 'number') {
          if (msg.info.playerState === 1) {
            KSTATE.shortPaused = false;
            const p = document.getElementById('shortPoster_' + KSTATE.shortIdx);
            if (p) p.style.opacity = '0';
          } else if (msg.info.playerState === 2) {
            KSTATE.shortPaused = true;
          } else if (msg.info.playerState === 0) {
            if (KSTATE.shortAutoScroll) window.stepKevlarShort(1);
            else { shortPlayerCmd('seekTo', [0, true]); shortPlayerCmd('playVideo'); }
          }
          refreshShortPlayUi(KSTATE.shortIdx);
        }
      }
    } catch (_) {}
  });

  let _shortClickT = null;
  window.onKevlarShortStageClick = function (ev, idx) {
    KSTATE.userInteracted = true;
    if (document.getElementById('shortPopover_' + idx)?.classList.contains('open')) {
      window.closeAllKevlarDropdowns();
      return;
    }
    clearTimeout(_shortClickT);
    _shortClickT = setTimeout(() => {
      window.toggleKevlarShortPlay(idx, true);
    }, 195);
  };

  window.onKevlarShortStageDblClick = function (ev, idx, itemId) {
    clearTimeout(_shortClickT);
    const frame = document.getElementById('shortFrame_' + idx);
    if (frame) {
      const rect = frame.getBoundingClientRect();
      const burst = document.createElement('div');
      burst.className = 'yt-short-like-burst';
      burst.style.left = (ev.clientX - rect.left) + 'px';
      burst.style.top = (ev.clientY - rect.top) + 'px';
      burst.innerHTML = window.ytIcon('heartFilled', 34);
      frame.appendChild(burst);
      setTimeout(() => burst.remove(), 700);
    }
    if (!window.isItemLiked || !window.isItemLiked(itemId)) {
      window.reactKevlarShort(itemId, idx);
    }
  };

  function popShortCenterFx(idx, iconName) {
    const fx = document.getElementById('shortCenterFx_' + idx);
    if (!fx) return;
    fx.innerHTML = window.ytIcon(iconName, 32);
    fx.classList.remove('pop');
    void fx.offsetWidth;
    fx.classList.add('pop');
  }

  function refreshShortPlayUi(idx) {
    const frame = document.getElementById('shortFrame_' + idx);
    const ic = document.getElementById('shortPlayIcon_' + idx);
    if (frame) frame.classList.toggle('paused', KSTATE.shortPaused);
    if (ic) ic.innerHTML = window.ytIcon(KSTATE.shortPaused ? 'play' : 'pause', 22);
  }

  function refreshShortAudioUi(idx) {
    const ic = document.getElementById('shortVolIcon_' + idx);
    const rng = document.getElementById('shortVolRange_' + idx);
    const muted = KSTATE.shortMuted || KSTATE.shortVolume === 0;
    if (ic) ic.innerHTML = window.ytIcon(muted ? 'volumeOff' : 'volumeOn', 22);
    if (rng) rng.value = muted ? 0 : KSTATE.shortVolume;
  }

  window.toggleKevlarShortPlay = function (idx, showFx) {
    const i = idx === undefined ? KSTATE.shortIdx : idx;
    KSTATE.shortPaused = !KSTATE.shortPaused;
    shortPlayerCmd(KSTATE.shortPaused ? 'pauseVideo' : 'playVideo', [], i);
    refreshShortPlayUi(i);
    if (showFx) popShortCenterFx(i, KSTATE.shortPaused ? 'pause' : 'play');
  };

  window.toggleKevlarShortMute = function (idx) {
    const i = idx === undefined ? KSTATE.shortIdx : idx;
    KSTATE.shortMuted = !KSTATE.shortMuted;
    if (KSTATE.shortMuted) shortPlayerCmd('mute', [], i);
    else {
      if (KSTATE.shortVolume === 0) KSTATE.shortVolume = 85;
      shortPlayerCmd('unMute', [], i);
      shortPlayerCmd('setVolume', [KSTATE.shortVolume], i);
    }
    refreshShortAudioUi(i);
    popShortCenterFx(i, KSTATE.shortMuted ? 'volumeOff' : 'volumeOn');
  };

  window.setKevlarShortVolume = function (val, idx) {
    const i = idx === undefined ? KSTATE.shortIdx : idx;
    const v = Math.max(0, Math.min(100, parseInt(val || '0', 10)));
    KSTATE.shortVolume = v;
    KSTATE.shortMuted = v === 0;
    if (KSTATE.shortMuted) shortPlayerCmd('mute', [], i);
    else { shortPlayerCmd('unMute', [], i); shortPlayerCmd('setVolume', [v], i); }
    refreshShortAudioUi(i);
  };

  window.onKevlarShortScrubHover = function (ev, idx) {
    const bar = document.getElementById('shortScrubber_' + idx);
    const tip = document.getElementById('shortScrubTip_' + idx);
    if (!bar || !tip) return;
    const rect = bar.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (ev.clientX - rect.left) / Math.max(1, rect.width)));
    const isRtl = getComputedStyle(bar).direction === 'rtl';
    const effRatio = isRtl ? (1 - ratio) : ratio;
    const dur = Math.max(5, KSTATE.shortDuration || 58);
    tip.style.left = (ratio * 100) + '%';
    tip.textContent = fmtMmSs(effRatio * dur);
  };

  window.onKevlarShortScrubSeek = function (ev, idx) {
    ev.stopPropagation();
    const bar = document.getElementById('shortScrubber_' + idx);
    if (!bar) return;
    const rect = bar.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (ev.clientX - rect.left) / Math.max(1, rect.width)));
    const isRtl = getComputedStyle(bar).direction === 'rtl';
    const effRatio = isRtl ? (1 - ratio) : ratio;
    const dur = Math.max(5, KSTATE.shortDuration || 58);
    const sec = Math.floor(effRatio * dur);
    KSTATE.shortCurTime = sec;
    shortPlayerCmd('seekTo', [sec, true], idx);
    if (KSTATE.shortPaused) {
      KSTATE.shortPaused = false;
      shortPlayerCmd('playVideo', [], idx);
      refreshShortPlayUi(idx);
    }
    const fill = document.getElementById('shortScrubFill_' + idx);
    if (fill) fill.style.width = (effRatio * 100).toFixed(2) + '%';
  };

  window.reactKevlarShort = function (itemId, idx) {
    if (window.quickToggleLike) window.quickToggleLike(itemId);
    const isLiked = window.isItemLiked ? window.isItemLiked(itemId) : false;
    const s = KSTATE.shortsList[idx];
    const cnt = Number((s && s.likesCount) || 15) + (isLiked ? 1 : 0);
    const btn = document.getElementById('shLikeBtn_' + idx);
    const lbl = document.getElementById('shLikes_' + idx);
    if (btn) {
      btn.classList.toggle('liked', isLiked);
      btn.innerHTML = isLiked ? window.ytIcon('heartFilled', 24) : window.ytIcon('heart', 24);
    }
    if (lbl) lbl.textContent = urNum(cnt);
  };

  async function ensureShortCaptionsLoaded(shortItem) {
    if (!shortItem || !shortItem.youtubeId || !shortItem.hasTranscript) return [];
    const ytId = shortItem.youtubeId;
    if (KSTATE.shortCaptionsCache[ytId]) return KSTATE.shortCaptionsCache[ytId];
    const prefix = window.__SJAHM_REL_PREFIX__ || '.';
    try {
      const r = await fetch(`${prefix}/api/jamiat-tube/transcripts/${encodeURIComponent(ytId)}.json`);
      if (r.ok) {
        const j = await r.json();
        if (Array.isArray(j.segments) && j.segments.length) {
          KSTATE.shortCaptionsCache[ytId] = j.segments;
          return j.segments;
        }
      }
    } catch (_) {}
    KSTATE.shortCaptionsCache[ytId] = [];
    return [];
  }

  window.toggleKevlarShortCaptions = async function (idx) {
    const i = idx === undefined ? KSTATE.shortIdx : idx;
    KSTATE.shortCaptionsOn = !KSTATE.shortCaptionsOn;
    document.querySelectorAll('[id^="shortCcBox_"]').forEach(b => {
      b.style.display = KSTATE.shortCaptionsOn ? 'block' : 'none';
    });
    const s = KSTATE.shortsList[i];
    if (KSTATE.shortCaptionsOn && s) {
      await ensureShortCaptionsLoaded(s);
      renderActiveShortCaptionLine(i, KSTATE.shortCurTime);
    }
    if (window.showYtToast) window.showYtToast(KSTATE.shortCaptionsOn ? 'شارٹ کیپشنز (CC) فعال' : 'شارٹ کیپشنز بند');
  };

  function renderActiveShortCaptionLine(idx, curSec) {
    const s = KSTATE.shortsList[idx];
    const box = document.getElementById('shortCcBox_' + idx);
    if (!s || !box) return;
    const segs = KSTATE.shortCaptionsCache[s.youtubeId];
    if (!segs || !segs.length) {
      box.innerHTML = `<span>${esc(s.title || '')}</span>`;
      return;
    }
    let chosen = segs[0];
    for (const sg of segs) {
      const st = Number(sg.start_time ?? sg.start_seconds ?? 0);
      if (Number.isFinite(st) && st <= curSec) chosen = sg;
    }
    const line = chosen.content_ur || chosen.text_ur || chosen.content || s.title || '';
    box.innerHTML = line ? `<span>${esc(line)}</span>` : '';
  }

  function syncActiveShortDrawerCue(curSec) {
    if (KSTATE.shortSideTab !== 'transcript') return;
    const body = document.getElementById('shortPanelBody');
    const s = KSTATE.shortsList[KSTATE.shortIdx];
    if (!body || !s || !s.youtubeId) return;
    const segs = KSTATE.shortCaptionsCache[s.youtubeId];
    if (!Array.isArray(segs) || !segs.length) return;
    let activeIdx = -1;
    for (let i = 0; i < segs.length; i++) {
      const st = Number(segs[i].start_time ?? segs[i].start_seconds);
      if (!Number.isFinite(st)) continue;
      const nextSt = (i + 1 < segs.length && Number.isFinite(Number(segs[i + 1].start_time)))
        ? Number(segs[i + 1].start_time)
        : (st + 8);
      if (curSec >= st && curSec < nextSt) {
        activeIdx = i;
        break;
      }
    }
    if (activeIdx < 0) return;
    body.querySelectorAll('.short-tr-cue[data-cue-idx]').forEach(row => {
      const isMatch = Number(row.getAttribute('data-cue-idx')) === activeIdx;
      const was = row.classList.contains('active-cue');
      row.classList.toggle('active-cue', isMatch);
      if (isMatch && !was) {
        const bRect = body.getBoundingClientRect();
        const rRect = row.getBoundingClientRect();
        const relTop = rRect.top - bRect.top + body.scrollTop;
        body.scrollTo({ top: Math.max(0, relTop - body.clientHeight * 0.32), behavior: 'smooth' });
      }
    });
  }

  window.closeShortSidePanel = function () {
    KSTATE.shortSideTab = '';
    KSTATE.shortSideId = '';
    document.getElementById('shortSidePanel')?.classList.remove('open');
  };

  window.openShortSidePanel = async function (tab, itemId, silentSwap) {
    const active = (itemId && KSTATE.shortsList.find(x => x.id === itemId)) || KSTATE.shortsList[KSTATE.shortIdx];
    if (!active) return;
    const panel = document.getElementById('shortSidePanel');
    const head = document.getElementById('shortPanelHead');
    const body = document.getElementById('shortPanelBody');
    const foot = document.getElementById('shortPanelFoot');
    if (!panel || !head || !body || !foot) return;

    if (!silentSwap && KSTATE.shortSideTab === tab && KSTATE.shortSideId === active.id && panel.classList.contains('open')) {
      window.closeShortSidePanel();
      return;
    }

    KSTATE.shortSideTab = tab;
    KSTATE.shortSideId = active.id;
    panel.classList.add('open');

    head.innerHTML = `
      <div style="display:flex;align-items:center;gap:6px">
        <button type="button" class="yt-chip ${tab === 'comments' ? 'active' : ''}" onclick="openShortSidePanel('comments','${esc(active.id)}',true)">تبصرے</button>
        <button type="button" class="yt-chip ${tab === 'desc' ? 'active' : ''}" onclick="openShortSidePanel('desc','${esc(active.id)}',true)">تفصیل</button>
        <button type="button" class="yt-chip ${tab === 'transcript' ? 'active' : ''}" onclick="openShortSidePanel('transcript','${esc(active.id)}',true)">تفریغ</button>
      </div>
      <button type="button" class="yt-icon-btn" onclick="closeShortSidePanel()" title="بند کریں">${window.ytIcon('close', 20)}</button>
    `;

    if (tab === 'desc') {
      foot.style.display = 'none';
      body.innerHTML = `
        <h4 style="font-size:16px;font-weight:700;line-height:24px;margin:0 0 12px">${esc(active.title || '')}</h4>
        <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;padding:12px;border-radius:12px;background:var(--yt-surface);border:1px solid var(--yt-border);text-align:center;margin-bottom:14px">
          <div><div class="yt-num" style="font-size:15px;font-weight:700">${urNum(active.likesCount || 15)}</div><div style="font-size:11.5px;color:var(--yt-text-secondary)">پسندیدگی</div></div>
          <div><div class="yt-num" style="font-size:15px;font-weight:700">${urNum(active.viewsCount || 0)}</div><div style="font-size:11.5px;color:var(--yt-text-secondary)">مشاہدات</div></div>
          <div><div style="font-size:13px;font-weight:700">${esc(active.urduDate || active.date || '')}</div><div style="font-size:11.5px;color:var(--yt-text-secondary)">اشاعت</div></div>
        </div>
        <div style="font-size:13.5px;line-height:22px;margin-bottom:14px;color:var(--yt-text-secondary)">مقرر: <strong style="color:var(--yt-text-primary)">${esc(active.speaker || 'صوبائی جمعیت اہل حدیث ممبئی')}</strong></div>
        <div style="font-size:13.5px;line-height:22px;white-space:pre-wrap;margin-bottom:16px">${esc(active.description || active.title || '')}</div>
        <button type="button" class="yt-pill" style="width:100%;justify-content:center" onclick="teardownKevlarShorts();document.body.classList.remove('shorts-mode');playYtItem('${esc(active.id)}')">${window.ytIcon('book', 18)}<span>مکمل ۲-کالم مطالعہ ویو میں کھولیں</span></button>
      `;
    } else if (tab === 'transcript') {
      foot.style.display = 'none';
      body.innerHTML = `<div style="color:var(--yt-text-secondary);font-size:13px;padding:12px 0">تفریغ چیک کی جا رہی ہے...</div>`;
      const segs = await ensureShortCaptionsLoaded(active);
      if (segs.length) {
        body.innerHTML = segs.map((sg, ci) => {
          const st = sg.start_time !== null && sg.start_time !== undefined ? Number(sg.start_time) : null;
          const txt = sg.content_ur || sg.text_ur || sg.content || '';
          return `
            <div class="jt-transcript-seg short-tr-cue" data-cue-idx="${ci}" onclick="${st !== null ? `KevlarState.shortCurTime=${st};shortPlayerCmd('seekTo',[${st},true])` : ''}">
              ${st !== null ? `<span class="jt-seg-time">${fmtMmSs(st)}</span>` : ''}
              <div style="font-size:13.5px;line-height:22px">${esc(txt)}</div>
            </div>
          `;
        }).join('');
      } else {
        body.innerHTML = `
          <div class="yt-box" style="margin:0;font-size:13px;line-height:21px;color:var(--yt-text-secondary)">
            اس مختصر ریل کی الگ تفریغ فی الحال فہرست میں شامل نہیں۔
            <div style="margin-top:8px;color:var(--yt-text-primary);font-weight:600">${esc(active.title || '')}</div>
          </div>
        `;
      }
    } else {
      const localCms = readLs('sj_yt_short_comments_v1', {})[active.id] || [];
      body.innerHTML = localCms.length
        ? localCms.map(cm => `
            <div style="padding:10px 0;border-bottom:1px solid var(--yt-border)">
              <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:4px">
                <strong>${esc(cm.author || 'طالبِ علم')}</strong>
                <span style="color:var(--yt-text-secondary)">${esc(cm.date || '')}</span>
              </div>
              <div style="font-size:13.5px;line-height:20px">${esc(cm.text)}</div>
            </div>
          `).join('')
        : '<p style="color:var(--yt-text-secondary);font-size:13px;padding:18px 0;text-align:center">اس شارٹ پر ابھی کوئی تبصرہ نہیں — پہلا علمی تاثر درج کریں۔</p>';
      foot.style.display = 'block';
      foot.innerHTML = `
        <div style="display:flex;gap:8px">
          <input id="shCmIn" class="yt-in" style="height:36px;font-size:13px" placeholder="مہذب علمی تبصرہ لکھیں..." onkeydown="if(event.key==='Enter')submitKevlarShortComment('${esc(active.id)}')">
          <button type="button" class="yt-sub-pill" style="height:36px;padding:0 14px" onclick="submitKevlarShortComment('${esc(active.id)}')">ارسال</button>
        </div>
      `;
    }
    if (window.onShortSidePanelOpened) window.onShortSidePanelOpened(tab, active, body);
  };

  window.submitKevlarShortComment = function (itemId) {
    const inp = document.getElementById('shCmIn');
    const txt = (inp?.value || '').trim();
    if (!txt) return;
    const store = readLs('sj_yt_short_comments_v1', {});
    if (!Array.isArray(store[itemId])) store[itemId] = [];
    store[itemId].unshift({ author: 'ناظرِ جمعیت ٹیوب', text: txt, date: new Date().toLocaleDateString('ur-PK') });
    writeLs('sj_yt_short_comments_v1', store);
    window.openShortSidePanel('comments', itemId, true);
  };

  window.openKevlarShortMoreMenu = function (ev, idx) {
    ev.stopPropagation();
    const pop = document.getElementById('shortPopover_' + idx);
    const frame = document.getElementById('shortFrame_' + idx);
    const btn = document.getElementById('shMoreBtn_' + idx);
    if (!pop || !frame) return;
    const wasOpen = pop.classList.contains('open');
    window.closeAllKevlarDropdowns();
    if (wasOpen) return;
    renderShortPopoverMain(idx);
    pop.classList.add('open');
    frame.classList.add('menu-open');
    btn?.classList.add('open');
  };

  function renderShortPopoverMain(idx) {
    const s = KSTATE.shortsList[idx];
    const pop = document.getElementById('shortPopover_' + idx);
    if (!s || !pop) return;
    const ccStatus = KSTATE.shortCaptionsOn ? 'آن' : 'بند';
    const spdStatus = KSTATE.shortSpeed === 1 ? 'معمول' : `${KSTATE.shortSpeed}x`;
    pop.innerHTML = `
      <button type="button" class="yt-short-pop-row" onclick="closeAllKevlarDropdowns();openShortSidePanel('desc','${esc(s.id)}')">
        <span class="yt-short-pop-main">${window.ytIcon('descLines', 20)}<span>تفصیل</span></span>
      </button>
      <button type="button" class="yt-short-pop-row" onclick="closeAllKevlarDropdowns();quickToggleSave('${esc(s.id)}')">
        <span class="yt-short-pop-main">${window.ytIcon('bookmark', 20)}<span>بعد میں دیکھیں میں محفوظ کریں</span></span>
      </button>
      <button type="button" class="yt-short-pop-row" onclick="toggleKevlarShortCaptions(${idx});closeAllKevlarDropdowns()">
        <span class="yt-short-pop-main">${window.ytIcon('ccBox', 20)}<span>کیپشنز / ترجمہ</span></span>
        <span class="yt-short-pop-sub"><span>${ccStatus}</span></span>
      </button>
      <button type="button" class="yt-short-pop-row" onclick="closeAllKevlarDropdowns();document.getElementById('shortFrame_${idx}')?.requestFullscreen?.()">
        <span class="yt-short-pop-main">${window.ytIcon('expandDiag', 20)}<span>مکمل اسکرین</span></span>
      </button>
      <button type="button" class="yt-short-pop-row" onclick="window.__renderShortPopoverSpeed(${idx})">
        <span class="yt-short-pop-main">${window.ytIcon('speedPlay', 20)}<span>پلے بیک رفتار</span></span>
        <span class="yt-short-pop-sub"><span class="yt-num">${spdStatus}</span>${window.ytIcon('chevronLeft', 16)}</span>
      </button>
      <button type="button" class="yt-short-pop-row" onclick="KevlarState.shortAutoScroll=!KevlarState.shortAutoScroll;localStorage.setItem('sj_yt_short_autoscroll',KevlarState.shortAutoScroll?'1':'0');closeAllKevlarDropdowns();showYtToast(KevlarState.shortAutoScroll?'آٹو اسکرول فعال':'آٹو اسکرول بند')">
        <span class="yt-short-pop-main">${window.ytIcon('loop', 20)}<span>آٹو اسکرول</span></span>
        <span class="yt-short-pop-sub"><span>${KSTATE.shortAutoScroll ? 'آن' : 'بند'}</span></span>
      </button>
      <button type="button" class="yt-short-pop-row" onclick="closeAllKevlarDropdowns();setShortsDisplayMode('grid')">
        <span class="yt-short-pop-main">${window.ytIcon('gridView', 20)}<span>گرڈ منظر (تمام ۳۸۵ شارٹس)</span></span>
      </button>
      <button type="button" class="yt-short-pop-row" onclick="closeAllKevlarDropdowns();hideKevlarFeedItem('video','${esc(s.id)}');stepKevlarShort(1)">
        <span class="yt-short-pop-main">${window.ytIcon('notInterested', 20)}<span>دلچسپی نہیں ہے</span></span>
      </button>
      <button type="button" class="yt-short-pop-row" onclick="closeAllKevlarDropdowns();quickShareItem('${esc(s.id)}')">
        <span class="yt-short-pop-main">${window.ytIcon('share', 20)}<span>واٹس ایپ پر شیئر کریں</span></span>
      </button>
    `;
  }

  window.__renderShortPopoverSpeed = function (idx) {
    const pop = document.getElementById('shortPopover_' + idx);
    if (!pop) return;
    const rates = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
    pop.innerHTML = rates.map(rt => `
      <button type="button" class="yt-short-pop-row" onclick="KevlarState.shortSpeed=${rt};shortPlayerCmd('setPlaybackRate',[${rt}],${idx});closeAllKevlarDropdowns();showYtToast('رفتار: ${rt}x')">
        <span class="yt-short-pop-main">
          <span style="width:18px;display:inline-flex">${KSTATE.shortSpeed === rt ? window.ytIcon('check', 16) : ''}</span>
          <span class="yt-num">${rt === 1 ? 'معمول (1x)' : rt + 'x'}</span>
        </span>
      </button>
    `).join('');
  };

  /* ==================== 9. WATCH FLEXY TOOLS, SHARE/PROVENANCE MODALS & RELATED CHIPS ==================== */
  window.togglePlayerToolsDrawer = function (forceOpen) {
    const dr = document.getElementById('playerToolsDrawer');
    const btn = document.getElementById('playerToolsToggleBtn');
    if (!dr) return;
    const next = forceOpen !== undefined && forceOpen !== null ? Boolean(forceOpen) : !dr.classList.contains('open');
    dr.classList.toggle('open', next);
    btn?.classList.toggle('open', next);
  };

  window.showKevlarPlayerHud = function (label) {
    const h = document.getElementById('playerHud');
    if (!h) return;
    h.textContent = label;
    h.classList.add('show');
    clearTimeout(window.__kevHudT);
    window.__kevHudT = setTimeout(() => h.classList.remove('show'), 950);
  };

  window.setKevlarFineSpeed = function (val) {
    const sp = Math.max(0.25, Math.min(3, Math.round(parseFloat(val || '1') * 20) / 20));
    const c = core();
    if (c && c.setMainPlayerSpeed) c.setMainPlayerSpeed(sp);
    const aud = document.getElementById('jtAuthorizedAudioEl');
    if (aud) aud.playbackRate = sp;
    const lbl = document.getElementById('fineSpeedVal');
    if (lbl) lbl.textContent = sp.toFixed(2).replace(/\.00$/, '') + 'x';
    const rng = document.getElementById('fineSpeedRange');
    if (rng && parseFloat(rng.value) !== sp) rng.value = sp;
    const sel = document.getElementById('jtSpeedSelect');
    if (sel) sel.value = String(sp);
    const sn = document.getElementById('statsNerdsSpeed');
    if (sn) sn.textContent = sp.toFixed(2) + 'x';
    window.showKevlarPlayerHud(sp.toFixed(2).replace(/\.00$/, '') + 'x');
  };

  window.toggleKevlarAmbientMode = function () {
    KSTATE.ambientEnabled = !KSTATE.ambientEnabled;
    localStorage.setItem('sj_yt_ambient', KSTATE.ambientEnabled ? '1' : '0');
    document.getElementById('ytMainPlayerStage')?.classList.toggle('ambient-on', KSTATE.ambientEnabled);
    if (window.showYtToast) window.showYtToast(KSTATE.ambientEnabled ? 'ایمبینٹ موڈ فعال' : 'ایمبینٹ موڈ بند');
  };

  window.toggleKevlarStatsForNerds = function (force) {
    KSTATE.statsForNerdsOpen = (force !== undefined && force !== null) ? Boolean(force) : !KSTATE.statsForNerdsOpen;
    const box = document.getElementById('statsForNerdsBox');
    if (box) box.style.display = KSTATE.statsForNerdsOpen ? 'block' : 'none';
    document.getElementById('statsNerdsBtn')?.classList.toggle('active', KSTATE.statsForNerdsOpen);
  };

  window.openWatchPlayerContextMenu = function (ev) {
    ev.preventDefault();
    ev.stopPropagation();
    const c = core();
    const item = c && c.getCurrentPlayingItem ? c.getCurrentPlayingItem() : null;
    if (!item) return;
    const curSec = Math.floor((c && c.getCurrentTimeSec ? c.getCurrentTimeSec() : 0) || 0);
    const menu = document.getElementById('cardCtxMenu');
    if (!menu) return;
    menu.innerHTML = `
      <button type="button" class="yt-menu-item" onclick="KevlarState.repeat=KevlarState.repeat==='one'?'off':'one';showYtToast(KevlarState.repeat==='one'?'لوپ فعال':'لوپ بند');closeAllKevlarDropdowns()">${window.ytIcon('loop', 20)}<span>لوپ پلے بیک ${KSTATE.repeat === 'one' ? '(آن)' : ''}</span></button>
      <button type="button" class="yt-menu-item" onclick="closeAllKevlarDropdowns();copyCurrentVideoLink()">${window.ytIcon('copy', 20)}<span>ویڈیو کا لنک کاپی کریں</span></button>
      <button type="button" class="yt-menu-item" onclick="closeAllKevlarDropdowns();if(window.copyJtTimestampLink)copyJtTimestampLink()">${window.ytIcon('watchLater', 20)}<span>موجودہ وقت (${fmtMmSs(curSec)}) کا لنک کاپی کریں</span></button>
      <button type="button" class="yt-menu-item" onclick="closeAllKevlarDropdowns();openKevlarShareModal('${esc(item.id)}', true)">${window.ytIcon('embedCode', 20)}<span>ایمبیڈ کوڈ (&lt;iframe&gt;) کاپی کریں</span></button>
      <div class="yt-menu-div"></div>
      <button type="button" class="yt-menu-item" onclick="closeAllKevlarDropdowns();minimizeToMiniPlayer()">${window.ytIcon('miniplayer', 20)}<span>منی پلیئر میں کھولیں (I)</span></button>
      <button type="button" class="yt-menu-item" onclick="closeAllKevlarDropdowns();toggleKevlarStatsForNerds()">${window.ytIcon('statsNerds', 20)}<span>تکنیکی شماریات (Stats for nerds)</span></button>
    `;
    menu.style.left = Math.min(window.innerWidth - 285, Math.max(10, ev.clientX)) + 'px';
    menu.style.top = Math.min(window.innerHeight - 280, Math.max(60, ev.clientY)) + 'px';
    menu.classList.add('open');
  };

  window.toggleKevlarWatchDesc = function () {
    const body = document.getElementById('watchDescription');
    const extras = document.getElementById('watchDescExtras');
    const btn = document.getElementById('descToggleBtn');
    if (!body) return;
    const isCollapsed = body.classList.toggle('collapsed');
    if (extras) extras.style.display = isCollapsed ? 'none' : 'block';
    if (btn) btn.textContent = isCollapsed ? '...مزید' : 'کم دکھائیں';
  };

  window.toggleLeftTranscriptCollapse = function () {
    const card = document.getElementById('jtLeftTranscriptCard');
    if (!card) return;
    card.classList.toggle('collapsed');
  };

  window.setKevlarBellLevel = function (lvl) {
    KSTATE.bellLevel = lvl;
    localStorage.setItem('sj_yt_bell_level', lvl);
    const btn = document.getElementById('watchBellBtnLbl');
    if (btn) {
      btn.textContent = lvl === 'all' ? 'تمام اطلاعات' : (lvl === 'none' ? 'خاموش' : 'سبسکرائب شدہ');
    }
    window.closeAllKevlarDropdowns();
    if (window.showYtToast) window.showYtToast('اطلاعات کی ترجیح محفوظ کر لی گئی');
  };

  window.openKevlarShareModal = function (itemId, showEmbed) {
    const c = core();
    const item = (itemId && c && c.getAllItems ? c.getAllItems().find(v => v.id === itemId) : null) || (c && c.getCurrentPlayingItem ? c.getCurrentPlayingItem() : null);
    if (!item) return;
    const curSec = (c && c.getCurrentPlayingItem && c.getCurrentPlayingItem()?.id === item.id && c.getCurrentTimeSec)
      ? Math.floor(c.getCurrentTimeSec() || 0)
      : 0;
    const ytId = item.youtubeId || '';
    const pageBase = `${location.origin}${location.pathname}?v=${encodeURIComponent(ytId || item.id)}`;
    const embedCode = `<iframe width="560" height="315" src="https://www.youtube-nocookie.com/embed/${esc(ytId)}${curSec > 0 ? `?start=${curSec}` : ''}" title="${esc(item.title)}" frameborder="0" allowfullscreen></iframe>`;

    window.openKevlarModal(`
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px">
        <h3 style="font-size:18px;font-weight:700;margin:0;display:flex;align-items:center;gap:8px">${window.ytIcon('share', 22)}<span>شیئر کریں</span></h3>
        <button type="button" class="yt-icon-btn" onclick="closeKevlarModal()">${window.ytIcon('close', 20)}</button>
      </div>
      <div style="display:grid;gap:12px">
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button type="button" class="yt-pill sm" onclick="quickShareItem('${esc(item.id)}')">واٹس ایپ پر شیئر</button>
          <button type="button" class="yt-pill sm" onclick="const b=document.getElementById('shEmbedBox');b.style.display=b.style.display==='none'?'block':'none'">${window.ytIcon('embedCode', 16)}<span>ایمبیڈ کوڈ (&lt;iframe&gt;)</span></button>
          ${window.copyJtScholarlyCitation ? `<button type="button" class="yt-pill sm" onclick="copyJtScholarlyCitation()">علمی حوالہ کاپی کریں</button>` : ''}
        </div>
        <div style="display:flex;gap:8px">
          <input id="kevShareUrlIn" class="yt-in yt-num" dir="ltr" readonly value="${esc(curSec > 0 ? `${pageBase}&t=${curSec}` : pageBase)}">
          <button type="button" class="yt-sub-pill" onclick="navigator.clipboard?.writeText(document.getElementById('kevShareUrlIn').value);showYtToast('لنک کاپی ہو گیا')">کاپی</button>
        </div>
        <label style="display:flex;align-items:center;gap:8px;font-size:13px;cursor:pointer">
          <input type="checkbox" ${curSec > 0 ? 'checked' : ''} onchange="document.getElementById('kevShareUrlIn').value=this.checked?'${esc(`${pageBase}&t=${curSec}`)}':'${esc(pageBase)}'">
          <span>موجودہ وقت سے شروع کریں (<span class="yt-num">${fmtMmSs(curSec)}</span>)</span>
        </label>
        <div id="shEmbedBox" style="display:${showEmbed ? 'block' : 'none'}">
          <textarea class="yt-in yt-num" dir="ltr" rows="3" readonly style="font-family:monospace;font-size:12px">${esc(embedCode)}</textarea>
        </div>
      </div>
    `);
  };

  window.openKevlarProvenanceModal = function () {
    const c = core();
    const item = c && c.getCurrentPlayingItem ? c.getCurrentPlayingItem() : null;
    if (!item) return;
    window.openKevlarModal(`
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">
        <h3 style="font-size:18px;font-weight:700;margin:0;display:flex;align-items:center;gap:8px;color:var(--yt-blue)">${window.ytIcon('shield', 22)}<span>بطاقۃ التوثیق — مصدقہ صداقت نامہ</span></h3>
        <button type="button" class="yt-icon-btn" onclick="closeKevlarModal()">${window.ytIcon('close', 20)}</button>
      </div>
      <div style="display:grid;gap:10px;font-size:13.5px">
        <div class="yt-box" style="margin:0;padding:12px">
          <strong>عنوان:</strong> ${esc(item.title)}<br>
          <strong>مقرر:</strong> ${esc(item.speaker || 'صوبائی جمعیت اہل حدیث ممبئی')}<br>
          <strong>سرکاری چینل:</strong> <span dir="ltr">@SubaiJamiatAhleHadeesMumbai (${esc(item.channelId || 'UCa1cAEfNGnpPnaIqNa_-BJw')})</span>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
          <div class="yt-box" style="margin:0;padding:10px"><div style="font-size:11.5px;color:var(--yt-text-secondary)">منہجی حیثیت</div><strong style="color:var(--yt-emerald)">منظور شدہ و مصدقہ</strong></div>
          <div class="yt-box" style="margin:0;padding:10px"><div style="font-size:11.5px;color:var(--yt-text-secondary)">علمی تفریغ</div><strong>${item.hasTranscript ? esc(item.transcriptType || 'مصدقہ تفریغ موجود') : 'زیرِ تکمیل'}</strong></div>
        </div>
      </div>
    `);
  };

  window.openKevlarShortcutsModal = function () {
    window.openKevlarModal(`
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">
        <h3 style="font-size:18px;font-weight:700;margin:0;display:flex;align-items:center;gap:8px">${window.ytIcon('keyboard', 22)}<span>کی بورڈ شارٹ کٹس</span></h3>
        <button type="button" class="yt-icon-btn" onclick="closeKevlarModal()">${window.ytIcon('close', 20)}</button>
      </div>
      <table class="yt-table">
        <tr><td class="yt-num" dir="ltr">Ctrl + K / /</td><td>فوری کمانڈ پیلیٹ / تلاش باکس فوکس کریں</td></tr>
        <tr><td class="yt-num" dir="ltr">K / Space</td><td>پلے / توقف (Space دبائے رکھنے پر عارضی 2x رفتار)</td></tr>
        <tr><td class="yt-num" dir="ltr">J / L</td><td>۱۰ سیکنڈ پیچھے / ۱۰ سیکنڈ آگے</td></tr>
        <tr><td class="yt-num" dir="ltr">← / →</td><td>۵ سیکنڈ پیچھے / ۵ سیکنڈ آگے</td></tr>
        <tr><td class="yt-num" dir="ltr">0 – 9</td><td>ویڈیو کے 0% تا 90% مقام پر جائیں</td></tr>
        <tr><td class="yt-num" dir="ltr">&lt; / &gt;</td><td>پلے بیک رفتار کم یا زیادہ کریں (±0.25x)</td></tr>
        <tr><td class="yt-num" dir="ltr">M / C</td><td>آواز خاموش / تفریغ و سب ٹائٹلز فوکس کریں</td></tr>
        <tr><td class="yt-num" dir="ltr">B</td><td>موجودہ لمحہ اپنی علمی بیاض (الکُنّاشہ) میں بک مارک کریں</td></tr>
        <tr><td class="yt-num" dir="ltr">T / I / F</td><td>تھیٹر موڈ / منی پلیئر / فل اسکرین</td></tr>
        <tr><td class="yt-num" dir="ltr">Shift + N / Shift + P</td><td>اگلی ویڈیو / پچھلی ویڈیو</td></tr>
        <tr><td class="yt-num" dir="ltr">↑ / ↓</td><td>شارٹس میں پچھلا / اگلا شارٹ</td></tr>
        <tr><td class="yt-num" dir="ltr">Shift + T</td><td>تاریک / روشن / راحتِ نظر تھیم تبدیل کریں</td></tr>
      </table>
    `);
  };

  window.filterKevlarWatchRelated = function (flt) {
    KSTATE.watchRelFilter = flt || 'all';
    document.querySelectorAll('.watch-rel-chip').forEach(b => {
      b.classList.toggle('active', b.getAttribute('data-flt') === KSTATE.watchRelFilter);
    });
    const box = document.getElementById('watchRelatedList');
    const c = core();
    if (!box || !c || !c.getStandardVideos) return;
    const cur = c.getCurrentPlayingItem ? c.getCurrentPlayingItem() : null;
    let list = c.getStandardVideos().filter(v => (!cur || v.id !== cur.id) && !window.isKevlarItemHidden(v));
    if (KSTATE.watchRelFilter === 'speaker' && cur && cur.speaker) {
      list = list.filter(v => v.speaker === cur.speaker);
    } else if (KSTATE.watchRelFilter === 'topic' && cur && cur.category) {
      list = list.filter(v => v.category === cur.category);
    } else if (KSTATE.watchRelFilter === 'transcribed') {
      list = list.filter(v => Boolean(v.hasTranscript));
    }
    const slice = list.slice(0, 20);
    box.innerHTML = slice.map(rv => {
      const th = rv.thumbnailUrl || (rv.youtubeId ? `https://img.youtube.com/vi/${rv.youtubeId}/hqdefault.jpg` : '');
      const prog = window.getSavedVideoProgressRatio ? window.getSavedVideoProgressRatio(rv.id) : 0;
      const spk = (rv.speaker || 'صوبائی جمعیت اہل حدیث ممبئی').replace(/^فضیلۃ\s+الشیخ\s+/, '');
      return `
        <div class="yt-compact" id="card_${esc(rv.id)}" onclick="playYtItem('${esc(rv.id)}')">
          <div class="yt-compact-thumb">
            <img src="${esc(th)}" loading="lazy" alt="">
            <span class="yt-dur">${esc(rv.duration || '42:15')}</span>
            ${prog > 0 ? `<div class="yt-prog"><div class="yt-prog-fill" style="width:${prog}%"></div></div>` : ''}
          </div>
          <div style="flex:1;min-width:0;padding-inline-end:22px">
            <div class="yt-compact-title">${esc(rv.title)}</div>
            <div class="yt-compact-meta"><span>${esc(spk)}</span>${window.YT_VERIFIED_SVG}</div>
            <div class="yt-compact-meta"><span>${esc(rv.urduViews || '')}</span> • <span>${esc(rv.urduDate || rv.date || '')}</span></div>
          </div>
          <button type="button" class="yt-card-dots" style="top:2px;inset-inline-end:0;width:28px;height:28px" onclick="openKevlarCardMenu(event,'${esc(rv.id)}')" title="مزید">${window.ytIcon('dots', 17)}</button>
        </div>
      `;
    }).join('') || '<div style="padding:12px;font-size:13px;color:var(--yt-text-secondary)">اس فلٹر میں مزید دروس نہیں ملے۔</div>';
  };

  /* 5-Second Up-Next Countdown */
  window.cancelKevlarUpNext = function () {
    if (KSTATE.upNextTimer) {
      clearInterval(KSTATE.upNextTimer);
      KSTATE.upNextTimer = null;
    }
    const b = document.getElementById('upNextBanner');
    if (b) b.style.display = 'none';
  };

  window.startKevlarUpNextCountdown = function (nextItem, onConfirmPlay) {
    window.cancelKevlarUpNext();
    if (!nextItem) return;
    const b = document.getElementById('upNextBanner');
    if (!b) {
      if (typeof onConfirmPlay === 'function') onConfirmPlay();
      return;
    }
    KSTATE.upNextCountdown = 5;
    const th = nextItem.thumbnailUrl || (nextItem.youtubeId ? `https://img.youtube.com/vi/${nextItem.youtubeId}/hqdefault.jpg` : '');
    const draw = () => {
      b.innerHTML = `
        <div style="font-size:11.5px;color:#94a3b8;margin-bottom:6px">اگلا درس <strong class="yt-num" style="color:#fff">${urNum(KSTATE.upNextCountdown)}</strong> سیکنڈ میں</div>
        <div style="display:flex;gap:10px;align-items:center;margin-bottom:10px">
          ${th ? `<img src="${esc(th)}" style="width:76px;height:43px;object-fit:cover;border-radius:6px;flex-shrink:0" alt="">` : ''}
          <div style="font-size:13px;font-weight:600;line-height:18px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">${esc(nextItem.title)}</div>
        </div>
        <div style="display:flex;gap:8px;justify-content:flex-end">
          <button type="button" class="yt-pill sm" style="background:rgba(255,255,255,0.14);color:#fff" onclick="cancelKevlarUpNext()">منسوخ کریں</button>
          <button type="button" class="yt-sub-pill" style="height:30px;line-height:30px;font-size:12px" id="upNextPlayNowBtn">ابھی چلائیں</button>
        </div>
      `;
      b.style.display = 'block';
      const nowBtn = document.getElementById('upNextPlayNowBtn');
      if (nowBtn) {
        nowBtn.onclick = () => {
          window.cancelKevlarUpNext();
          if (typeof onConfirmPlay === 'function') onConfirmPlay();
        };
      }
    };
    draw();
    KSTATE.upNextTimer = setInterval(() => {
      KSTATE.upNextCountdown -= 1;
      if (KSTATE.upNextCountdown <= 0) {
        window.cancelKevlarUpNext();
        if (typeof onConfirmPlay === 'function') onConfirmPlay();
      } else {
        draw();
      }
    }, 1000);
  };

  /* ==================== 10. DRAGGABLE MINIPLAYER & SAFE WORKSPACE TAB GUARD ==================== */
  function initDraggableMiniplayer() {
    const bar = document.getElementById('miniDragBar');
    const box = document.getElementById('ytMiniPlayer');
    if (!bar || !box) return;
    let dragging = false, sx = 0, sy = 0, ox = 0, oy = 0;
    bar.addEventListener('pointerdown', e => {
      dragging = true;
      const r = box.getBoundingClientRect();
      sx = e.clientX; sy = e.clientY; ox = r.left; oy = r.top;
      bar.style.cursor = 'grabbing';
      bar.setPointerCapture?.(e.pointerId);
    });
    bar.addEventListener('pointermove', e => {
      if (!dragging) return;
      const nx = Math.max(8, Math.min(window.innerWidth - box.offsetWidth - 8, ox + (e.clientX - sx)));
      const ny = Math.max(62, Math.min(window.innerHeight - box.offsetHeight - 8, oy + (e.clientY - sy)));
      box.style.left = nx + 'px';
      box.style.top = ny + 'px';
      box.style.right = 'auto';
      box.style.bottom = 'auto';
      box.style.insetInlineEnd = 'auto';
    });
    bar.addEventListener('pointerup', e => {
      dragging = false;
      bar.style.cursor = 'grab';
      bar.releasePointerCapture?.(e.pointerId);
    });
  }

  function installWorkspaceAndReelBridges() {
    // Guard switchJtWorkspaceTab so Left-Rail #jtLeftTranscriptCard stays permanently visible!
    const origSwitch = window.switchJtWorkspaceTab;
    window.switchJtWorkspaceTab = function (paneKey, userInitiated) {
      const leftCard = document.getElementById('jtLeftTranscriptCard');
      if (leftCard) leftCard.classList.remove('collapsed');
      const eng = document.getElementById('engPanel');
      if (eng) {
        eng.classList.add('open', 'active');
        eng.style.removeProperty('display');
      }
      if (paneKey === 'transcript') {
        if (userInitiated === true) {
          document.getElementById('jtTranscriptSearchInput')?.focus({ preventScroll: true });
        }
        return;
      }
      if (typeof origSwitch === 'function') {
        origSwitch(paneKey);
      }
    };
    if (!document.querySelector('.jt-workspace-card .jt-ws-pane.active') && typeof origSwitch === 'function') {
      origSwitch('comments');
    }

    // Route openReelViewerById / openReelViewerByIndex directly to 1:1 Kevlar Shorts Stage!
    window.openReelViewerById = function (reelId) {
      if (window.switchYtTab) window.switchYtTab('reels');
      window.renderKevlarShortsStage(reelId);
    };
    window.openReelViewerByIndex = function (idx) {
      if (window.switchYtTab) window.switchYtTab('reels');
      window.renderKevlarShortsStage(Number(idx) || 0);
    };
  }

  /* ==================== 11. COMPLETE YOUTUBE + SALAFI TUBE KEYBOARD SHORTCUTS ==================== */
  document.addEventListener('keydown', e => {
    const tag = document.activeElement?.tagName;
    const inInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || document.activeElement?.isContentEditable;

    if (e.key === 'Escape') {
      window.closeKevlarModal();
      window.closeAllKevlarDropdowns();
      window.closeKevlarDrawer();
      if (document.body.classList.contains('shorts-mode') && KSTATE.shortSideTab) {
        window.closeShortSidePanel();
      }
      return;
    }

    if (inInput) return;

    if (e.key === '?') {
      e.preventDefault();
      window.openKevlarShortcutsModal();
      return;
    }
    if (e.shiftKey && e.key.toLowerCase() === 't') {
      e.preventDefault();
      const cur = currentThemeMode();
      const next = cur === 'dark' ? 'light' : (cur === 'light' ? 'comfort' : 'dark');
      window.setKevlarTheme(next);
      return;
    }

    if (document.body.classList.contains('shorts-mode')) {
      const k = e.key.toLowerCase();
      if (e.key === 'ArrowDown' || e.key === 'PageDown') { e.preventDefault(); window.stepKevlarShort(1); }
      else if (e.key === 'ArrowUp' || e.key === 'PageUp') { e.preventDefault(); window.stepKevlarShort(-1); }
      else if (k === 'k' || e.code === 'Space') { e.preventDefault(); window.toggleKevlarShortPlay(KSTATE.shortIdx, true); }
      else if (k === 'm') { e.preventDefault(); window.toggleKevlarShortMute(KSTATE.shortIdx); }
      else if (k === 'l') {
        e.preventDefault();
        const s = KSTATE.shortsList[KSTATE.shortIdx];
        if (s) window.reactKevlarShort(s.id, KSTATE.shortIdx);
      } else if (k === 'c') {
        e.preventDefault();
        window.toggleKevlarShortCaptions(KSTATE.shortIdx);
      }
      return;
    }

    if (document.body.classList.contains('watch-mode')) {
      const k = e.key.toLowerCase();
      const c = core();
      if (e.code === 'Space') {
        e.preventDefault();
        if (e.repeat) return;
        clearTimeout(KSTATE.spaceHoldTimer);
        KSTATE.spaceBoosting = false;
        KSTATE.preBoostSpeed = parseFloat(document.getElementById('fineSpeedRange')?.value || '1') || 1;
        KSTATE.spaceHoldTimer = setTimeout(() => {
          KSTATE.spaceBoosting = true;
          if (c && c.setMainPlayerSpeed) c.setMainPlayerSpeed(2);
          const aud = document.getElementById('jtAuthorizedAudioEl');
          if (aud) aud.playbackRate = 2;
          window.showKevlarPlayerHud('2x تیز رفتار (جاری)');
        }, 320);
      } else if (k === 'k') {
        e.preventDefault();
        if (window.toggleItubeMainPlayPause) window.toggleItubeMainPlayPause();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (window.seekItubeMain) window.seekItubeMain(-5);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (window.seekItubeMain) window.seekItubeMain(5);
      } else if (!e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey && /^[0-9]$/.test(e.key)) {
        e.preventDefault();
        const dur = (c && c.getDurationSec ? c.getDurationSec() : 0) || 0;
        if (dur > 0 && c && c.seekMainPlayerTo) {
          c.seekMainPlayerTo(Math.floor((dur * parseInt(e.key, 10) * 10) / 100));
        }
      } else if (e.key === '>' || (e.shiftKey && e.code === 'Period')) {
        e.preventDefault();
        const curSp = parseFloat(document.getElementById('fineSpeedRange')?.value || '1') || 1;
        window.setKevlarFineSpeed(curSp + 0.25);
      } else if (e.key === '<' || (e.shiftKey && e.code === 'Comma')) {
        e.preventDefault();
        const curSp = parseFloat(document.getElementById('fineSpeedRange')?.value || '1') || 1;
        window.setKevlarFineSpeed(curSp - 0.25);
      } else if (k === 'm') {
        e.preventDefault();
        if (window.toggleItubeMainMute) window.toggleItubeMainMute();
      } else if (k === 'c') {
        e.preventDefault();
        document.getElementById('jtLeftTranscriptCard')?.classList.remove('collapsed');
        const sel = document.getElementById('jtSubtitleSelect');
        if (sel && window.setJtSubtitlesMode) {
          sel.value = sel.value === 'off' ? 'ur' : 'off';
          window.setJtSubtitlesMode(sel.value);
        }
      } else if (k === 'b' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        if (window.addJtTimestampBookmark) window.addJtTimestampBookmark();
      } else if (k === 't' && !e.shiftKey) {
        e.preventDefault();
        if (window.toggleCinemaWideMode) window.toggleCinemaWideMode();
      } else if (k === 'i') {
        e.preventDefault();
        if (window.minimizeToMiniPlayer) window.minimizeToMiniPlayer();
      } else if (e.shiftKey && k === 'n') {
        e.preventDefault();
        if (window.playNextInQueue) window.playNextInQueue();
      } else if (e.shiftKey && k === 'p') {
        e.preventDefault();
        if (window.playPrevInQueue) window.playPrevInQueue();
      }
    }
  });

  document.addEventListener('keyup', e => {
    if (!document.body.classList.contains('watch-mode') || e.code !== 'Space') return;
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    clearTimeout(KSTATE.spaceHoldTimer);
    if (KSTATE.spaceBoosting) {
      KSTATE.spaceBoosting = false;
      window.setKevlarFineSpeed(KSTATE.preBoostSpeed || 1);
    } else if (window.toggleItubeMainPlayPause) {
      window.toggleItubeMainPlayPause();
    }
  });

  /* ==================== 12. BOOTSTRAP ==================== */
  function bootKevlarUi() {
    if (KSTATE.guideMini && window.innerWidth > 1312) {
      document.body.classList.add('guide-mini');
    }
    const saved = localStorage.getItem('sj_yt_theme_v2') || 'dark';
    window.setKevlarTheme(saved);
    window.updateKevlarQueueBadge();
    window.renderCustomFeedChips();
    window.populateKevlarGuideScholars();
    initDraggableMiniplayer();
    installWorkspaceAndReelBridges();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootKevlarUi);
  } else {
    bootKevlarUi();
  }
})();
