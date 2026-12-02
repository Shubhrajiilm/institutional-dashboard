/*
 * Hand-built SVG illustration kit: one character style shared by every scene, so students and
 * teachers look the same across the landing page, the sign-in page and the student portal.
 *
 *   Scenes.hero()  Scenes.board()  Scenes.group()  Scenes.laptop()  Scenes.library()
 *   Scenes.online()  Scenes.celebrate()  Scenes.exam()     → SVG markup strings
 *
 * Colours come from CSS variables (--sc-*) so scenes follow the light/dark theme.
 * Motion is plain CSS (see .scene rules in style.css): animations run only while the scene has
 * the class "is-playing" (added by an IntersectionObserver), and never with reduced motion.
 */
(function (root) {
  'use strict';

  var SKIN = ['#8D5524', '#C68642', '#E0AC69', '#A0673C', '#F1C27D', '#6B4226'];
  var HAIR = ['#1F1A17', '#2E1F14', '#3B2A1E', '#14110F'];
  var SHIRT = ['var(--sc-blue)', 'var(--sc-yellow)', 'var(--sc-green)', 'var(--sc-coral)', 'var(--sc-violet)', 'var(--sc-teal)'];

  function face(x, y, o) {
    var skin = SKIN[o.skin || 0], hair = HAIR[o.hair || 0], s = '';
    if (o.style === 'long') s += '<path d="M' + (x - 21) + ' ' + (y + 4) + ' Q' + (x - 24) + ' ' + (y - 24) + ' ' + x + ' ' + (y - 24) + ' Q' + (x + 24) + ' ' + (y - 24) + ' ' + (x + 21) + ' ' + (y + 4) + ' L' + (x + 21) + ' ' + (y + 20) + ' L' + (x - 21) + ' ' + (y + 20) + 'Z" fill="' + hair + '"/>';
    s += '<circle cx="' + x + '" cy="' + y + '" r="19" fill="' + skin + '"/>';
    if (o.style === 'bun') s += '<circle cx="' + x + '" cy="' + (y - 24) + '" r="8" fill="' + hair + '"/>';
    if (o.style === 'cap') s += '<path d="M' + (x - 20) + ' ' + (y - 8) + ' Q' + x + ' ' + (y - 30) + ' ' + (x + 20) + ' ' + (y - 8) + 'Z" fill="' + hair + '"/>';
    else s += '<path d="M' + (x - 19) + ' ' + (y - 3) + ' Q' + (x - 18) + ' ' + (y - 22) + ' ' + x + ' ' + (y - 21) + ' Q' + (x + 18) + ' ' + (y - 22) + ' ' + (x + 19) + ' ' + (y - 3) + ' Q' + (x + 8) + ' ' + (y - 12) + ' ' + (x - 6) + ' ' + (y - 10) + ' Q' + (x - 14) + ' ' + (y - 8) + ' ' + (x - 19) + ' ' + (y - 3) + 'Z" fill="' + hair + '"/>';
    if (o.glasses) s += '<g fill="none" stroke="var(--sc-ink)" stroke-width="1.6"><circle cx="' + (x - 7) + '" cy="' + (y + 1) + '" r="5"/><circle cx="' + (x + 7) + '" cy="' + (y + 1) + '" r="5"/><path d="M' + (x - 2) + ' ' + (y + 1) + 'h4"/></g>';
    s += '<g class="blink" style="transform-origin:' + x + 'px ' + (y + 1) + 'px"><circle cx="' + (x - 7) + '" cy="' + (y + 1) + '" r="1.9" fill="var(--sc-ink)"/><circle cx="' + (x + 7) + '" cy="' + (y + 1) + '" r="1.9" fill="var(--sc-ink)"/></g>';
    s += '<path d="M' + (x - 5) + ' ' + (y + 9) + ' Q' + x + ' ' + (y + 13) + ' ' + (x + 5) + ' ' + (y + 9) + '" stroke="var(--sc-ink)" stroke-width="1.6" fill="none" stroke-linecap="round"/>';
    return s;
  }

  function arm(x1, y1, x2, y2, color, skin, cls, ox, oy, extra) {
    return '<g class="' + (cls || '') + '" style="transform-origin:' + ox + 'px ' + oy + 'px">' +
      '<path d="M' + x1 + ' ' + y1 + ' L' + x2 + ' ' + y2 + '" stroke="' + color + '" stroke-width="11" stroke-linecap="round"/>' +
      '<circle cx="' + x2 + '" cy="' + y2 + '" r="5.5" fill="' + skin + '"/>' + (extra || '') + '</g>';
  }

  /** A student seated behind a desk, facing the viewer. (x, y) = centre of the desk top. */
  function seated(x, y, o) {
    o = o || {};
    var shirt = SHIRT[o.shirt || 0], skin = SKIN[o.skin || 0], s = '<g class="person">';
    s += '<rect x="' + (x - 26) + '" y="' + (y - 58) + '" width="52" height="64" rx="20" fill="' + shirt + '"/>';
    s += '<rect x="' + (x - 6) + '" y="' + (y - 66) + '" width="12" height="11" fill="' + skin + '"/>';
    s += face(x, y - 84, o);
    var pose = o.pose || 'rest';
    if (pose === 'write') {
      s += arm(x - 20, y - 46, x - 16, y - 4, shirt, skin, '', 0, 0);
      s += arm(x + 20, y - 46, x + 18, y - 6, shirt, skin, 'arm-write', x + 20, y - 46,
        '<path d="M' + (x + 18) + ' ' + (y - 6) + ' l10 -16" stroke="var(--sc-yellow)" stroke-width="3.5" stroke-linecap="round"/>');
    } else if (pose === 'type') {
      s += '<g class="type-bob">' + arm(x - 20, y - 46, x - 12, y - 4, shirt, skin, '', 0, 0) + '</g>';
      s += '<g class="type-bob alt">' + arm(x + 20, y - 46, x + 12, y - 4, shirt, skin, '', 0, 0) + '</g>';
    } else if (pose === 'raise') {
      s += arm(x - 20, y - 46, x - 16, y - 4, shirt, skin, '', 0, 0);
      s += arm(x + 21, y - 48, x + 34, y - 122, shirt, skin, 'arm-raise', x + 21, y - 48);
    } else if (pose === 'read') {
      s += arm(x - 20, y - 46, x - 18, y - 22, shirt, skin, '', 0, 0) + arm(x + 20, y - 46, x + 18, y - 22, shirt, skin, '', 0, 0);
      s += book(x, y - 26, 'var(--sc-blue)', true);
    } else if (pose === 'cheer') {
      s += arm(x - 21, y - 48, x - 40, y - 110, shirt, skin, 'arm-cheer', x - 21, y - 48);
      s += arm(x + 21, y - 48, x + 40, y - 110, shirt, skin, 'arm-cheer alt', x + 21, y - 48);
    } else {
      s += arm(x - 20, y - 46, x - 16, y - 4, shirt, skin, '', 0, 0) + arm(x + 20, y - 46, x + 16, y - 4, shirt, skin, '', 0, 0);
    }
    return s + '</g>';
  }

  /** A standing teacher. (x, y) = feet. pose: 'point' (right arm towards a board) or 'explain'. */
  function standing(x, y, o) {
    o = o || {};
    var shirt = SHIRT[o.shirt || 0], skin = SKIN[o.skin || 0], s = '<g class="person">';
    s += '<rect x="' + (x - 14) + '" y="' + (y - 62) + '" width="12" height="62" rx="5" fill="var(--sc-ink)"/>';
    s += '<rect x="' + (x + 2) + '" y="' + (y - 62) + '" width="12" height="62" rx="5" fill="var(--sc-ink)"/>';
    s += '<rect x="' + (x - 24) + '" y="' + (y - 128) + '" width="48" height="74" rx="18" fill="' + shirt + '"/>';
    s += '<rect x="' + (x - 6) + '" y="' + (y - 136) + '" width="12" height="11" fill="' + skin + '"/>';
    s += face(x, y - 154, o);
    s += arm(x - 18, y - 116, x - 22, y - 70, shirt, skin, '', 0, 0);
    if ((o.pose || 'point') === 'point') s += arm(x + 18, y - 116, x + 58, y - 140, shirt, skin, 'arm-point', x + 18, y - 116);
    else s += arm(x + 18, y - 116, x + 40, y - 92, shirt, skin, 'arm-point', x + 18, y - 116);
    return s + '</g>';
  }

  function desk(x, y, w) {
    w = w || 120;
    return '<rect x="' + (x - w / 2) + '" y="' + y + '" width="' + w + '" height="12" rx="4" fill="var(--sc-desk)"/>' +
      '<rect x="' + (x - w / 2 + 8) + '" y="' + (y + 12) + '" width="8" height="46" fill="var(--sc-desk-leg)"/>' +
      '<rect x="' + (x + w / 2 - 16) + '" y="' + (y + 12) + '" width="8" height="46" fill="var(--sc-desk-leg)"/>';
  }

  function book(x, y, color, open) {
    if (open) {
      return '<g><path d="M' + (x - 26) + ' ' + (y - 14) + ' L' + x + ' ' + (y - 10) + ' L' + x + ' ' + (y + 14) + ' L' + (x - 26) + ' ' + (y + 10) + 'Z" fill="var(--sc-page)" stroke="' + color + '" stroke-width="2.5" stroke-linejoin="round"/>' +
        '<path class="page-flip" style="transform-origin:' + x + 'px ' + y + 'px" d="M' + (x + 26) + ' ' + (y - 14) + ' L' + x + ' ' + (y - 10) + ' L' + x + ' ' + (y + 14) + ' L' + (x + 26) + ' ' + (y + 10) + 'Z" fill="var(--sc-page)" stroke="' + color + '" stroke-width="2.5" stroke-linejoin="round"/>' +
        '<path d="M' + (x - 20) + ' ' + (y - 4) + 'h14M' + (x - 20) + ' ' + (y + 2) + 'h12M' + (x + 6) + ' ' + (y - 4) + 'h14" stroke="var(--sc-line)" stroke-width="1.6" stroke-linecap="round"/></g>';
    }
    return '<g><rect x="' + (x - 18) + '" y="' + (y - 5) + '" width="36" height="10" rx="2" fill="' + color + '"/><rect x="' + (x - 16) + '" y="' + (y - 3) + '" width="32" height="4" fill="var(--sc-page)"/></g>';
  }

  function notebook(x, y) {
    return '<g><rect x="' + (x - 22) + '" y="' + (y - 8) + '" width="40" height="10" rx="2" fill="var(--sc-page)" stroke="var(--sc-line)" stroke-width="1.2"/>' +
      '<path class="ink-line" d="M' + (x - 16) + ' ' + (y - 3) + 'h26" stroke="var(--sc-blue)" stroke-width="1.6" stroke-linecap="round"/></g>';
  }

  function laptopBack(x, y) {
    return '<g><path d="M' + (x - 30) + ' ' + y + ' L' + (x - 26) + ' ' + (y - 40) + ' L' + (x + 26) + ' ' + (y - 40) + ' L' + (x + 30) + ' ' + y + 'Z" fill="var(--sc-device)"/>' +
      '<circle class="glow" cx="' + x + '" cy="' + (y - 20) + '" r="5" fill="var(--sc-yellow)"/><rect x="' + (x - 34) + '" y="' + y + '" width="68" height="5" rx="2" fill="var(--sc-device)"/></g>';
  }

  function board(x, y, w, h, bars) {
    var s = '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="10" fill="var(--sc-board)"/>';
    s += '<rect x="' + (x + 6) + '" y="' + (y + 6) + '" width="' + (w - 12) + '" height="' + (h - 12) + '" rx="6" fill="none" stroke="var(--sc-board-line)" stroke-width="1.5"/>';
    var n = bars.length, gap = (w - 40) / n, base = y + h - 22;
    bars.forEach(function (v, i) {
      var bh = v * (h - 52), bx = x + 22 + i * gap;
      s += '<rect class="bar-grow" style="transform-origin:' + bx + 'px ' + base + 'px;animation-delay:' + (0.25 + i * 0.12) + 's" x="' + bx + '" y="' + (base - bh) + '" width="' + (gap * 0.56) + '" height="' + bh + '" rx="3" fill="' + (i === n - 1 ? 'var(--sc-yellow)' : 'var(--sc-board-bar)') + '"/>';
    });
    s += '<path class="draw-line" d="M' + (x + 20) + ' ' + (y + 36) + ' Q' + (x + w * 0.35) + ' ' + (y + 20) + ' ' + (x + w * 0.55) + ' ' + (y + 34) + ' T' + (x + w - 22) + ' ' + (y + 22) + '" fill="none" stroke="var(--sc-yellow)" stroke-width="2.5" stroke-linecap="round" pathLength="100"/>';
    return s + '<path d="M' + (x + 16) + ' ' + base + 'h' + (w - 32) + '" stroke="var(--sc-board-line)" stroke-width="1.5"/>';
  }

  function floaty(inner, x, y, delay) {
    return '<g class="float" style="animation-delay:' + delay + 's"><g transform="translate(' + x + ' ' + y + ')">' + inner + '</g></g>';
  }
  var CAP = '<path d="M-22 0 L0 -10 L22 0 L0 10Z" fill="var(--sc-ink)"/><path d="M-12 5 v9 q12 7 24 0 v-9" fill="var(--sc-ink)"/><path d="M18 2 v12" stroke="var(--sc-yellow)" stroke-width="2.5"/><circle cx="18" cy="15" r="2.5" fill="var(--sc-yellow)"/>';
  var PENCIL = '<g transform="rotate(-35)"><rect x="-4" y="-22" width="8" height="34" rx="1.5" fill="var(--sc-yellow)"/><path d="M-4 12 L0 22 L4 12Z" fill="var(--sc-page)"/><rect x="-4" y="-26" width="8" height="5" fill="var(--sc-coral)"/></g>';
  var BOOKS = '<rect x="-20" y="-6" width="40" height="10" rx="2" fill="var(--sc-blue)"/><rect x="-16" y="-16" width="34" height="10" rx="2" fill="var(--sc-green)"/><rect x="-18" y="-26" width="30" height="10" rx="2" fill="var(--sc-coral)"/>';
  var BULB = '<circle r="11" fill="var(--sc-yellow)"/><rect x="-5" y="10" width="10" height="7" rx="2" fill="var(--sc-ink)"/><path d="M0 -20v-5M-16 -12l-4 -3M16 -12l4 -3" stroke="var(--sc-yellow)" stroke-width="2.5" stroke-linecap="round"/>';

  function svg(w, h, label, body, cls) {
    return '<svg class="scene ' + (cls || '') + '" viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="' + label + '" xmlns="http://www.w3.org/2000/svg">' + body + '</svg>';
  }

  var Scenes = {
    /** Study hall: teacher at a digital board, students writing, typing and raising a hand. */
    hero: function () {
      var b = '<rect x="0" y="0" width="560" height="420" rx="28" fill="var(--sc-wall)"/>';
      b += '<rect x="0" y="340" width="560" height="80" fill="var(--sc-floor)"/><rect x="0" y="392" width="560" height="28" fill="var(--sc-floor)"/>';
      b += '<rect x="28" y="36" width="96" height="70" rx="8" fill="var(--sc-window)"/><path d="M76 36v70M28 71h96" stroke="var(--sc-wall)" stroke-width="5"/>';
      b += board(250, 34, 270, 150, [0.45, 0.62, 0.38, 0.74, 0.9]);
      b += standing(200, 262, { shirt: 4, skin: 1, hair: 1, style: 'short', glasses: true, pose: 'point' });
      b += seated(110, 312, { shirt: 0, skin: 2, hair: 0, style: 'long', pose: 'write' }) + notebook(124, 312) + desk(110, 312, 126);
      b += seated(278, 312, { shirt: 2, skin: 5, hair: 3, style: 'short', pose: 'type' }) + laptopBack(278, 312) + desk(278, 312, 126);
      b += seated(446, 312, { shirt: 1, skin: 3, hair: 2, style: 'bun', pose: 'raise' }) + book(430, 306, 'var(--sc-coral)', false) + desk(446, 312, 126);
      b += floaty(BOOKS, 60, 186, 0) + floaty(PENCIL, 160, 140, 1.2) + floaty(CAP, 520, 238, 0.6) + floaty(BULB, 372, 220, 1.8);
      return svg(560, 420, 'A teacher explains a chart on a digital board while students write notes, type on a laptop and raise a hand', b, 'scene-hero');
    },
    /** Director: comparing departments on a board. */
    board: function () {
      var b = '<rect width="320" height="220" rx="20" fill="var(--sc-wall)"/><rect y="186" width="320" height="34" fill="var(--sc-floor)"/>';
      b += board(118, 24, 180, 120, [0.82, 0.66, 0.4, 0.58, 0.72, 0.9]);
      b += standing(70, 206, { shirt: 5, skin: 0, hair: 0, style: 'short', pose: 'point' });
      return svg(320, 220, 'A director points at department bars on a digital board', b);
    },
    /** HOD: a group discussion around a table. */
    group: function () {
      var b = '<rect width="320" height="220" rx="20" fill="var(--sc-wall)"/><rect y="186" width="320" height="34" fill="var(--sc-floor)"/>';
      b += seated(80, 158, { shirt: 3, skin: 4, hair: 1, style: 'long', pose: 'rest' }) + seated(160, 158, { shirt: 4, skin: 1, hair: 0, style: 'short', glasses: true, pose: 'rest' }) + seated(240, 158, { shirt: 0, skin: 5, hair: 3, style: 'bun', pose: 'rest' });
      b += desk(160, 158, 260) + book(120, 152, 'var(--sc-green)', false) + notebook(214, 158);
      b += '<g class="pop" style="animation-delay:.2s"><rect x="28" y="14" width="74" height="34" rx="10" fill="var(--sc-page)"/><path d="M58 48l6 8 6-8" fill="var(--sc-page)"/><rect x="38" y="30" width="8" height="10" fill="var(--sc-coral)"/><rect x="50" y="24" width="8" height="16" fill="var(--sc-yellow)"/><rect x="62" y="20" width="8" height="20" fill="var(--sc-green)"/></g>';
      b += '<g class="pop" style="animation-delay:1.6s"><rect x="206" y="14" width="80" height="34" rx="10" fill="var(--sc-page)"/><path d="M236 48l6 8 6-8" fill="var(--sc-page)"/><path d="M218 32l8 7 14-14" stroke="var(--sc-green)" stroke-width="4" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M248 26h28M248 36h20" stroke="var(--sc-line)" stroke-width="3" stroke-linecap="round"/></g>';
      return svg(320, 220, 'A head of department and two students discuss progress around a table', b);
    },
    /** Admin: data travelling from a laptop into a spreadsheet. */
    laptop: function () {
      var b = '<rect width="320" height="220" rx="20" fill="var(--sc-wall)"/><rect y="186" width="320" height="34" fill="var(--sc-floor)"/>';
      b += seated(96, 160, { shirt: 1, skin: 2, hair: 2, style: 'short', pose: 'type' }) + laptopBack(96, 160) + desk(96, 160, 140);
      b += '<g transform="translate(196 26)"><rect width="100" height="104" rx="10" fill="var(--sc-page)"/><rect width="100" height="22" rx="10" fill="var(--sc-green)"/><rect y="12" width="100" height="10" fill="var(--sc-green)"/>' +
        '<path d="M8 40h84M8 58h84M8 76h84M8 94h84M40 28v70M70 28v70" stroke="var(--sc-line)" stroke-width="1.5"/></g>';
      b += '<g class="travel"><rect x="146" y="92" width="22" height="16" rx="3" fill="var(--sc-yellow)"/><path d="M151 100h12" stroke="var(--sc-ink)" stroke-width="2"/></g>';
      b += '<g class="travel" style="animation-delay:1.1s"><rect x="146" y="92" width="22" height="16" rx="3" fill="var(--sc-blue)"/><path d="M151 100h12" stroke="var(--sc-page)" stroke-width="2"/></g>';
      return svg(320, 220, 'An administrator uploads records from a laptop into a spreadsheet', b);
    },
    /** Student: reading in the library. */
    library: function () {
      var b = '<rect width="320" height="220" rx="20" fill="var(--sc-wall)"/><rect y="186" width="320" height="34" fill="var(--sc-floor)"/>';
      [26, 74, 122].forEach(function (y, r) {
        b += '<rect x="190" y="' + (y + 34) + '" width="112" height="6" fill="var(--sc-desk)"/>';
        for (var i = 0; i < 7; i++) {
          var hgt = 26 + ((i * 7 + r * 5) % 9), col = SHIRT[(i + r) % SHIRT.length];
          b += '<rect x="' + (196 + i * 15) + '" y="' + (y + 34 - hgt) + '" width="11" height="' + hgt + '" rx="2" fill="' + col + '"/>';
        }
      });
      b += seated(104, 160, { shirt: 2, skin: 4, hair: 1, style: 'long', pose: 'read' }) + desk(104, 160, 150);
      b += floaty(BOOKS, 40, 60, 0.4);
      return svg(320, 220, 'A student reads a book in the library', b);
    },
    /** Online class on a laptop, with a raised hand in one video tile. */
    online: function () {
      var b = '<rect width="320" height="220" rx="20" fill="var(--sc-wall)"/><rect y="186" width="320" height="34" fill="var(--sc-floor)"/>';
      b += '<rect x="58" y="22" width="204" height="132" rx="12" fill="var(--sc-device)"/><rect x="68" y="32" width="184" height="112" rx="6" fill="var(--sc-board)"/>';
      var tiles = [[72, 36], [164, 36], [72, 92], [164, 92]];
      tiles.forEach(function (t, i) {
        b += '<rect x="' + t[0] + '" y="' + t[1] + '" width="84" height="48" rx="5" fill="var(--sc-tile)"/>';
        b += '<circle cx="' + (t[0] + 42) + '" cy="' + (t[1] + 22) + '" r="10" fill="' + SKIN[(i * 2) % SKIN.length] + '"/><rect x="' + (t[0] + 28) + '" y="' + (t[1] + 34) + '" width="28" height="14" rx="7" fill="' + SHIRT[i] + '"/>';
      });
      b += '<g class="pop" style="animation-delay:.8s"><circle cx="236" cy="104" r="10" fill="var(--sc-yellow)"/><path d="M233 110v-10M236 109v-12M239 109v-10" stroke="var(--sc-ink)" stroke-width="2" stroke-linecap="round"/></g>';
      b += '<path d="M40 154h240l-12 10H52z" fill="var(--sc-device)"/>';
      return svg(320, 220, 'Students attend an online class; one raises a hand', b);
    },
    /** Celebrating results: caps in the air. */
    celebrate: function () {
      var b = '<rect width="320" height="220" rx="20" fill="var(--sc-wall)"/><rect y="186" width="320" height="34" fill="var(--sc-floor)"/>';
      b += seated(110, 176, { shirt: 0, skin: 1, hair: 0, style: 'cap', pose: 'cheer' }) + seated(210, 176, { shirt: 3, skin: 4, hair: 1, style: 'long', pose: 'cheer' });
      b += '<g class="toss">' + '<g transform="translate(160 40)">' + CAP + '</g></g>';
      for (var i = 0; i < 14; i++) {
        b += '<rect class="confetti" style="animation-delay:' + (i * 0.17).toFixed(2) + 's" x="' + (30 + (i * 37) % 260) + '" y="' + (14 + (i * 23) % 60) + '" width="6" height="10" rx="1.5" fill="' + SHIRT[i % SHIRT.length] + '" transform="rotate(' + (i * 29 % 90) + ' ' + (30 + (i * 37) % 260) + ' ' + (14 + (i * 23) % 60) + ')"/>';
      }
      return svg(320, 220, 'Two students celebrate their results', b);
    },
    /** Preparing for examinations: books, notes and a clock. */
    exam: function () {
      var b = '<rect width="320" height="220" rx="20" fill="var(--sc-wall)"/><rect y="186" width="320" height="34" fill="var(--sc-floor)"/>';
      b += '<g transform="translate(250 54)"><circle r="30" fill="var(--sc-page)" stroke="var(--sc-ink)" stroke-width="3"/><path d="M0 0v-18" stroke="var(--sc-ink)" stroke-width="3" stroke-linecap="round"/><path class="tick" d="M0 0h14" stroke="var(--sc-coral)" stroke-width="3" stroke-linecap="round"/><circle r="3" fill="var(--sc-ink)"/></g>';
      b += seated(130, 160, { shirt: 5, skin: 3, hair: 3, style: 'bun', glasses: true, pose: 'write' }) + notebook(144, 160) + '<g transform="translate(84 156)">' + BOOKS + '</g>' + desk(130, 160, 170);
      return svg(320, 220, 'A student prepares for examinations with notes and a stack of books', b);
    }
  };

  /** Starts scene animations only while a scene is on screen (saves battery, avoids distraction). */
  function play(rootEl) {
    var scenes = (rootEl || document).querySelectorAll('.scene');
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) return;
    if (!('IntersectionObserver' in window)) { scenes.forEach(function (s) { s.classList.add('is-playing'); }); return; }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) { e.target.classList.toggle('is-playing', e.isIntersecting); });
    }, { threshold: 0.15 });
    scenes.forEach(function (s) { io.observe(s); });
  }

  root.Scenes = Scenes;
  root.Scenes.play = play;
})(window);
