/*
   CIRCULAR CAROUSEL — plain-JS version of React Bits' <CircularCarousel />.

   A ring of photos you can drift, drag, throw and click. Each image is a
   card bent around the ring; the camera leans toward the pointer and the
   cards fade into the page colour as they turn away.

   Usage (see about.html):
     <div class="circular-carousel" data-preset="cylinder" data-captions="true">
         <img src="assets/photo.jpg" alt="Description"
              data-title="Shown under the ring" data-subtitle="Smaller line">
     </div>

   The <img> children are read once, then replaced by the generated ring.
   One card per image — nothing repeats.

   Options (all optional, as data- attributes on the container):
     preset ("cylinder" | "orbit" | "wheel" | "panorama"), intro
     ("assemble" | "rise" | "spin" | "none"), card-width, aspect-ratio,
     gap, curve, tilt, perspective, autoplay ("drift" | "step" | "off"),
     speed, interval, direction ("left" | "right"), draggable, momentum,
     snap, pause-on-hover, focus-on-click, parallax, stretch, depth-fade,
     fade-color, inner-shade, corner-radius, captions

   Plus narrow-card-width and narrow-gap, used instead of card-width and
   gap when the container starts out under narrow-below (default 700px).

   Fires "carousel:change" (detail.index) when a new card reaches the
   front and "carousel:select" (detail.index) when one is clicked.

   Honours prefers-reduced-motion: no intro, no drift, no lean — the ring
   is built and sits still, and drag still works.
*/
(function () {
    'use strict';

    var TILES = 8;
    var OVERLAP = 2.5;
    var DRAG_THRESHOLD = 5;
    var SPRING = 118;
    var SETTLE_SPEED = 9;
    var CAPTION_SPACE = 76;
    var TO_RAD = Math.PI / 180;
    var INTRO_LENGTH = { assemble: 1500, rise: 1400, spin: 1800, none: 0 };

    /* Each preset is a camera and a ring shape. "window" limits how much of
       the ring the fit measurement looks at, for shapes that mask their edges. */
    var PRESETS = {
        cylinder: { axis: 'y', tilt: -5, perspective: 2500, curve: 1, spread: 1, inward: false, billboard: false, backfaces: true, window: 0 },
        orbit: { axis: 'y', tilt: -16, perspective: 1500, curve: 0, spread: 1.45, inward: false, billboard: true, backfaces: false, window: 0 },
        wheel: { axis: 'x', tilt: 0, perspective: 1800, curve: 0, spread: 1, inward: false, billboard: false, backfaces: true, window: 1.7 },
        panorama: { axis: 'y', tilt: 0, perspective: 0, curve: 1, spread: 1, inward: true, billboard: false, backfaces: false, window: 0 }
    };

    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    var clamp = function (v, lo, hi) { return Math.min(hi, Math.max(lo, v)); };
    var wrap = function (d) { return ((((d + 180) % 360) + 360) % 360) - 180; };
    var easeOut = function (t) { return 1 - Math.pow(1 - t, 4); };
    var easeOutQuint = function (t) { return 1 - Math.pow(1 - t, 5); };

    function rotX(p, deg) {
        var r = deg * TO_RAD, c = Math.cos(r), s = Math.sin(r);
        return [p[0], p[1] * c - p[2] * s, p[1] * s + p[2] * c];
    }

    function rotY(p, deg) {
        var r = deg * TO_RAD, c = Math.cos(r), s = Math.sin(r);
        return [p[0] * c + p[2] * s, p[1], -p[0] * s + p[2] * c];
    }

    /* ---------- Options ---------- */

    function attr(el, name) {
        var v = el.getAttribute('data-' + name);
        return v === null || v === '' ? null : v;
    }

    function num(el, name, fallback) {
        var v = attr(el, name);
        if (v === null) return fallback;
        var n = parseFloat(v);
        return isNaN(n) ? fallback : n;
    }

    function bool(el, name, fallback) {
        var v = attr(el, name);
        if (v === null) return fallback;
        return v !== 'false' && v !== '0' && v !== 'off';
    }

    function str(el, name, fallback) {
        var v = attr(el, name);
        return v === null ? fallback : v;
    }

    /* ---------- Reading the markup ---------- */

    function readItems(el) {
        return Array.prototype.map.call(el.querySelectorAll('img'), function (img) {
            return {
                src: img.getAttribute('src') || '',
                alt: img.getAttribute('alt') || '',
                title: img.getAttribute('data-title') || '',
                subtitle: img.getAttribute('data-subtitle') || ''
            };
        });
    }

    /* ---------- Build ---------- */

    function CircularCarousel(root) {
        var items = readItems(root);
        if (!items.length) return;

        var shape = PRESETS[str(root, 'preset', 'cylinder')] ? str(root, 'preset', 'cylinder') : 'cylinder';
        var layout = PRESETS[shape];
        var axis = layout.axis;

        var introName = str(root, 'intro', 'rise');
        if (!(introName in INTRO_LENGTH)) introName = 'rise';

        /* The ring scales to fit its container, so a wide ring on a phone
           would shrink every card. Narrow screens may name their own size.
           Read once at startup — a ring built wide stays wide. */
        var narrow = root.clientWidth > 0 && root.clientWidth < num(root, 'narrow-below', 700);

        function sized(name, fallback) {
            if (narrow) {
                var n = num(root, 'narrow-' + name, NaN);
                if (!isNaN(n)) return n;
            }
            return num(root, name, fallback);
        }

        var cardW = Math.max(40, sized('card-width', 220));
        var cardH = cardW / clamp(num(root, 'aspect-ratio', 1), 0.2, 5);
        var gap = sized('gap', 25);
        var curve = layout.billboard ? 0 : clamp(num(root, 'curve', layout.curve), 0, 1);
        var tilt = num(root, 'tilt', layout.tilt);
        var count = items.length;
        var step = 360 / count;
        var along = axis === 'x' ? cardH : cardW;

        /* Ring radius: the chord that fits the cards edge to edge, bent
           toward the arc length as the cards curve to follow the ring. */
        var pitch = (along + gap) * layout.spread;
        var chord = pitch / (2 * Math.sin(Math.PI / Math.max(count, 3)));
        var arc = (Math.max(count, 3) * pitch) / (2 * Math.PI);
        var radius = Math.max(chord + (arc - chord) * curve, along * 0.6);

        var s = {
            count: count,
            step: step,
            radius: radius,
            layout: layout,
            axis: axis,
            tilt: tilt,
            perspective: layout.inward ? radius : num(root, 'perspective', layout.perspective),
            cardW: cardW,
            cardH: cardH,
            along: along,
            intro: reduce ? 'none' : introName,
            autoplay: reduce ? 'off' : str(root, 'autoplay', 'drift'),
            speed: num(root, 'speed', 14),
            interval: Math.max(0.5, num(root, 'interval', 3)),
            draggable: bool(root, 'draggable', true),
            momentum: clamp(num(root, 'momentum', 0.6), 0, 1),
            snap: bool(root, 'snap', true),
            pauseOnHover: bool(root, 'pause-on-hover', true),
            focusOnClick: bool(root, 'focus-on-click', true),
            parallax: reduce ? 0 : clamp(num(root, 'parallax', 0.3), 0, 1),
            stretch: reduce ? 0 : clamp(num(root, 'stretch', 0.5), 0, 1),
            depthFade: clamp(num(root, 'depth-fade', 0.55), 0, 1),
            captions: bool(root, 'captions', false)
        };

        /* Slices of one card, each turned a little further around the ring,
           so a flat image reads as a bent panel. */
        var tiles = (function () {
            var total = curve > 0.001 ? TILES : 1;
            var length = along / total;
            var bend = curve > 0.001 ? radius / curve : 0;
            var out = [];
            for (var i = 0; i < total; i++) {
                var start = i * length - (i > 0 ? OVERLAP / 2 : 0);
                var end = (i + 1) * length + (i < total - 1 ? OVERLAP / 2 : 0);
                var center = (start + end) / 2 - along / 2;
                var alpha = bend ? center / bend : 0;
                var shift = bend ? bend * Math.sin(alpha) : center;
                var sink = bend ? bend * (1 - Math.cos(alpha)) : 0;
                var depth = layout.inward ? sink : -sink;
                var turn = ((layout.inward ? -alpha : alpha) * 180) / Math.PI;
                var move = axis === 'x'
                    ? 'translate3d(0px, ' + shift + 'px, ' + depth + 'px) rotateX(' + (-turn) + 'deg)'
                    : 'translate3d(' + shift + 'px, 0px, ' + depth + 'px) rotateY(' + turn + 'deg)';
                out.push({ index: i, total: total, start: start, end: end, size: end - start, move: move });
            }
            return out;
        })();

        /* ---------- DOM ---------- */

        root.innerHTML = '';
        root.setAttribute('role', 'region');
        root.setAttribute('aria-roledescription', 'carousel');
        if (!root.getAttribute('aria-label')) root.setAttribute('aria-label', 'Image carousel');
        root.tabIndex = 0;
        root.setAttribute('data-axis', axis);
        root.setAttribute('data-shape', shape);
        if (s.draggable) root.setAttribute('data-draggable', '');
        root.style.setProperty('--cc-fade', str(root, 'fade-color', '#000000'));
        root.style.setProperty('--cc-radius', Math.max(0, num(root, 'corner-radius', 12)) + 'px');
        root.style.setProperty('--cc-inner', (1 - clamp(num(root, 'inner-shade', 0.6), 0, 1)).toFixed(3));

        function div(cls, parent) {
            var el = document.createElement('div');
            if (cls) el.className = cls;
            if (parent) parent.appendChild(el);
            return el;
        }

        var view = div('circular-carousel__view', root);
        var stage = div('circular-carousel__stage', view);
        var camera = div('circular-carousel__camera', stage);
        var ring = div('circular-carousel__ring', camera);

        function makeTile(item, tile, back) {
            var strip = back ? tile.total - 1 - tile.index : tile.index;
            var first = strip === 0;
            var last = strip === tile.total - 1;
            var r = 'var(--cc-radius)';
            var z = '0px';
            var frameRadius = axis === 'x'
                ? [first ? r : z, first ? r : z, last ? r : z, last ? r : z].join(' ')
                : [first ? r : z, last ? r : z, last ? r : z, first ? r : z].join(' ');
            var offset = back ? along - tile.end : tile.start;
            var size = tile.size;
            var flip = axis === 'x' ? ' rotateX(180deg)' : ' rotateY(180deg)';

            var el = div('circular-carousel__tile');
            el.setAttribute('aria-hidden', 'true');
            if (axis === 'x') {
                el.style.left = (-cardW / 2) + 'px';
                el.style.top = (-size / 2) + 'px';
                el.style.width = cardW + 'px';
                el.style.height = size + 'px';
            } else {
                el.style.left = (-size / 2) + 'px';
                el.style.top = (-cardH / 2) + 'px';
                el.style.width = size + 'px';
                el.style.height = cardH + 'px';
            }
            el.style.transform = tile.move + (back ? flip : '');

            var frame = div('circular-carousel__frame', el);
            frame.style.height = (axis === 'x' ? size : cardH) + 'px';
            frame.style.borderRadius = frameRadius;

            var img = document.createElement('img');
            img.className = 'circular-carousel__photo';
            img.src = item.src;
            img.alt = '';
            img.draggable = false;
            img.decoding = 'async';
            if (axis === 'x') {
                img.style.left = '0px';
                img.style.top = (-offset) + 'px';
            } else {
                img.style.left = (-offset) + 'px';
                img.style.top = '0px';
            }
            img.style.width = cardW + 'px';
            img.style.height = cardH + 'px';
            frame.appendChild(img);

            if (back) div('circular-carousel__inner', frame);
            div('circular-carousel__shade', frame);
            return el;
        }

        var cards = items.map(function (item, index) {
            var card = div('circular-carousel__card', ring);
            card.setAttribute('data-cc-index', String(index));
            card.setAttribute('role', 'group');
            card.setAttribute('aria-roledescription', 'slide');
            card.setAttribute('aria-label',
                (item.title || item.alt || 'Image ' + (index + 1)) + ', ' + (index + 1) + ' of ' + count);
            tiles.forEach(function (tile) { card.appendChild(makeTile(item, tile, false)); });
            if (layout.backfaces) tiles.forEach(function (tile) { card.appendChild(makeTile(item, tile, true)); });
            return card;
        });

        /* ---------- Caption ---------- */

        var caption = null, capTitle = null, capSub = null, capDigits = [];

        if (s.captions) {
            caption = div('circular-carousel__caption', root);
            caption.setAttribute('aria-hidden', 'true');

            capTitle = document.createElement('span');
            capTitle.className = 'circular-carousel__title';
            caption.appendChild(capTitle);

            var countEl = document.createElement('span');
            countEl.className = 'circular-carousel__count';
            var digits = document.createElement('span');
            digits.className = 'circular-carousel__digits';
            for (var d = 0; d < 2; d++) {
                var slot = document.createElement('span');
                slot.className = 'circular-carousel__digit';
                var reel = document.createElement('span');
                reel.className = 'circular-carousel__reel';
                for (var n = 0; n < 10; n++) {
                    var cell = document.createElement('span');
                    cell.textContent = String(n);
                    reel.appendChild(cell);
                }
                slot.appendChild(reel);
                digits.appendChild(slot);
                capDigits.push(reel);
            }
            countEl.appendChild(digits);
            var slash = document.createElement('span');
            slash.className = 'circular-carousel__slash';
            slash.textContent = '/';
            countEl.appendChild(slash);
            var total = document.createElement('span');
            total.textContent = String(count).padStart ? String(count).padStart(2, '0') : ('0' + count).slice(-2);
            countEl.appendChild(total);
            caption.appendChild(countEl);
        }

        var live = div('circular-carousel__live', root);
        live.setAttribute('aria-live', 'polite');
        live.setAttribute('aria-atomic', 'true');

        function pad2(n) { return ('0' + n).slice(-2); }

        function showCaption(index) {
            var item = items[index] || items[0];
            if (!item) return;
            live.textContent = (item.title || item.alt || 'Image ' + (index + 1)) + ', ' + (index + 1) + ' of ' + count;
            if (!caption) return;

            capTitle.textContent = item.title || item.alt || '';
            if (item.subtitle) {
                capSub = document.createElement('span');
                capSub.className = 'circular-carousel__subtitle';
                capSub.textContent = item.subtitle;
                capTitle.appendChild(capSub);
            }
            /* restart the title's slide-up */
            capTitle.style.animation = 'none';
            void capTitle.offsetWidth;
            capTitle.style.animation = '';

            var text = pad2(index + 1);
            capDigits[0].style.transform = 'translateY(' + (-Number(text[0]) * 10) + '%)';
            capDigits[1].style.transform = 'translateY(' + (-Number(text[1]) * 10) + '%)';
        }

        /* ---------- State ---------- */

        var dragSign = layout.inward ? -1 : 1;
        var directionSign = (str(root, 'direction', 'left') === 'right' ? 1 : -1) * dragSign;

        var state = {
            angle: 0, velocity: 0, target: null, dir: directionSign,
            press: null, drag: false, hover: false,
            pointer: { inside: false, x: 0, y: 0 },
            yaw: 0, pitch: 0,
            intro: null, introDone: false,
            holdUntil: 0, stepAt: 0, suppressClick: false, wheelTimer: 0,
            fit: 1, shift: 0, drop: 0, last: 0
        };

        var active = -1;
        var ready = false;
        var raf = 0;
        var visible = true;

        function nearest(angle) { return Math.round(angle / s.step) * s.step; }

        /* ---------- Fit ---------- */

        /* Project the ring's corners through the camera to find the box it
           really covers on screen, then scale the stage so it fits. */
        function measure() {
            var rect = root.getBoundingClientRect();
            if (!rect.width || !rect.height) return;
            var room = s.captions ? CAPTION_SPACE : 0;
            var width = rect.width * 0.94;
            var height = (rect.height - room) * 0.92;
            var P = s.perspective;
            var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;

            if (s.layout.inward) {
                minX = -width / 2; maxX = width / 2;
                minY = -s.cardH / 2; maxY = s.cardH / 2;
            } else {
                var corners = [
                    [-s.cardW / 2, -s.cardH / 2], [s.cardW / 2, -s.cardH / 2],
                    [-s.cardW / 2, s.cardH / 2], [s.cardW / 2, s.cardH / 2]
                ];
                var limit = s.layout.window ? s.layout.window * s.step : 180;
                for (var a = -limit; a <= limit; a += limit / 24) {
                    for (var i = 0; i < corners.length; i++) {
                        var cx = corners[i][0], cy = corners[i][1], p;
                        if (s.axis === 'x') {
                            p = rotY(rotX([cx, cy, s.radius], -a), s.tilt);
                        } else if (s.layout.billboard) {
                            var c = rotY([0, 0, s.radius], a);
                            p = rotX([c[0] + cx, cy, c[2]], s.tilt);
                        } else {
                            p = rotX(rotY([cx, cy, s.radius], a), s.tilt);
                        }
                        p = [p[0], p[1], p[2] - s.radius];
                        if (p[2] >= P * 0.95) continue;
                        var k = P / (P - p[2]);
                        minX = Math.min(minX, p[0] * k);
                        maxX = Math.max(maxX, p[0] * k);
                        minY = Math.min(minY, p[1] * k);
                        maxY = Math.max(maxY, p[1] * k);
                    }
                }
            }

            var spanX = Math.max(maxX - minX, 1);
            var spanY = Math.max(maxY - minY, 1);
            var fit = Math.min(1, width / spanX, height / spanY);
            state.fit = fit;
            state.shift = -((minY + maxY) / 2) * fit - room / 2;
            state.drop = s.axis === 'x'
                ? (rect.width / fit) * 0.55 + s.cardW
                : (rect.height / fit) * 0.55 + s.cardH;
            stage.style.perspective = P + 'px';
            stage.style.transform = 'translate3d(0, ' + state.shift + 'px, 0) scale(' + fit + ')';
        }

        /* ---------- Intro ---------- */

        function introCard(elapsed, landing) {
            if (!state.intro) return { radius: 1, lift: 0 };
            var type = state.intro.type;
            var reach = Math.abs(wrap(landing + state.angle));
            if (type === 'assemble') {
                var pa = easeOut(clamp((elapsed - (reach / 180) * 420) / 1080, 0, 1));
                return { radius: 1 + 0.6 * (1 - pa), lift: 0 };
            }
            if (type === 'rise') {
                var pr = easeOutQuint(clamp((elapsed - (reach / 180) * 480) / 900, 0, 1));
                return { radius: 1, lift: (1 - pr) * state.drop };
            }
            if (type === 'spin') {
                var ps = easeOut(clamp(elapsed / INTRO_LENGTH.spin, 0, 1));
                return { radius: 1 + 0.28 * (1 - ps), lift: 0 };
            }
            return { radius: 1, lift: 0 };
        }

        /* ---------- Motion ---------- */

        function advance(dt, now) {
            if (!state.introDone && ready) {
                if (!state.intro) {
                    if (s.intro === 'none') state.introDone = true;
                    else state.intro = { type: s.intro, start: now };
                }
                if (state.intro && now - state.intro.start >= INTRO_LENGTH[state.intro.type]) {
                    state.intro = null;
                    state.introDone = true;
                }
            }

            var paused = (s.pauseOnHover && state.hover) || state.drag || now < state.holdUntil;
            var cruise = s.autoplay === 'drift' && !paused && !state.intro ? s.speed * state.dir : 0;
            var busy = Boolean(state.intro) || state.drag;

            if (state.drag || state.intro) {
                state.velocity = state.drag ? state.velocity : 0;
            } else if (state.target !== null) {
                var remaining = dt;
                var damping = 2 * Math.sqrt(SPRING);
                while (remaining > 0) {
                    var h = Math.min(remaining, 1 / 240);
                    var accel = SPRING * (state.target - state.angle) - damping * state.velocity;
                    state.velocity += accel * h;
                    state.angle += state.velocity * h;
                    remaining -= h;
                }
                if (Math.abs(state.target - state.angle) < 0.004 && Math.abs(state.velocity) < 0.03) {
                    state.angle = state.target;
                    state.velocity = 0;
                    state.target = null;
                }
                busy = true;
            } else {
                var tau = 0.18 + s.momentum * 1.5;
                state.velocity += (cruise - state.velocity) * (1 - Math.exp(-dt / tau));
                state.angle += state.velocity * dt;
                if (cruise === 0 && s.snap && Math.abs(state.velocity) < SETTLE_SPEED) {
                    state.target = nearest(state.angle);
                }
                busy = busy || cruise !== 0 || Math.abs(state.velocity) > 0.01 || state.target !== null;
            }

            if (s.autoplay === 'step' && !paused && !state.intro && state.introDone) {
                if (!state.stepAt) state.stepAt = now + s.interval * 1000;
                if (now >= state.stepAt) {
                    state.target = (state.target === null ? nearest(state.angle) : state.target) + s.step * state.dir;
                    state.stepAt = now + s.interval * 1000;
                }
                busy = true;
            } else {
                state.stepAt = 0;
            }

            if (now < state.holdUntil) busy = true;

            var ease = 1 - Math.exp(-dt / 0.35);
            var aimYaw = state.pointer.inside ? state.pointer.x * s.parallax * 9 : 0;
            var aimPitch = state.pointer.inside ? -state.pointer.y * s.parallax * 6 : 0;
            state.yaw += (aimYaw - state.yaw) * ease;
            state.pitch += (aimPitch - state.pitch) * ease;
            if (Math.abs(aimYaw - state.yaw) > 0.01 || Math.abs(aimPitch - state.pitch) > 0.01) busy = true;

            return busy;
        }

        function render(now) {
            var elapsed = state.intro ? now - state.intro.start : 0;
            var swell = 1 + s.stretch * 0.12 * Math.min(1, Math.abs(state.velocity) / 420);
            var spinOffset = 0;
            if (state.intro && state.intro.type === 'spin') {
                spinOffset = -300 * state.dir * (1 - easeOut(clamp(elapsed / INTRO_LENGTH.spin, 0, 1)));
            } else if (state.intro && state.intro.type === 'assemble') {
                spinOffset = -32 * state.dir * (1 - easeOut(clamp(elapsed / INTRO_LENGTH.assemble, 0, 1)));
            }
            var angle = state.angle + spinOffset;
            var R = s.radius * swell;

            if (s.axis === 'x') {
                camera.style.transform = 'translate3d(0, 0, ' + (-R) + 'px) rotateY(' + (s.tilt + state.yaw) + 'deg) rotateX(' + state.pitch + 'deg)';
                ring.style.transform = 'rotateX(' + (-angle) + 'deg)';
            } else if (s.layout.inward) {
                camera.style.transform = 'translate3d(0, 0, ' + (s.perspective - 1) + 'px) rotateX(' + (s.tilt + state.pitch) + 'deg) rotateY(' + state.yaw + 'deg)';
                ring.style.transform = 'rotateY(' + angle + 'deg)';
            } else {
                camera.style.transform = 'translate3d(0, 0, ' + (-R) + 'px) rotateX(' + (s.tilt + state.pitch) + 'deg) rotateY(' + state.yaw + 'deg)';
                ring.style.transform = 'rotateY(' + angle + 'deg)';
            }

            for (var index = 0; index < s.count; index++) {
                var card = cards[index];
                if (!card) continue;
                var base = index * s.step;
                var mod = introCard(elapsed, base);
                var r = R * mod.radius;
                var transform;
                if (s.axis === 'x') {
                    transform = 'rotateX(' + (-base) + 'deg) translateZ(' + r + 'px)';
                } else if (s.layout.inward) {
                    transform = 'rotateY(' + base + 'deg) translateZ(' + (-r) + 'px)';
                } else {
                    transform = 'rotateY(' + base + 'deg) translateZ(' + r + 'px)';
                    if (s.layout.billboard) transform += ' rotateY(' + (-(base + angle)) + 'deg)';
                }
                if (mod.lift) transform += s.axis === 'x' ? ' translateX(' + mod.lift + 'px)' : ' translateY(' + mod.lift + 'px)';
                card.style.transform = transform;

                var world = wrap(base + angle);
                var facing = Math.cos(world * TO_RAD);
                if (s.layout.inward) card.style.visibility = Math.abs(world) > 86 ? 'hidden' : '';
                card.style.setProperty('--cc-depth', (s.depthFade * Math.pow((1 - facing) / 2, 1.25)).toFixed(3));
            }

            var at = ((Math.round(-state.angle / s.step) % s.count) + s.count) % s.count || 0;
            if (at !== active) {
                active = at;
                showCaption(at);
                root.dispatchEvent(new CustomEvent('carousel:change', { detail: { index: at, item: items[at] } }));
            }
        }

        function frame(now) {
            raf = 0;
            var dt = state.last ? Math.min((now - state.last) / 1000, 0.05) : 1 / 60;
            state.last = now;
            var busy = advance(dt, now);
            render(now);
            if (busy && visible && !document.hidden) raf = requestAnimationFrame(frame);
            else state.last = 0;
        }

        function wake() {
            if (!raf && visible && !document.hidden) raf = requestAnimationFrame(frame);
        }

        /* ---------- Steering ---------- */

        function focusIndex(index) {
            var target = -index * s.step;
            target += 360 * Math.round((state.angle - target) / 360);
            state.target = target;
            state.holdUntil = performance.now() + 2800;
            wake();
        }

        function stepBy(delta) {
            var base = state.target === null ? Math.round(state.angle / s.step) * s.step : state.target;
            state.target = base - delta * s.step * (s.layout.inward ? -1 : 1);
            state.holdUntil = performance.now() + 2800;
            wake();
        }

        function updatePointer(e) {
            var rect = root.getBoundingClientRect();
            state.pointer.x = clamp(((e.clientX - rect.left) / rect.width) * 2 - 1, -1, 1);
            state.pointer.y = clamp(((e.clientY - rect.top) / rect.height) * 2 - 1, -1, 1);
        }

        root.addEventListener('pointerdown', function (e) {
            state.suppressClick = false;
            if (!s.draggable || e.button !== 0) return;
            state.press = {
                id: e.pointerId, x: e.clientX, y: e.clientY,
                angle: state.angle, moved: false, origin: 0,
                samples: [{ time: performance.now(), angle: state.angle }]
            };
        });

        root.addEventListener('pointermove', function (e) {
            if (e.pointerType === 'mouse') {
                state.pointer.inside = true;
                updatePointer(e);
            }
            var press = state.press;
            if (!press || press.id !== e.pointerId) { wake(); return; }

            var delta = s.axis === 'x' ? e.clientY - press.y : e.clientX - press.x;
            var cross = s.axis === 'x' ? e.clientX - press.x : e.clientY - press.y;
            if (!press.moved) {
                if (Math.abs(delta) < DRAG_THRESHOLD) return;
                /* a mostly-vertical swipe on a horizontal ring is a page scroll */
                if (Math.abs(cross) > Math.abs(delta) * 1.2 && e.pointerType !== 'mouse') {
                    state.press = null;
                    return;
                }
                press.moved = true;
                press.origin = delta;
                state.drag = true;
                state.target = null;
                state.velocity = 0;
                root.setAttribute('data-dragging', '');
                try { root.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
            }
            var perPixel = 180 / (Math.PI * s.radius * state.fit);
            state.angle = press.angle + (delta - press.origin) * perPixel * (s.layout.inward ? -1 : 1);
            var now = performance.now();
            press.samples.push({ time: now, angle: state.angle });
            while (press.samples.length > 2 && now - press.samples[0].time > 110) press.samples.shift();
            wake();
        });

        function release(e) {
            var press = state.press;
            if (!press || press.id !== e.pointerId) return;
            state.press = null;
            if (!press.moved) return;
            state.drag = false;
            root.removeAttribute('data-dragging');
            state.suppressClick = true;

            var first = press.samples[0];
            var last = press.samples[press.samples.length - 1];
            var span = (last.time - first.time) / 1000;
            var velocity = span > 0.008 ? clamp((last.angle - first.angle) / span, -1400, 1400) : 0;
            state.velocity = velocity;
            if (Math.abs(velocity) > 60) state.dir = Math.sign(velocity);
            var coasting = s.autoplay === 'drift' && !(s.pauseOnHover && state.hover && e.pointerType === 'mouse');
            if (s.snap && !coasting) {
                var tau = 0.18 + s.momentum * 1.5;
                state.target = Math.round((state.angle + velocity * tau * 0.55) / s.step) * s.step;
            }
            wake();
        }

        root.addEventListener('pointerup', release);
        root.addEventListener('pointercancel', release);

        root.addEventListener('pointerenter', function (e) {
            if (e.pointerType !== 'mouse') return;
            state.hover = true;
            wake();
        });

        root.addEventListener('pointerleave', function (e) {
            if (e.pointerType === 'mouse') {
                state.hover = false;
                state.pointer.inside = false;
            }
            wake();
        });

        root.addEventListener('click', function (e) {
            if (state.suppressClick) { state.suppressClick = false; return; }
            var card = e.target.closest ? e.target.closest('[data-cc-index]') : null;
            if (!card) return;
            var index = Number(card.getAttribute('data-cc-index'));
            if (s.focusOnClick) focusIndex(index);
            root.dispatchEvent(new CustomEvent('carousel:select', { detail: { index: index, item: items[index] } }));
        });

        root.addEventListener('keydown', function (e) {
            var forward = axis === 'x' ? 'ArrowDown' : 'ArrowRight';
            var backward = axis === 'x' ? 'ArrowUp' : 'ArrowLeft';
            if (e.key === forward) stepBy(1);
            else if (e.key === backward) stepBy(-1);
            else if (e.key === 'Home') focusIndex(0);
            else if (e.key === 'End') focusIndex(count - 1);
            else if (e.key === 'Enter' || e.key === ' ') {
                root.dispatchEvent(new CustomEvent('carousel:select', { detail: { index: active, item: items[active] } }));
            } else return;
            e.preventDefault();
        });

        root.addEventListener('wheel', function (e) {
            if (!s.draggable) return;
            /* only sideways scrolling turns the ring; vertical stays page scroll */
            var delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : 0;
            if (!delta) return;
            e.preventDefault();
            var perPixel = 180 / (Math.PI * s.radius * state.fit);
            var sign = s.layout.inward ? -1 : 1;
            state.target = null;
            state.angle -= delta * perPixel * sign;
            state.velocity = -delta * perPixel * sign * 30;
            state.holdUntil = performance.now() + 1600;
            clearTimeout(state.wheelTimer);
            state.wheelTimer = setTimeout(function () {
                if (s.snap) state.target = nearest(state.angle + state.velocity * 0.12);
                wake();
            }, 140);
            wake();
        }, { passive: false });

        document.addEventListener('visibilitychange', function () {
            if (document.hidden) {
                cancelAnimationFrame(raf);
                raf = 0;
                state.last = 0;
            } else wake();
        });

        if (window.ResizeObserver) {
            new ResizeObserver(function () { measure(); wake(); }).observe(root);
        } else {
            window.addEventListener('resize', function () { measure(); wake(); });
        }

        if (window.IntersectionObserver) {
            new IntersectionObserver(function (entries) {
                visible = entries[0].isIntersecting;
                if (visible) { maybeStart(); wake(); }
                else { cancelAnimationFrame(raf); raf = 0; state.last = 0; }
            }).observe(root);
        }

        measure();
        render(performance.now());
        wake();

        /* Hold the intro until the photos are decoded, so cards don't rise
           in empty. Start anyway if something is slow to load. */
        var sources = items.slice(0, 16).map(function (item) { return item.src; });
        var pending = sources.length;
        var loaded = false;
        var started = false;

        /* The ring also waits until it is on screen, so the entrance plays
           where someone can see it rather than above the fold they scroll to. */
        function maybeStart() {
            if (started || !loaded || !visible) return;
            started = true;
            ready = true;
            root.setAttribute('data-ready', '');
            state.introDone = false;
            state.intro = null;
            wake();
        }

        function loadedAll() {
            loaded = true;
            maybeStart();
        }

        sources.forEach(function (src) {
            var image = new Image();
            image.decoding = 'async';
            var done = function () { if (--pending <= 0) loadedAll(); };
            image.onload = function () {
                if (image.decode) image.decode().then(done, done);
                else done();
            };
            image.onerror = done;
            image.src = src;
        });
        if (!sources.length) loadedAll();
        setTimeout(loadedAll, 2400);
    }

    function init() {
        Array.prototype.forEach.call(
            document.querySelectorAll('.circular-carousel'),
            function (el) {
                if (el.getAttribute('data-cc-ready')) return;
                el.setAttribute('data-cc-ready', '1');
                CircularCarousel(el);
            }
        );
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
