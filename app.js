(function () {
  function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'text') node.textContent = v;
      else node.setAttribute(k, v);
    }
    for (const child of children) node.append(child);
    return node;
  }

  // Screenshots that scroll natively, so swiping follows the finger with momentum and snaps
  // to each picture. Arrows and dots scroll it too.
  function shots(p, top) {
    // Focusable and labelled, so keyboard users can scroll the screenshots with the arrow keys.
    const track = el('div', { class: 'slides', tabindex: '0', role: 'group', 'aria-label': `${p.title} screenshots` }, p.slides.map((src, i) =>
      el('div', { class: 'slide', 'aria-roledescription': 'slide', 'aria-label': `${i + 1} of ${p.slides.length}` }, [
        el('img', { src, alt: `${p.title} screen ${i + 1}`, loading: 'lazy' }),
      ])));
    top.append(track);
    if (p.slides.length < 2) return;

    let index = 0;
    const dots = el('div', { class: 'dots' }, p.slides.map((_, i) => {
      const dot = el('button', { type: 'button', 'aria-label': `Show screen ${i + 1}` });
      dot.addEventListener('click', () => go(i));
      return dot;
    }));
    const prev = el('button', { type: 'button', class: 'shot-nav prev', 'aria-label': 'Previous screen', text: '‹' });
    const next = el('button', { type: 'button', class: 'shot-nav next', 'aria-label': 'Next screen', text: '›' });
    prev.addEventListener('click', () => go(index - 1));
    next.addEventListener('click', () => go(index + 1));

    function mark(i) {
      index = i;
      [...dots.children].forEach((d, n) => d.setAttribute('aria-current', n === index));
    }
    function go(i) {
      const target = (i + p.slides.length) % p.slides.length;
      track.scrollTo({ left: target * track.clientWidth });
      mark(target);
    }

    let ticking = false;
    track.addEventListener('scroll', () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        mark(Math.round(track.scrollLeft / track.clientWidth));
        ticking = false;
      });
    }, { passive: true });

    top.append(prev, next, dots);
    mark(0);
  }

  function card(p) {
    const hasShots = p.slides?.length > 0;
    const top = el('div', { class: hasShots ? 'proj-top has-shots' : 'proj-top' }, [el('span', { class: 'c', text: p.comment || '' })]);
    if (hasShots) shots(p, top);
    else top.append(el('span', { class: 'big', text: p.title }));

    const body = el('div', { class: 'proj-body' }, [
      el('span', { class: 'mono', text: p.status || '' }),
      el('h3', { text: p.title }),
      el('p', { text: p.description }),
    ]);
    if (p.tags?.length) body.append(el('div', { class: 'tags' }, p.tags.map(t => el('span', { text: t }))));
    if (p.url) body.append(el('a', { class: 'btn ghost', href: p.url, target: '_blank', rel: 'noopener', text: 'Open app' }));

    return el('article', { class: 'proj' }, [top, body]);
  }

  document.getElementById('work-grid').append(...PROJECTS.map(card));

  const total = BODY_OF_WORK.reduce((n, c) => n + c.count, 0);
  document.getElementById('total-projects').textContent = total;

  const copyBtn = document.getElementById('copy-email');
  copyBtn.addEventListener('click', () => {
    const email = document.getElementById('email');
    navigator.clipboard.writeText(email.textContent)
      .then(() => { copyBtn.textContent = 'Copied'; })
      .catch(() => {
        const range = document.createRange();
        range.selectNodeContents(email);
        const sel = getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
        copyBtn.textContent = 'Selected, press Ctrl+C';
      })
      .finally(() => setTimeout(() => { copyBtn.textContent = 'Copy address'; }, 2200));
  });

  // Project inquiry: sent to the studio's own project list, nowhere else.
  const form = document.getElementById('inquiry');
  const msg = document.getElementById('inquiry-msg');
  if (form) form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const f = form.elements;
    const need = [[f.name, f.name.value.trim()], [f.email, /^\S+@\S+\.\S+$/.test(f.email.value.trim())], [f.details, f.details.value.trim().length >= 20]];
    need.forEach(([input, ok]) => input.setAttribute('aria-invalid', ok ? 'false' : 'true'));
    const bad = need.find(([, ok]) => !ok);
    msg.className = 'form-msg err';
    if (bad) {
      msg.textContent = bad[0] === f.email ? 'Add an email address we can reply to.' : bad[0] === f.details ? 'Tell us a little more about what you need (a few sentences is perfect).' : 'Add your name.';
      bad[0].focus();
      return;
    }
    const data = Object.fromEntries(new FormData(form));
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true;
    btn.textContent = 'Sending…';
    msg.textContent = '';
    try {
      const r = await fetch('/api/inquiry', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'That did not go through.');
      msg.className = 'form-msg';
      msg.textContent = `Thanks, ${data.name.trim().split(' ')[0]}! Your inquiry is in. You'll get a reply at ${data.email.trim()} with how we'd approach it.`;
      form.classList.add('sent');
      msg.focus?.();
    } catch (e) {
      msg.textContent = `${e.message} You can also email kovalenkocreatives@gmail.com.`;
      btn.disabled = false;
      btn.textContent = 'Send inquiry';
    }
  });

  document.getElementById('year').textContent = new Date().getFullYear();
})();
