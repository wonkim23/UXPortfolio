/*
   PLAY PAGE — cards dealt from the Play nav button into a grid.

   Each card is a single link that presses into its coloured block on
   hover; that part is pure CSS (see .play-card__link in style.css), so
   this file only deals the cards in on load.

   Markup lives in contact.html. A card carries its project's colours as
   --accent / --accent-ink / --accent-deep, its eyebrow and title, and a
   corner of the work in .play-card__peek. Copy a .play-card block to add
   one — the grid grows and scrolls.
*/
(function () {
    'use strict';

    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    /* ---------- Deal ---------- */
    var DEAL_START = 250;     // ms after load, once the page has faded in
    var DEAL_STAGGER = 75;    // ms between cards
    var DEAL_DURATION = 750;  // ms for each card's flight

    function initDeal(grid) {
        var cards = Array.prototype.slice.call(grid.querySelectorAll('.play-card'));
        if (reduce || !cards.length) return;

        // Deal from the Play button in the nav (or the top centre if missing).
        var source = document.querySelector('.rubber-nav__item[aria-current="page"]');
        var sr = source ? source.getBoundingClientRect()
                        : { left: window.innerWidth / 2, top: 0, width: 0, height: 0 };
        var sx = sr.left + sr.width / 2;
        var sy = sr.top + sr.height / 2;

        cards.forEach(function (card, i) {
            var r = card.getBoundingClientRect();
            var dx = sx - (r.left + r.width / 2);
            var dy = sy - (r.top + r.height / 2);
            var spin = (i % 2 ? 1 : -1) * (14 + (i * 7) % 12);
            card.style.transition = 'none';
            card.style.opacity = '0';
            card.style.transform = 'translate(' + dx.toFixed(1) + 'px, ' + dy.toFixed(1) +
                'px) scale(0.12) rotate(' + spin + 'deg)';
        });

        // Next frame, let them fly to where they belong.
        requestAnimationFrame(function () {
            requestAnimationFrame(function () {
                cards.forEach(function (card, i) {
                    var delay = DEAL_START + i * DEAL_STAGGER;
                    card.style.transition = 'transform ' + DEAL_DURATION + 'ms cubic-bezier(0.22, 1, 0.36, 1) ' +
                        delay + 'ms, opacity 240ms ease ' + delay + 'ms';
                    card.style.opacity = '1';
                    card.style.transform = 'none';
                    setTimeout(function () { card.style.transition = ''; }, delay + DEAL_DURATION + 50);
                });
            });
        });
    }

    function start() {
        document.querySelectorAll('.play-grid').forEach(initDeal);
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else start();
})();
