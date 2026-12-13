// Small touches of motion for the public site: sections ease in as they come
// into view, the scope panel's bars fill, the project count ticks up and the
// service cards light up where the pointer is. Nothing here is needed to read
// the page; with reduced motion, or without JavaScript, it all simply shows.
(function () {
  if (!('IntersectionObserver' in window)) return;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  document.documentElement.classList.add('motion');

  var groups = [
    ['.hero-grid > div:first-child > *', 0.08],
    ['.panel', 0],
    ['.stats > div', 0.07],
    ['.sec-head', 0],
    ['.svc', 0.08],
    ['.step', 0.12],
    ['.company > div, .toolkit', 0.1],
    ['.contact-grid > *', 0.1]
  ];
  var seen = new IntersectionObserver(function (entries) {
    entries.forEach(function (e) {
      if (!e.isIntersecting) return;
      e.target.classList.add('in');
      seen.unobserve(e.target);
      if (e.target.querySelector && e.target.querySelector('#total-projects')) countUp(e.target.querySelector('#total-projects'));
    });
  }, { threshold: 0.15, rootMargin: '0px 0px -40px 0px' });
  groups.forEach(function (g) {
    document.querySelectorAll(g[0]).forEach(function (node, i) {
      node.classList.add('reveal');
      node.style.setProperty('--d', (i * g[1]).toFixed(2) + 's');
      seen.observe(node);
    });
  });
  // Project cards are drawn by app.js; ease them in as they arrive.
  var grid = document.getElementById('work-grid');
  if (grid) {
    var watch = function () {
      grid.querySelectorAll('.proj:not(.reveal)').forEach(function (node, i) {
        node.classList.add('reveal');
        node.style.setProperty('--d', ((i % 3) * 0.08).toFixed(2) + 's');
        seen.observe(node);
      });
    };
    watch();
    new MutationObserver(watch).observe(grid, { childList: true });
  }
  // The scope panel's bars fill one after another.
  document.querySelectorAll('.checks b').forEach(function (b, i) { b.style.setProperty('--d', (0.3 + i * 0.18).toFixed(2) + 's'); });

  function countUp(node) {
    var target = parseInt(node.textContent, 10);
    if (!target) return;
    var start = performance.now(), dur = 1100;
    (function tick(now) {
      var t = Math.min(1, (now - start) / dur);
      node.textContent = String(Math.round(target * (1 - Math.pow(1 - t, 3))));
      if (t < 1) requestAnimationFrame(tick);
    })(start);
  }

  // Service cards: the glow follows the pointer.
  document.querySelectorAll('.svc').forEach(function (card) {
    card.addEventListener('pointermove', function (ev) {
      var r = card.getBoundingClientRect();
      card.style.setProperty('--mx', ((ev.clientX - r.left) / r.width * 100).toFixed(1) + '%');
      card.style.setProperty('--my', ((ev.clientY - r.top) / r.height * 100).toFixed(1) + '%');
    });
  });
})();
