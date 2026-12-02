/* Landing page: draws the scenes, theme toggle (shared with the app), mobile menu. */
(function () {
  'use strict';
  var KEY = 'iaed.theme.v1';

  document.querySelectorAll('[data-scene]').forEach(function (el) {
    var fn = Scenes[el.getAttribute('data-scene')];
    if (fn) el.innerHTML = fn();
  });
  Scenes.play(document);

  var btn = document.getElementById('theme-toggle');
  function current() { return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light'; }
  function label() { btn.setAttribute('aria-label', current() === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'); }
  label();
  btn.addEventListener('click', function () {
    var next = current() === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch (e) { /* private mode */ }
    label();
  });
  if (window.matchMedia) {
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', function (e) {
      var saved = null;
      try { saved = localStorage.getItem(KEY); } catch (er) { /* ignore */ }
      if (!saved) { document.documentElement.setAttribute('data-theme', e.matches ? 'dark' : 'light'); label(); }
    });
  }

  var menuBtn = document.getElementById('menu-btn'), nav = document.getElementById('site-nav');
  function setMenu(open) { menuBtn.setAttribute('aria-expanded', String(open)); nav.classList.toggle('open', open); }
  menuBtn.addEventListener('click', function () { setMenu(menuBtn.getAttribute('aria-expanded') !== 'true'); });
  nav.querySelectorAll('a').forEach(function (a) { a.addEventListener('click', function () { setMenu(false); }); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') setMenu(false); });
})();
