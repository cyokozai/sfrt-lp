(() => {
  'use strict';

  document.documentElement.classList.add('js-enabled');

  /* メニューの開閉（狭い画面） */
  const navToggle = document.querySelector('[data-nav-toggle]');
  const globalNav = document.querySelector('[data-nav]');
  if (navToggle && globalNav) {
    const navLabel = navToggle.querySelector('[data-nav-label]');
    const setNavOpen = (open) => {
      globalNav.toggleAttribute('data-open', open);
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
  }

  /* お知らせの種別の切り替え。JS が無いときはボタン群が hidden のままで、全件が見える */
  const filters = document.querySelector('[data-news-filters]');
  const items = document.querySelectorAll('[data-news-item]');
  if (filters && items.length > 0) {
    const buttons = filters.querySelectorAll('[data-news-filter]');
    const show = (kind) => {
      buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.newsFilter === kind)));
      items.forEach((item) => { item.hidden = kind !== 'all' && item.dataset.newsKind !== kind; });
    };
    buttons.forEach((b) => b.addEventListener('click', () => show(b.dataset.newsFilter)));
    filters.hidden = false;
  }
})();
