(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  // Header: hamburger + tap-to-open dropdowns on small screens
  const header = $('.header'), menuBtn = $('.menu-btn');
  const small = matchMedia('(max-width: 1199.98px)');
  menuBtn.addEventListener('click', () => {
    const open = header.classList.toggle('open');
    menuBtn.textContent = open ? 'Close' : 'Menu';
    menuBtn.setAttribute('aria-expanded', open);
  });
  $$('.has-drop > .link').forEach(l => l.addEventListener('click', e => {
    e.preventDefault();
    if (!small.matches) return;
    const it = l.parentElement, on = !it.classList.contains('open');
    $$('.has-drop').forEach(o => o.classList.toggle('open', o === it && on));
  }));
})();
