/*
   SCROLL TOP — the round button in the bottom-right corner that takes you
   back to the top of a long page.

   MARKUP — drop this anywhere in the <body> (the arrow is drawn in CSS):

     <button class="scroll-top" type="button" data-scroll-top
             aria-label="Back to top"></button>

   It stays hidden until you have scrolled past data-show-after pixels
   (default 480), then fades in. On click the page scrolls back up, gently
   unless the visitor asked for reduced motion.

     data-show-after   px of scrolling before the button appears  [480]
*/
(function () {
    'use strict';

    var reduceMotion = window.matchMedia &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    function setup(button) {
        var showAfter = parseFloat(button.dataset.showAfter);
        if (isNaN(showAfter)) showAfter = 480;

        var ticking = false;
        var visible = null;

        function sync() {
            var shouldShow = window.pageYOffset > showAfter;
            if (shouldShow === visible) return;
            visible = shouldShow;
            button.classList.toggle('is-visible', shouldShow);
            button.setAttribute('aria-hidden', shouldShow ? 'false' : 'true');
            button.tabIndex = shouldShow ? 0 : -1;
        }

        button.addEventListener('click', function () {
            window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
        });

        window.addEventListener('scroll', function () {
            if (ticking) return;
            ticking = true;
            requestAnimationFrame(function () {
                ticking = false;
                sync();
            });
        }, { passive: true });

        sync();
    }

    function start() {
        document.querySelectorAll('[data-scroll-top]').forEach(setup);
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else start();
})();
