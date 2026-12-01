/*
   BLUR TEXT — plain-JS version of React Bits' <BlurText /> (blur effect,
   words dropping in from the top).

   Add data-blur-text to any text element:
     <h1 data-blur-text data-start="150" data-delay="120">Headline</h1>

   data-start  ms before the first word starts   (default 0)
   data-delay  ms between words                   (default 200)
   For images or boxes, use data-blur-in instead: the whole element blurs
   in as one piece (data-start works the same).

   The text plays once when it scrolls into view. Just edit the words in
   the HTML — the script splits them up for you.
*/
(function () {
    'use strict';

    function split(el) {
        var text = el.textContent.replace(/\s+/g, ' ').trim();
        var start = parseFloat(el.dataset.start) || 0;
        var delay = el.dataset.delay !== undefined ? parseFloat(el.dataset.delay) : 200;

        el.textContent = '';
        el.classList.add('blur-text');

        // Screen readers get the sentence once, not word by word.
        var sr = document.createElement('span');
        sr.className = 'blur-text__sr';
        sr.textContent = text;
        el.appendChild(sr);

        text.split(' ').forEach(function (word, i) {
            if (i) el.appendChild(document.createTextNode(' '));
            var span = document.createElement('span');
            span.className = 'blur-text__word';
            span.setAttribute('aria-hidden', 'true');
            span.style.setProperty('--d', (start + i * delay) + 'ms');
            span.textContent = word;
            el.appendChild(span);
        });
    }

    function start() {
        var els = Array.prototype.slice.call(document.querySelectorAll('[data-blur-text], [data-blur-in]'));
        els.forEach(function (el) {
            if (el.hasAttribute('data-blur-text')) return split(el);
            el.classList.add('blur-in');
            el.style.setProperty('--d', (parseFloat(el.dataset.start) || 0) + 'ms');
        });
        if (!('IntersectionObserver' in window)) {
            els.forEach(function (el) { el.classList.add('is-in'); });
            return;
        }
        var observer = new IntersectionObserver(function (entries) {
            entries.forEach(function (entry) {
                if (!entry.isIntersecting) return;
                entry.target.classList.add('is-in');
                observer.unobserve(entry.target);
            });
        }, { threshold: 0.1 });
        els.forEach(function (el) { observer.observe(el); });
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else start();
})();
