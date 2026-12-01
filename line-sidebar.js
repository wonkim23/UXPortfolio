/*
   LINE SIDEBAR — plain-JS version of React Bits' <LineSidebar />: a list of
   section links where each label slides sideways and warms to the accent
   color as the cursor comes near it, with marker lines that stretch along.

   On top of the original it also works as a case-study rail: clicking an
   item scrolls to that section, and the item for the section you are
   reading stays lit (scroll spy).

   MARKUP — one <li> per section, each holding a link to a section id:

     <nav class="line-sidebar" data-line-sidebar aria-label="Sections">
         <ul class="line-sidebar__list">
             <li class="line-sidebar__item"><a href="#overview">Overview</a></li>
             <li class="line-sidebar__item"><a href="#research">Research</a></li>
         </ul>
     </nav>

   The script fills in the numbers and marker lines, so to add a section
   just copy an <li> and point it at the new section's id.

   OPTIONS — data attributes on the <nav> (defaults in brackets):

     data-accent-color      color items shift toward near the cursor  [#F28329]
     data-text-color        resting label color                       [#6E8084]
     data-marker-color      resting marker line color                 [#C3D0D1]
     data-show-index        "false" hides the 01, 02, 03 numbers      [true]
     data-show-marker       "false" hides the marker lines            [true]
     data-proximity-radius  px of cursor distance that still pulls    [120]
     data-max-shift         px the label slides at full proximity     [18]
     data-falloff           linear | smooth | sharp                   [smooth]
     data-marker-length     px length of a marker line                [46]
     data-marker-gap        px between labels and markers             [0]
     data-tick-scale        in-between tick length, as a fraction     [0.5]
     data-scale-tick        "false" keeps the ticks a fixed length    [true]
     data-item-gap          px between items                          [20]
     data-font-size         rem label size                            [1.05]
     data-smoothing         ms the proximity response takes           [120]
     data-default-active    index lit on load, "none" for none        [0]
     data-scroll-offset     px of breathing room above a section      [110]
*/
(function () {
    'use strict';

    var FALLOFF_CURVES = {
        linear: function (p) { return p; },
        smooth: function (p) { return p * p * (3 - 2 * p); },
        sharp: function (p) { return p * p * p; }
    };

    var reduceMotion = window.matchMedia &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    function number(nav, key, fallback) {
        var value = parseFloat(nav.dataset[key]);
        return isNaN(value) ? fallback : value;
    }

    function boolean(nav, key, fallback) {
        var value = nav.dataset[key];
        if (value === undefined) return fallback;
        return value !== 'false' && value !== '0';
    }

    function setup(nav) {
        var list = nav.querySelector('.line-sidebar__list');
        if (!list) return;

        var items = Array.prototype.slice.call(list.querySelectorAll('.line-sidebar__item'));
        if (!items.length) return;

        var opts = {
            accentColor: nav.dataset.accentColor || '#F28329',
            textColor: nav.dataset.textColor || '#6E8084',
            markerColor: nav.dataset.markerColor || '#C3D0D1',
            showIndex: boolean(nav, 'showIndex', true),
            showMarker: boolean(nav, 'showMarker', true),
            proximityRadius: number(nav, 'proximityRadius', 120),
            maxShift: number(nav, 'maxShift', 18),
            falloff: nav.dataset.falloff || 'smooth',
            markerLength: number(nav, 'markerLength', 46),
            markerGap: number(nav, 'markerGap', 0),
            tickScale: number(nav, 'tickScale', 0.5),
            scaleTick: boolean(nav, 'scaleTick', true),
            itemGap: number(nav, 'itemGap', 20),
            fontSize: number(nav, 'fontSize', 1.05),
            smoothing: number(nav, 'smoothing', 120),
            scrollOffset: number(nav, 'scrollOffset', 110)
        };

        var defaultActive = nav.dataset.defaultActive === undefined
            ? 0
            : parseInt(nav.dataset.defaultActive, 10);
        if (isNaN(defaultActive)) defaultActive = null;

        /* ---------- Style hooks ---------- */

        nav.style.setProperty('--accent-color', opts.accentColor);
        nav.style.setProperty('--text-color', opts.textColor);
        nav.style.setProperty('--marker-color', opts.markerColor);
        nav.style.setProperty('--marker-length', opts.markerLength + 'px');
        nav.style.setProperty('--marker-gap', opts.markerGap + 'px');
        nav.style.setProperty('--tick-scale', String(opts.tickScale));
        nav.style.setProperty('--max-shift', opts.maxShift + 'px');
        nav.style.setProperty('--item-gap', opts.itemGap + 'px');
        nav.style.setProperty('--font-size', opts.fontSize + 'rem');
        nav.style.setProperty('--smoothing', opts.smoothing + 'ms');
        if (opts.showMarker) nav.classList.add('line-sidebar--markers');
        if (opts.scaleTick) nav.classList.add('line-sidebar--scale-tick');
        nav.classList.add('line-sidebar--ready');

        /* ---------- Build each item ---------- */

        var links = [];
        var sections = [];

        items.forEach(function (item, index) {
            var link = item.querySelector('a');
            if (!link) return;

            var text = link.textContent.replace(/\s+/g, ' ').trim();
            link.textContent = '';
            link.classList.add('line-sidebar__link');

            if (opts.showMarker) {
                var marker = document.createElement('span');
                marker.className = 'line-sidebar__marker';
                marker.setAttribute('aria-hidden', 'true');
                link.appendChild(marker);
            }

            var label = document.createElement('span');
            label.className = 'line-sidebar__label';

            if (opts.showIndex) {
                var ordinal = document.createElement('span');
                ordinal.className = 'line-sidebar__index';
                ordinal.setAttribute('aria-hidden', 'true');
                ordinal.textContent = String(index + 1).padStart(2, '0');
                label.appendChild(ordinal);
            }

            var copy = document.createElement('span');
            copy.className = 'line-sidebar__text';
            copy.textContent = text;
            label.appendChild(copy);
            link.appendChild(label);

            links.push(link);
            var id = (link.getAttribute('href') || '').replace(/^.*#/, '');
            sections.push(id ? document.getElementById(id) : null);
        });

        if (!links.length) return;

        /* ---------- One rAF loop eases every item's --effect ----------
           Frame-rate independent exponential smoothing, so color, shift and
           scale all move together instead of staggering CSS transitions. */

        var targets = items.map(function () { return 0; });
        var current = items.map(function () { return 0; });
        var activeIndex = defaultActive;
        var raf = null;
        var last = 0;

        function runFrame(now) {
            var dt = Math.min((now - last) / 1000, 0.05);
            last = now;
            var tau = Math.max(opts.smoothing, 1) / 1000;
            var k = 1 - Math.exp(-dt / tau);
            var moving = false;

            for (var i = 0; i < items.length; i++) {
                var target = Math.max(targets[i] || 0, activeIndex === i ? 1 : 0);
                var cur = current[i] || 0;
                var next = cur + (target - cur) * k;
                var settled = Math.abs(target - next) < 0.0015;
                var value = settled ? target : next;
                current[i] = value;
                items[i].style.setProperty('--effect', value.toFixed(4));
                if (!settled) moving = true;
            }

            raf = moving ? requestAnimationFrame(runFrame) : null;
        }

        function startLoop() {
            if (reduceMotion) {
                for (var i = 0; i < items.length; i++) {
                    var value = Math.max(targets[i] || 0, activeIndex === i ? 1 : 0);
                    current[i] = value;
                    items[i].style.setProperty('--effect', value.toFixed(4));
                }
                return;
            }
            if (raf != null) cancelAnimationFrame(raf);
            last = performance.now();
            raf = requestAnimationFrame(runFrame);
        }

        function setActive(index) {
            if (index === activeIndex) return;
            activeIndex = index;
            items.forEach(function (item, i) {
                if (i === index) item.setAttribute('aria-current', 'true');
                else item.removeAttribute('aria-current');
            });
            startLoop();
        }

        /* ---------- Cursor proximity ---------- */

        if (!reduceMotion) {
            list.addEventListener('pointermove', function (event) {
                var rect = list.getBoundingClientRect();
                var pointerY = event.clientY - rect.top;
                var ease = FALLOFF_CURVES[opts.falloff] || FALLOFF_CURVES.linear;

                for (var i = 0; i < items.length; i++) {
                    var el = items[i];
                    var center = el.offsetTop + el.offsetHeight / 2;
                    var distance = Math.abs(pointerY - center);
                    targets[i] = ease(Math.max(0, 1 - distance / opts.proximityRadius));
                }
                startLoop();
            });

            list.addEventListener('pointerleave', function () {
                targets = targets.map(function () { return 0; });
                startLoop();
            });
        }

        /* Keyboard users get the same highlight when an item takes focus. */
        list.addEventListener('focusin', function (event) {
            var index = links.indexOf(event.target.closest('.line-sidebar__link'));
            if (index < 0) return;
            targets[index] = 1;
            startLoop();
        });

        list.addEventListener('focusout', function () {
            targets = targets.map(function () { return 0; });
            startLoop();
        });

        /* ---------- Click scrolls to the section ---------- */

        links.forEach(function (link, index) {
            link.addEventListener('click', function (event) {
                var section = sections[index];
                if (!section) return;
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;

                event.preventDefault();
                setActive(index);

                // Hold the clicked item lit while the page glides there, so
                // the highlight does not flicker through every section on
                // the way down.
                spyLockUntil = performance.now() + 1200;

                var top = section.getBoundingClientRect().top + window.pageYOffset - opts.scrollOffset;
                window.scrollTo({
                    top: Math.max(top, 0),
                    behavior: reduceMotion ? 'auto' : 'smooth'
                });

                // Keep the URL shareable without letting the browser jump.
                if (window.history && window.history.replaceState) {
                    window.history.replaceState(null, '', link.getAttribute('href'));
                }
            });
        });

        /* ---------- Scroll spy ---------- */

        var spyLockUntil = 0;
        var ticking = false;

        function syncToScroll() {
            if (performance.now() < spyLockUntil) return;

            var probe = window.pageYOffset + opts.scrollOffset + 24;
            var atBottom = window.innerHeight + window.pageYOffset >=
                document.documentElement.scrollHeight - 4;
            var found = activeIndex;

            if (atBottom) {
                for (var last = sections.length - 1; last >= 0; last--) {
                    if (sections[last]) { found = last; break; }
                }
            } else {
                for (var i = 0; i < sections.length; i++) {
                    var section = sections[i];
                    if (!section) continue;
                    if (section.getBoundingClientRect().top + window.pageYOffset <= probe) found = i;
                }
            }

            setActive(found);
        }

        // Scrolling by hand hands control straight back to the scroll spy.
        function releaseSpy() { spyLockUntil = 0; }
        window.addEventListener('wheel', releaseSpy, { passive: true });
        window.addEventListener('touchstart', releaseSpy, { passive: true });
        window.addEventListener('keydown', releaseSpy);

        window.addEventListener('scroll', function () {
            if (ticking) return;
            ticking = true;
            requestAnimationFrame(function () {
                ticking = false;
                syncToScroll();
            });
        }, { passive: true });

        window.addEventListener('resize', syncToScroll, { passive: true });

        // If the page opened on a #section link, light that item up.
        if (window.location.hash) {
            var hash = window.location.hash.slice(1);
            for (var h = 0; h < sections.length; h++) {
                if (sections[h] && sections[h].id === hash) { activeIndex = h; break; }
            }
        }

        items.forEach(function (item, i) {
            if (i === activeIndex) item.setAttribute('aria-current', 'true');
        });

        syncToScroll();
        startLoop();
    }

    function start() {
        document.querySelectorAll('[data-line-sidebar]').forEach(setup);
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else start();
})();
