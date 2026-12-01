/*
   Zoom-and-fill page transition, adapted from the React Bits
   <ScrollExpand /> technique (a rounded clip-path frame that eases open
   to full bleed while the content zooms) — but driven by a click instead
   of scroll.

   Leaving: click a link with data-transition-color (the homepage words,
   and the nav's Home button). The page
   zooms toward the word while a panel in that color grows out of the
   word's rounded frame until it fills the screen, then the browser
   navigates.

   data-transition-origin="<selector>" grows the colour from a child of
   the link rather than the link itself — for links that stretch wider
   than the word you actually click.

   Arriving (any page that loads this script in <head>): the page starts
   covered in the same color, which fades away to reveal it.
*/
(function () {
    'use strict';

    var KEY = 'pageTransitionColor';
    // How big the colour starts, as a share of the clicked block's radius.
    // 1 = the block's own size, 0 = a point. Small values read as the colour
    // welling up out of the block rather than the block itself swelling.
    var START_RADIUS = 0.08;
    var root = document.documentElement;
    var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    function clamp(v, a, b) {
        return v < a ? a : v > b ? b : v;
    }

    function smoothstep(edge0, edge1, x) {
        var t = clamp((x - edge0) / (edge1 - edge0 || 1e-6), 0, 1);
        return t * t * (3 - 2 * t);
    }

    function storage(fn) {
        try {
            return fn(window.sessionStorage);
        } catch (e) {
            return null;
        }
    }

    /* ---------- Arriving ---------- */

    var arriveColor = storage(function (s) {
        var c = s.getItem(KEY);
        s.removeItem(KEY);
        return c;
    });

    if (arriveColor && !reduceMotion) {
        root.style.setProperty('--arrive-color', arriveColor);
        root.classList.add('page-arriving');

        var reveal = function () {
            requestAnimationFrame(function () {
                requestAnimationFrame(function () {
                    root.classList.add('page-arrived');
                    setTimeout(function () {
                        root.classList.remove('page-arriving', 'page-arrived');
                    }, 800);
                });
            });
        };
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', reveal);
        } else {
            reveal();
        }
    }

    /* ---------- Leaving ---------- */

    var busy = false;

    var easeInOut = function (t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };

    // opts (optional): { zoom, duration, smooth }
    //   zoom      how much the page pushes in (homepage words: 2.2 = 3.2x)
    //   duration  ms for the colour to fill the screen
    //   smooth    use a gentler ease-in-out curve and a quick soft fade-in
    function play(link, color, href, opts) {
        opts = opts || {};
        busy = true;

        // A link can nominate a child to grow from, with
        // data-transition-origin="<selector>". Needed when the link is a
        // full-width row: its own centre sits in the gap beside the word,
        // so the colour would well up out of empty space.
        var originSel = link.dataset.transitionOrigin;
        var originEl = originSel ? link.querySelector(originSel) : null;
        var rect = (originEl || link).getBoundingClientRect();
        var vw = window.innerWidth;
        var vh = window.innerHeight;
        var cx = rect.left + rect.width / 2;
        var cy = rect.top + rect.height / 2;

        // Start frame: the clicked word's box, so the colour grows from the
        // centre of the word. (Optional data-transition-shape = "x y width
        // height radius" in the magnifier SVG's 906 × 832 viewBox overrides it.)
        var box = { top: rect.top - 6, right: rect.right + 6, bottom: rect.bottom + 6, left: rect.left - 6 };
        var shape = (link.dataset.transitionShape || '').split(/\s+/).map(Number);
        var art = link.parentElement && link.parentElement.querySelector('.magnifier-image');
        if (shape.length === 5 && !shape.some(isNaN) && art) {
            var artRect = art.getBoundingClientRect();
            var k = artRect.width / 906;
            box = {
                left: artRect.left + shape[0] * k,
                top: artRect.top + shape[1] * k,
                right: artRect.left + (shape[0] + shape[2]) * k,
                bottom: artRect.top + (shape[1] + shape[3]) * k
            };
        }
        // Grow as a circle: starts as a small dot at the centre of the block,
        // ends big enough to reach the farthest corner of the screen.
        var ox = (box.left + box.right) / 2;
        var oy = (box.top + box.bottom) / 2;
        var r0 = Math.min(box.right - box.left, box.bottom - box.top) / 2 * START_RADIUS;
        var r1 = Math.max(
            Math.hypot(ox, oy),
            Math.hypot(vw - ox, oy),
            Math.hypot(ox, vh - oy),
            Math.hypot(vw - ox, vh - oy)
        );

        var panel = document.createElement('div');
        panel.className = 'page-transition-panel';
        panel.style.background = color;
        // On <html>, not <body>: the zoom below puts a transform on the page,
        // and a transformed element becomes the containing block for its
        // position: fixed children. Inside <body> the panel's clip-path
        // circle would be measured from the top of the document instead of
        // the top of the window, so on a long page scrolled down the colour
        // would grow far above the screen and never be seen.
        root.appendChild(panel);
        root.classList.add('page-leaving');

        // Zoom the page toward the word.
        var page = link.closest('.hero') || document.body;
        var pageRect = page.getBoundingClientRect();
        page.style.transformOrigin = (cx - pageRect.left) + 'px ' + (cy - pageRect.top) + 'px';
        page.style.willChange = 'transform';

        var zoomBy = opts.zoom !== undefined ? opts.zoom : 2.2;
        var duration = opts.duration || 760;
        var t0 = performance.now();

        function frame(now) {
            var p = clamp((now - t0) / duration, 0, 1);

            // Page zoom runs the whole time; the color frame opens a beat later.
            var zoom = opts.smooth ? easeInOut(p) : smoothstep(0, 1, p);
            page.style.transform = 'scale(' + (1 + zoomBy * zoom) + ')';

            // The block grows out to full bleed, fading in over the glass
            // so it reads as the block itself swelling up.
            var e = opts.smooth ? easeInOut(p) : smoothstep(0.05, 1, p);
            var radius = r0 + (r1 - r0) * e;
            panel.style.clipPath =
                'circle(' + radius.toFixed(1) + 'px at ' + ox.toFixed(1) + 'px ' + oy.toFixed(1) + 'px)';
            panel.style.opacity = String(opts.smooth ? smoothstep(0, 0.18, p) : smoothstep(0, 0.3, p));

            if (p < 1) {
                requestAnimationFrame(frame);
            } else {
                storage(function (s) { s.setItem(KEY, color); });
                window.location.href = href;
            }
        }

        requestAnimationFrame(frame);
    }

    // Lets other scripts (the rubber nav) start the transition themselves.
    window.PageTransition = {
        go: function (link, color, href, opts) {
            if (busy) return;
            if (reduceMotion) { window.location.href = href; return; }
            play(link, color, href, opts);
        }
    };

    document.addEventListener('click', function (event) {
        var link = event.target.closest && event.target.closest('a[data-transition-color]');
        if (!link || busy) return;
        if (event.defaultPrevented || event.button !== 0 ||
            event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        if (reduceMotion) return;

        event.preventDefault();
        play(link, link.dataset.transitionColor, link.href);
    });

    // Coming back with the Back button can restore the zoomed page from
    // cache, so put it back to normal.
    window.addEventListener('pageshow', function (event) {
        if (!event.persisted) return;
        busy = false;
        root.classList.remove('page-leaving');
        document.querySelectorAll('.page-transition-panel').forEach(function (el) { el.remove(); });
        document.querySelectorAll('.hero, body').forEach(function (el) {
            el.style.transform = '';
            el.style.transformOrigin = '';
            el.style.willChange = '';
        });
    });
})();
