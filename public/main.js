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

  /* お知らせの種別のタブ（WAI-ARIA の tabs。選ぶと同時に切り替える）。JS が無いときはタブが hidden のままで、全件が見える */
  const tablist = document.querySelector('[data-news-tabs]');
  const panel = document.querySelector('[data-news-panel]');
  const items = document.querySelectorAll('[data-news-item]');
  if (tablist && panel && items.length > 0) {
    const tabs = Array.from(tablist.querySelectorAll('[data-news-tab]'));
    const select = (tab) => {
      tabs.forEach((t) => {
        t.setAttribute('aria-selected', String(t === tab));
        t.tabIndex = t === tab ? 0 : -1;
      });
      const kind = tab.dataset.newsTab;
      items.forEach((item) => { item.hidden = kind !== 'all' && item.dataset.newsKind !== kind; });
      panel.setAttribute('aria-labelledby', tab.id);
    };
    tabs.forEach((tab, i) => {
      tab.addEventListener('click', () => select(tab));
      tab.addEventListener('keydown', (event) => {
        const next = {
          ArrowRight: tabs[(i + 1) % tabs.length],
          ArrowLeft: tabs[(i - 1 + tabs.length) % tabs.length],
          Home: tabs[0],
          End: tabs[tabs.length - 1],
        }[event.key];
        if (!next) return;
        event.preventDefault();
        select(next);
        next.focus();
      });
    });
    panel.setAttribute('role', 'tabpanel');
    panel.tabIndex = 0;
    select(tabs.find((t) => t.getAttribute('aria-selected') === 'true') || tabs[0]);
    tablist.hidden = false;
  }
})();
