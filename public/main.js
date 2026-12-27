(() => {
  'use strict';

  document.documentElement.classList.add('js-enabled');

  /* メニューの開閉（狭い画面） */
  const navToggle = document.querySelector('.nav-toggle');
  const globalNav = document.querySelector('.global-nav');
  const navLabel = navToggle ? navToggle.querySelector('.nav-toggle-label') : null;
  if (!navToggle || !globalNav) return;

  const setNavOpen = (open) => {
    globalNav.classList.toggle('is-open', open);
    navToggle.setAttribute('aria-expanded', String(open));
    navToggle.setAttribute('aria-label', open ? 'メニューを閉じる' : 'メニューを開く');
    if (navLabel) navLabel.textContent = open ? '閉じる' : 'メニュー';
  };

  navToggle.addEventListener('click', () => {
    setNavOpen(navToggle.getAttribute('aria-expanded') !== 'true');
  });

  globalNav.querySelectorAll('a').forEach((link) => {
    link.addEventListener('click', () => setNavOpen(false));
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && navToggle.getAttribute('aria-expanded') === 'true') {
      setNavOpen(false);
      navToggle.focus();
    }
  });

  window.matchMedia('(min-width: 1024px)').addEventListener('change', (event) => {
    if (event.matches) setNavOpen(false);
  });
})();
