/*
   RUBBER NAV — the site's main navigation, a plain-JS version of
   React Bits' <RubberSegment />.

   The thumb stretches across to the slot you pick, squashes into place,
   then the page transition plays. It can also be dragged or flicked.
   As the thumb moves it blends between each item's colour
   (data-color for the thumb, data-ink for its text).

   Markup (same on every page; mark the current page with aria-current):
     <nav class="rubber-nav" aria-label="Main">
       <a class="rubber-nav__item" href="about.html"
          data-color="#F7DBB8" data-ink="#1C2628" data-transition-to="#F7DBB8">about</a>
       ...
       <div class="rubber-nav__thumb" aria-hidden="true">…copies of the labels…</div>
     </nav>
*/
(function () {
    'use strict';

    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    var STRETCH = 1;        // how far a tap dilates the thumb over both slots (0–1)
    var SQUASH = 3;         // px the trailing edge overshoots before relaxing
    var DILATE = 0.19;      // s, stretch phase
    var HANDOFF = 0.15;     // s, when the landing springs take over
    var NAV_DELAY = 60;     // ms after landing starts before the colour starts spreading
    var DEADZONE = 4, FLICK = 110, MAX_V = 2000, RUBBER = 0.55, GLIDE = 75;

    var clamp = function (v, a, b) { return Math.min(b, Math.max(a, v)); };
    var easeOut = function (t) { return 1 - Math.pow(1 - t, 5); };
    var rubber = function (over, dim) { return (over * dim * RUBBER) / (dim + RUBBER * Math.abs(over)); };
    var project = function (v) {
        var d = 1 - 0.1 * Math.pow(0.05, GLIDE / 100);
        return ((v / 1000) * d) / (1 - d);
    };

    function rgb(hex) {
        var h = hex.replace('#', '');
        if (h.length === 3) h = h.replace(/./g, '$&$&');
        return [0, 2, 4].map(function (i) { return parseInt(h.substr(i, 2), 16); });
    }
    function mixRgb(a, b, t) {
        return 'rgb(' + a.map(function (v, i) { return Math.round(v + (b[i] - v) * t); }).join(',') + ')';
    }

    /* An edge of the thumb, animated by a tween or a spring. */
    function Edge() { this.v = 0; this.vel = 0; this.anim = null; }
    Edge.prototype.jump = function (x) { this.v = x; this.vel = 0; this.anim = null; };
    Edge.prototype.tween = function (to, dur) {
        this.anim = { type: 'tween', from: this.v, to: to, t: 0, dur: dur };
    };
    Edge.prototype.spring = function (to, dur, bounce, velocity, done) {
        if (velocity !== undefined && velocity !== null) this.vel = clamp(velocity, -MAX_V, MAX_V);
        this.anim = { type: 'spring', to: to, w: 6 / dur, z: 1 - bounce, done: done };
    };
    Edge.prototype.step = function (dt) {
        var a = this.anim;
        if (!a) return false;
        if (a.type === 'tween') {
            a.t += dt;
            var p = clamp(a.t / a.dur, 0, 1);
            var next = a.from + (a.to - a.from) * easeOut(p);
            this.vel = (next - this.v) / dt;
            this.v = next;
            if (p >= 1) this.anim = null;
            return true;
        }
        for (var t = 0; t < dt; t += 0.002) {
            var h = Math.min(0.002, dt - t);
            var acc = -a.w * a.w * (this.v - a.to) - 2 * a.z * a.w * this.vel;
            this.vel += acc * h;
            this.v += this.vel * h;
        }
        if (Math.abs(this.v - a.to) < 0.05 && Math.abs(this.vel) < 1) {
            this.v = a.to; this.vel = 0; this.anim = null;
            if (a.done) a.done();
        }
        return true;
    };

    function init(nav) {
        var items = Array.prototype.slice.call(nav.querySelectorAll(':scope > .rubber-nav__item'));
        var thumb = nav.querySelector('.rubber-nav__thumb');
        if (!items.length || !thumb) return;

        var cs = getComputedStyle(nav);
        var inset = parseFloat(cs.getPropertyValue('--rn-inset')) || 4;
        var thumbRadius = Math.max(0, (parseFloat(cs.getPropertyValue('--rn-radius')) || 23) - inset);
        var colors = items.map(function (el) { return rgb(el.dataset.color || '#1C2628'); });
        var inks = items.map(function (el) { return rgb(el.dataset.ink || '#FDFCFC'); });

        var current = Math.max(0, items.findIndex(function (el) { return el.getAttribute('aria-current') === 'page'; }));
        var committed = current;
        var L = new Edge(), R = new Edge();
        var slots = [], width = 0, box = null;
        var raf = 0, last = 0, handoff = 0, gen = 0;
        var drag = null, suppressClick = false, leaving = false;

        function render() {
            thumb.style.clipPath = 'inset(0 ' + Math.max(0, width - R.v).toFixed(2) + 'px 0 ' +
                Math.max(0, L.v).toFixed(2) + 'px round ' + thumbRadius + 'px)';
            if (!slots.length) return;
            // Blend colours by where the thumb's centre sits between slot centres.
            var c = (L.v + R.v) / 2;
            var centers = slots.map(function (s) { return (s.l + s.r) / 2; });
            var i = 0, t = 0;
            if (c <= centers[0]) { i = 0; t = 0; }
            else if (c >= centers[centers.length - 1]) { i = centers.length - 2; t = 1; }
            else {
                while (i < centers.length - 2 && c > centers[i + 1]) i++;
                t = (c - centers[i]) / (centers[i + 1] - centers[i]);
            }
            var j = Math.min(i + 1, centers.length - 1);
            thumb.style.background = mixRgb(colors[i], colors[j], t);
            thumb.style.color = mixRgb(inks[i], inks[j], t);
        }

        function frame(now) {
            var dt = last ? Math.min((now - last) / 1000, 1 / 30) : 1 / 60;
            last = now;
            var moving = L.step(dt) | R.step(dt);
            render();
            if (moving || drag) raf = requestAnimationFrame(frame);
            else { raf = 0; last = 0; }
        }
        function wake() { if (!raf) raf = requestAnimationFrame(frame); }

        function jumpTo(i) {
            var s = slots[i];
            if (!s) return;
            clearTimeout(handoff); gen++;
            L.jump(s.l); R.jump(s.r);
            render();
        }

        function measure() {
            box = nav.getBoundingClientRect();
            width = box.width - inset * 2;
            slots = items.map(function (el) {
                var r = el.getBoundingClientRect();
                return { l: r.left - box.left - inset, r: r.right - box.left - inset };
            });
            if (!L.anim && !R.anim && !drag) jumpTo(committed);
        }

        function land(to, v, flick, withSquash) {
            var b = slots[to];
            if (!b) return;
            var g = ++gen;
            var dir = Math.sign((b.l + b.r) / 2 - (L.v + R.v) / 2) || 1;
            var lead = dir > 0 ? R : L, leadTo = dir > 0 ? b.r : b.l;
            var trail = dir > 0 ? L : R, trailTo = dir > 0 ? b.l : b.r;
            lead.spring(leadTo, flick ? 0.4 : 0.3, flick ? 0.2 : 0, v === null ? lead.vel : v);
            if (!withSquash || SQUASH <= 0) trail.spring(trailTo, 0.3, 0, v === null ? trail.vel : v);
            else trail.spring(trailTo + dir * SQUASH, 0.3, 0, v === null ? trail.vel : v, function () {
                if (gen === g) trail.spring(trailTo, 0.16, 0);
            });
            wake();
        }

        function travel(from, to) {
            var a = slots[from], b = slots[to];
            if (!a || !b) return;
            clearTimeout(handoff); gen++;
            if (reduce) { jumpTo(to); return; }
            L.tween(b.l + (Math.min(a.l, b.l) - b.l) * STRETCH, DILATE);
            R.tween(b.r + (Math.max(a.r, b.r) - b.r) * STRETCH, DILATE);
            wake();
            handoff = setTimeout(function () { land(to, null, false, true); }, HANDOFF * 1000);
        }

        // force: go even when this item is already the current one. Tapping the
        // page you are on reloads it, and a case study — which marks "work" as
        // the current section — can still get back to the work page. There is
        // no thumb to travel in that case, so it leaves straight away.
        function go(i, force) {
            if (leaving || (!force && i === current)) return;
            leaving = true;
            var link = items[i];
            var color = link.dataset.transitionTo;
            setTimeout(function () {
                // Gentle version of the page transition: soft push-in,
                // ease-in-out colour spread that overlaps the thumb settling.
                if (window.PageTransition && color) {
                    window.PageTransition.go(link, color, link.href, { zoom: 0.04, duration: 900, smooth: true });
                }
                else window.location.href = link.href;
            }, reduce ? 0 : (force ? NAV_DELAY : HANDOFF * 1000 + NAV_DELAY));
        }

        function select(i) {
            // Already here: the thumb stays put, but the tap still navigates.
            if (i === committed) { go(i, true); return; }
            var from = committed;
            committed = i;
            travel(from, i);
            go(i);
        }

        /* Taps and keyboard: links are handled here so the thumb can move first. */
        items.forEach(function (el, i) {
            el.addEventListener('click', function (e) {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return; // new tab etc.
                e.preventDefault();
                if (suppressClick) { suppressClick = false; return; }
                select(i);
            });
            el.addEventListener('dragstart', function (e) { e.preventDefault(); });
            el.addEventListener('pointerdown', function () {
                if (!reduce && i !== committed) el.setAttribute('data-pressed', '');
            });
            ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (type) {
                el.addEventListener(type, function () { el.removeAttribute('data-pressed'); });
            });
        });

        /* Dragging / flicking the thumb */
        var localX = function (e) { return e.clientX - box.left - inset; };

        nav.addEventListener('pointerdown', function (e) {
            if (e.button !== 0 || leaving || reduce) return;
            box = nav.getBoundingClientRect();
            var x = localX(e);
            if (x < L.v || x > R.v) return;
            drag = { id: e.pointerId, x0: x, live: false, offset: 0, w: 0, hist: [[e.timeStamp, x]] };
        });

        nav.addEventListener('pointermove', function (e) {
            var d = drag;
            if (!d || e.pointerId !== d.id) return;
            var x = localX(e);
            d.hist.push([e.timeStamp, x]);
            if (d.hist.length > 8) d.hist.shift();
            if (!d.live) {
                if (Math.abs(x - d.x0) < DEADZONE) return;
                d.live = true;
                clearTimeout(handoff); gen++;
                L.anim = null; R.anim = null;
                d.offset = x - L.v;
                d.w = R.v - L.v;
                nav.setAttribute('data-held', '');
                try { nav.setPointerCapture(e.pointerId); } catch (err) {}
            }
            var l = x - d.offset, maxL = width - d.w;
            if (l < 0) { L.v = 0; R.v = d.w - rubber(-l, d.w); }
            else if (l > maxL) { R.v = width; L.v = maxL + rubber(l - maxL, d.w); }
            else { L.v = l; R.v = l + d.w; }
            wake();
        });

        function endDrag(e, cancelled) {
            var d = drag;
            if (!d || e.pointerId !== d.id) return;
            drag = null;
            nav.removeAttribute('data-held');
            if (!d.live) return;
            suppressClick = true;
            setTimeout(function () { suppressClick = false; }, 0);
            if (cancelled) { land(committed, null, false, false); return; }
            var recent = d.hist.filter(function (h) { return e.timeStamp - h[0] <= 100; });
            var v = 0;
            if (recent.length > 1) {
                var a = recent[0], b = recent[recent.length - 1];
                if (b[0] - a[0] >= 8) v = ((b[1] - a[1]) / (b[0] - a[0])) * 1000;
            }
            var flick = Math.abs(v) > FLICK;
            var aim = (L.v + R.v) / 2 + project(v);
            var to = 0;
            slots.forEach(function (s, i) {
                if (Math.abs((s.l + s.r) / 2 - aim) < Math.abs((slots[to].l + slots[to].r) / 2 - aim)) to = i;
            });
            if (flick && to === committed) to = clamp(to + Math.sign(v), 0, items.length - 1);
            committed = to;
            land(to, v, flick, flick);
            go(to);
        }
        nav.addEventListener('pointerup', function (e) { endDrag(e, false); });
        nav.addEventListener('pointercancel', function (e) { endDrag(e, true); });

        /* Arrow keys move between items */
        nav.addEventListener('keydown', function (e) {
            var i = items.indexOf(document.activeElement);
            if (i < 0) return;
            var next = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : null;
            if (next === null) return;
            e.preventDefault();
            items[clamp(next, 0, items.length - 1)].focus();
        });

        measure();
        if (window.ResizeObserver) new ResizeObserver(measure).observe(nav);
        if (document.fonts && document.fonts.ready) document.fonts.ready.then(measure);
        window.addEventListener('pageshow', function (e) {
            if (!e.persisted) return;
            leaving = false; committed = current; measure(); jumpTo(current);
        });
    }

    function start() { document.querySelectorAll('.rubber-nav').forEach(init); }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else start();
})();
