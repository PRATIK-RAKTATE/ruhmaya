(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  document.documentElement.classList.add('js');

  // Rolling labels: wrap text once so CSS can duplicate it via attr(data-t)
  $$('.roll, .btn-label').forEach(el => {
    const t = el.textContent.trim();
    const s = document.createElement('span');
    s.dataset.t = t;
    s.textContent = t;
    el.replaceChildren(s);
    el.closest('a').setAttribute('aria-label', t);
  });

  // Split headings into letters / words for the blur-in reveal
  $$('[data-split]').forEach(el => {
    const byWord = el.dataset.split === 'words';
    const words = el.textContent.trim().split(/\s+/);
    el.replaceChildren();
    let i = 0;
    words.forEach((word, wi) => {
      const w = document.createElement('span');
      w.className = 'w';
      (byWord ? [word] : [...word]).forEach(ch => {
        const c = document.createElement('span');
        c.className = 'c';
        c.textContent = ch;
        c.style.setProperty('--i', i++);
        w.append(c);
      });
      el.append(w);
      if (wi < words.length - 1) el.append(' ');
    });
  });
  const io = new IntersectionObserver(es => es.forEach(e => {
    if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
  }), { threshold: .2 });
  $$('[data-split]').forEach(el => io.observe(el));

  // Menu
  const menu = $('.menu');
  if (menu) {
    const pill = $('.menu-pill', menu), word = $('.menu-word', menu);
    const setMenu = open => {
      menu.classList.toggle('open', open);
      pill.setAttribute('aria-expanded', open);
      word.textContent = open ? 'Close' : 'Menu';
    };
    pill.addEventListener('click', () => setMenu(!menu.classList.contains('open')));
    document.addEventListener('click', e => { if (!menu.contains(e.target)) setMenu(false); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') setMenu(false); });
    $$('a', menu).forEach(a => a.addEventListener('click', () => setMenu(false)));
  }

  // Scroll: progress % and active step pill
  const pct = $('.menu-progress'), pills = $$('.pill'), steps = $$('.step');
  const onScroll = () => {
    const max = document.documentElement.scrollHeight - innerHeight;
    if (pct) pct.textContent = Math.round(max > 0 ? scrollY / max * 100 : 0) + '%';
    let active = 0;
    steps.forEach((s, i) => { if (s.getBoundingClientRect().top <= innerHeight * .5) active = i; });
    pills.forEach((p, i) => p.classList.toggle('active', i === active));
  };
  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('resize', onScroll);
  onScroll();

  // FAQ: one panel open at a time
  const qas = $$('.qa');
  qas.forEach(qa => $('.qa-row', qa).addEventListener('click', () => {
    const open = !qa.classList.contains('open');
    qas.forEach(q => {
      const on = q === qa && open;
      q.classList.toggle('open', on);
      $('.qa-row', q).setAttribute('aria-expanded', on);
    });
  }));

  // 3D arc gallery: cards on the inside of a cylinder, drifting left
  const arc = $('.arc');
  if (arc) {
    const WIDTHS = [320, 440, 280, 500, 360, 264, 400, 480], GAP = 22, SPEED = 101, COUNT = 24;
    const stage = $('.arc-stage', arc);
    const items = Array.from({ length: COUNT }, (_, i) => {
      const d = document.createElement('div');
      const w = WIDTHS[i % WIDTHS.length];
      d.className = 'arc-item';
      d.style.width = w + 'px';
      const img = new Image();
      img.src = `assets/img/arc-${String(i % 12 + 1).padStart(2, '0')}.webp`;
      img.alt = '';
      d.append(img);
      stage.append(d);
      return { d, w };
    });
    let total = 0;
    items.forEach(o => { o.x = total + o.w / 2; total += o.w + GAP; });
    let R, Z, offset = 0, last = 0, visible = false;
    const size = () => {
      const w = arc.offsetWidth;
      let P;
      if (innerWidth < 810) { P = 167.2; R = 735.4; Z = -590.26; }
      else { P = w * .22; R = Math.max(900, w * .8401); Z = -R * .7681; }
      arc.style.perspective = P + 'px';
    };
    const draw = () => items.forEach(o => {
      let p = ((o.x - offset) % total + total) % total;
      if (p > total / 2) p -= total;
      const a = p / R, vis = Math.abs(a) < 2.7;
      o.d.style.visibility = vis ? 'visible' : 'hidden';
      o.d.style.opacity = Math.abs(a) > 2.66 ? 0 : 1;
      if (vis) o.d.style.transform = `translate(-50%,-50%) translateZ(${Z}px) rotateY(${a}rad) translateZ(${-R}px)`;
    });
    const tick = t => {
      if (!visible) return;
      offset += SPEED * Math.max(0, Math.min((t - last) / 1000, .1));
      last = t;
      draw();
      requestAnimationFrame(tick);
    };
    size();
    draw();
    addEventListener('resize', () => { size(); draw(); });
    if (!reduce) new IntersectionObserver(([e]) => {
      const was = visible;
      visible = e.isIntersecting;
      if (visible && !was) { last = performance.now(); requestAnimationFrame(tick); }
    }).observe(arc);
  }
})();
