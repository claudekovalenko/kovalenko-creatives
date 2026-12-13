// Project stories: a row of circles above the work cards. Tapping one opens a full-screen viewer
// like phone stories: screens advance on their own, tap the right or left side to move, swipe
// sideways for the next project, swipe down or press Esc to close. Built from PROJECTS in projects.js.
(function () {
  const row = document.getElementById('stories');
  if (!row || typeof PROJECTS === 'undefined') return;
  const list = PROJECTS.filter(p => p.slides?.length);
  if (!list.length) return;

  const SECONDS = 4.5;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');

  function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'text') node.textContent = v;
      else node.setAttribute(k, v);
    }
    for (const child of children) node.append(child);
    return node;
  }
  const firstSentence = s => (String(s).match(/^.*?[.:](\s|$)/) || [s])[0].replace(/:\s*$/, '.').trim();

  list.forEach((p, i) => {
    const b = el('button', { type: 'button', class: 'story-dot', 'aria-label': `Open ${p.title} story` }, [
      el('span', { class: 'ring' }, [el('img', { src: p.slides[0], alt: '', loading: 'lazy' })]),
      el('span', { class: 'name', text: p.title }),
    ]);
    b.addEventListener('click', () => open(i, b));
    row.append(b);
  });

  let view, bars, img, backdrop, title, status, caption, avatar, project = 0, slide = 0, opener = null, paused = false;

  function build() {
    bars = el('div', { class: 'story-bars' });
    avatar = el('img', { alt: '' });
    title = el('strong');
    status = el('span');
    const close = el('button', { type: 'button', class: 'story-close', 'aria-label': 'Close' , text: '×' });
    close.addEventListener('click', shut);
    img = el('img', { class: 'story-img', alt: '' });
    backdrop = el('img', { class: 'story-backdrop', alt: '' });
    const prev = el('button', { type: 'button', class: 'story-tap prev', 'aria-label': 'Previous screen' });
    const next = el('button', { type: 'button', class: 'story-tap next', 'aria-label': 'Next screen' });
    prev.addEventListener('click', () => step(-1));
    next.addEventListener('click', () => step(1));
    caption = el('p');
    const more = el('button', { type: 'button', class: 'story-more', text: 'See the project' });
    more.addEventListener('click', () => {
      const card = document.querySelectorAll('#work-grid .proj')[PROJECTS.indexOf(list[project])];
      shut();
      card?.scrollIntoView({ block: 'center' });
    });
    const stage = el('div', { class: 'story-stage' }, [
      bars,
      el('div', { class: 'story-head' }, [avatar, el('div', {}, [title, status]), close]),
      backdrop, img, prev, next,
      el('div', { class: 'story-foot' }, [caption, more]),
    ]);
    view = el('div', { class: 'story', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Project stories', hidden: '' }, [stage]);
    view.addEventListener('click', e => { if (e.target === view) shut(); });
    view.addEventListener('keydown', e => {
      if (e.key === 'Escape') shut();
      else if (e.key === 'ArrowRight') step(1);
      else if (e.key === 'ArrowLeft') step(-1);
      else if (e.key === 'ArrowDown') jump(1);
      else if (e.key === 'ArrowUp') jump(-1);
      else if (e.key === 'Tab') { // keep focus inside the viewer
        const f = [...view.querySelectorAll('button')];
        const at = f.indexOf(document.activeElement);
        if (e.shiftKey && at <= 0) { e.preventDefault(); f.at(-1).focus(); }
        else if (!e.shiftKey && at === f.length - 1) { e.preventDefault(); f[0].focus(); }
      }
    });

    // Swipes: sideways changes project, down closes. Holding a finger down pauses.
    let x0 = 0, y0 = 0, t0 = 0, tracking = false;
    stage.addEventListener('pointerdown', e => { x0 = e.clientX; y0 = e.clientY; t0 = Date.now(); tracking = true; pause(true); });
    const end = e => {
      if (!tracking) return;
      tracking = false; pause(false);
      const dx = e.clientX - x0, dy = e.clientY - y0;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) { swallow(); jump(dx < 0 ? 1 : -1); }
      else if (dy > 80) { swallow(); shut(); }
      else if (Date.now() - t0 > 400) swallow(); // a long press only pauses
    };
    stage.addEventListener('pointerup', end);
    stage.addEventListener('pointercancel', () => { tracking = false; pause(false); });
    // A swipe should not also count as a tap on the button underneath it.
    function swallow() { stage.addEventListener('click', e => { e.stopPropagation(); e.preventDefault(); }, { capture: true, once: true }); }

    bars.addEventListener('animationend', () => step(1));
    document.body.append(view);
  }

  function render(direction = 0) {
    const p = list[project];
    row.children[project]?.classList.add('seen');
    bars.replaceChildren(...p.slides.map((_, i) => el('span', { class: i < slide ? 'done' : i === slide ? 'now' : '' }, [el('i')])));
    bars.style.setProperty('--story-s', SECONDS + 's');
    bars.classList.toggle('still', calm.matches);
    avatar.src = p.slides[0];
    title.textContent = p.title;
    status.textContent = p.status || '';
    caption.textContent = firstSentence(p.description);
    img.src = backdrop.src = p.slides[slide];
    img.alt = `${p.title} screen ${slide + 1} of ${p.slides.length}`;
    if (direction) {
      view.dataset.move = direction > 0 ? 'next' : 'prev';
      void view.offsetWidth;
      view.dataset.move = '';
    }
    // Load the next screen early so moving on is instant.
    const n = p.slides[slide + 1] || list[project + 1]?.slides[0];
    if (n) new Image().src = n;
  }

  function step(d) {
    const p = list[project];
    if (slide + d >= p.slides.length) return jump(1);
    if (slide + d < 0) return project > 0 ? jump(-1, true) : render();
    slide += d;
    render();
  }
  function jump(d, toEnd = false) {
    if (project + d >= list.length || project + d < 0) return shut();
    project += d;
    slide = toEnd ? list[project].slides.length - 1 : 0;
    render(d);
  }
  function pause(on) { paused = on; view?.classList.toggle('paused', on); }

  function open(i, from) {
    if (!view) build();
    opener = from; project = i; slide = 0;
    view.hidden = false;
    document.documentElement.classList.add('story-open');
    render();
    view.querySelector('.story-close').focus();
  }
  function shut() {
    if (!view || view.hidden) return;
    view.hidden = true;
    pause(false);
    document.documentElement.classList.remove('story-open');
    opener?.focus();
  }
})();
