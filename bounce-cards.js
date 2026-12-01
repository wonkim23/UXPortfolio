/*
   BounceCards — vanilla JS port of the React Bits <BounceCards /> component.

   Usage: a container with class "bounce-cards" whose direct children have
   class "bounce-cards__card". Options come from data attributes on the
   container (all optional):

     data-card-size="260"        card width/height in px
     data-spread="170"           horizontal distance between cards in px
     data-rotation="8"           largest tilt in degrees
     data-arc="0"                drop outer cards by this many px
     data-push-distance="140"    how far other cards slide away on hover
     data-hover-scale="1.06"     scale of the hovered card
     data-bounciness="0.6"       overshoot on pop-in, 0–1
     data-animation-delay="0.3"  seconds before the first card pops in
     data-animation-stagger="0.08" seconds between cards popping in
     data-enable-hover="true"    spread cards apart on hover

   Layout shrinks proportionally when the container is narrower than the
   space the fan needs.
*/
(function () {
    'use strict';

    var PATTERN = [1, 0.5, -0.3, -1, 0.2, 0.75, -0.6, 0.35, -0.85, 0.1];

    function clamp(value, min, max) {
        return Math.min(max, Math.max(min, value));
    }

    function num(el, name, fallback) {
        var raw = el.dataset[name];
        var value = raw === undefined ? NaN : Number(raw);
        return isNaN(value) ? fallback : value;
    }

    function init(root) {
        var cards = Array.prototype.slice.call(root.querySelectorAll(':scope > .bounce-cards__card'));
        if (!cards.length) return;

        var base = {
            cardSize: Math.max(10, num(root, 'cardSize', 200)),
            spread: num(root, 'spread', 85),
            rotation: num(root, 'rotation', 10),
            arc: num(root, 'arc', 0),
            pushDistance: num(root, 'pushDistance', 160),
            hoverScale: clamp(num(root, 'hoverScale', 1.06), 0.5, 2),
            bounciness: clamp(num(root, 'bounciness', 0.6), 0, 1),
            delay: Math.max(0, num(root, 'animationDelay', 0.5)),
            stagger: Math.max(0, num(root, 'animationStagger', 0.06)),
            enableHover: root.dataset.enableHover !== 'false'
        };

        var settings = {};
        var count = cards.length;
        var middle = (count - 1) / 2;
        var reach = Math.max(1, middle);

        // Declared before layout() because layout() clears them when it
        // switches into the stacked phone layout, and it runs once on the
        // way in, before the animation would otherwise set them up.
        var reduce = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)').matches : false;
        var bodies = [];
        var state = { hovered: -1, time: 0, layer: -1 };
        var raf = 0;
        var last = performance.now();

        // A fan needs width to read. A phone has none, so the three cards
        // end up overlapping and clipped. Below this the fan is switched
        // off and the cards fall back to normal flow, stacked one per row
        // by .bounce-cards--stacked in the stylesheet.
        var narrow = window.matchMedia ? window.matchMedia('(max-width: 768px)') : null;
        function stacked() { return !!(narrow && narrow.matches); }

        // Recompute sizes and slots so the fan fits the container width.
        function layout() {
            if (stacked()) {
                root.classList.remove('bounce-cards--ready');
                root.classList.add('bounce-cards--stacked');
                // Hand every inline value the fan set back to the stylesheet.
                root.style.height = '';
                root.style.removeProperty('--bounce-cards-size');
                root.style.removeProperty('--bounce-cards-scale');
                cards.forEach(function (el) {
                    el.style.transform = '';
                    el.style.zIndex = '';
                    el.removeAttribute('data-active');
                });
                bodies = [];
                state.hovered = -1;
                state.layer = -1;
                settings.slots = null;
                return;
            }
            root.classList.remove('bounce-cards--stacked');
            root.classList.add('bounce-cards--ready');
            var hoverWidth = base.spread * (count - 1) + base.cardSize * base.hoverScale + base.pushDistance;
            var available = root.clientWidth || hoverWidth;
            var k = Math.min(1, available / hoverWidth);

            // Also fit the height of the area the cards sit in.
            var parent = root.parentElement;
            if (parent) {
                var cs = getComputedStyle(parent);
                var room = parent.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
                var needed = base.cardSize * base.hoverScale + Math.abs(base.arc);
                if (room > 60) k = Math.min(k, (room - 60) / needed);
            }

            settings.cardSize = base.cardSize * k;
            settings.pushDistance = base.pushDistance * k;
            settings.slots = cards.map(function (_, i) {
                var offset = i - middle;
                return {
                    x: offset * base.spread * k,
                    y: base.arc * k * Math.pow(offset / reach, 2),
                    rotate: base.rotation * PATTERN[i % PATTERN.length]
                };
            });

            root.style.setProperty('--bounce-cards-size', settings.cardSize + 'px');
            root.style.setProperty('--bounce-cards-scale', k);
            root.style.height = Math.ceil(settings.cardSize * base.hoverScale + Math.abs(base.arc * k) + 60) + 'px';
        }

        layout();

        function body(i) {
            if (!bodies[i]) {
                var slot = settings.slots[i];
                bodies[i] = {
                    x: slot.x, y: slot.y, rotate: slot.rotate,
                    scale: reduce ? 1 : 0,
                    vx: 0, vy: 0, vr: 0, vs: 0,
                    born: state.time
                };
            }
            return bodies[i];
        }

        function step(value, velocity, target, stiffness, damping, dt) {
            var next = velocity + ((target - value) * stiffness - velocity * damping) * dt;
            return [value + next * dt, next];
        }

        function frame(now) {
            raf = 0;
            if (stacked()) return;
            var dt = Math.min(1 / 30, Math.max(1 / 240, (now - last) / 1000));
            last = now;
            state.time += dt;

            var hovered = base.enableHover ? state.hovered : -1;
            var popStiffness = 170;
            var popDamping = 2 * (1 - 0.85 * base.bounciness) * Math.sqrt(popStiffness);
            var moveStiffness = 210;
            var moveDamping = 2 * (reduce ? 1 : 0.72) * Math.sqrt(moveStiffness);
            var substeps = Math.ceil(dt / (1 / 240));
            var h = dt / substeps;
            var moving = 0;

            for (var i = 0; i < count; i++) {
                var el = cards[i];
                var card = body(i);
                var slot = settings.slots[i];
                var appeared = reduce || state.time - card.born >= base.delay + i * base.stagger;
                var targetX = slot.x;
                var targetY = slot.y;
                var targetRotate = slot.rotate;
                var targetScale = appeared ? 1 : 0;

                if (hovered >= 0 && appeared) {
                    if (i === hovered) {
                        targetY = slot.y - settings.cardSize * 0.04;
                        targetRotate = 0;
                        targetScale = base.hoverScale;
                    } else {
                        targetX = slot.x + Math.sign(i - hovered) * settings.pushDistance;
                    }
                }

                for (var s = 0; s < substeps; s++) {
                    var r;
                    r = step(card.x, card.vx, targetX, moveStiffness, moveDamping, h); card.x = r[0]; card.vx = r[1];
                    r = step(card.y, card.vy, targetY, moveStiffness, moveDamping, h); card.y = r[0]; card.vy = r[1];
                    r = step(card.rotate, card.vr, targetRotate, moveStiffness, moveDamping, h); card.rotate = r[0]; card.vr = r[1];
                    if (reduce) {
                        card.scale = targetScale;
                        card.vs = 0;
                    } else {
                        r = step(card.scale, card.vs, targetScale, popStiffness, popDamping, h); card.scale = r[0]; card.vs = r[1];
                    }
                }

                moving +=
                    Math.abs(card.vx) + Math.abs(card.vy) + Math.abs(card.vr) +
                    Math.abs(card.vs) * 100 +
                    Math.abs(targetX - card.x) + Math.abs(targetY - card.y) +
                    Math.abs(targetRotate - card.rotate) +
                    Math.abs(targetScale - card.scale) * 100 +
                    (appeared ? 0 : 1);

                el.style.transform =
                    'translate(-50%, -50%) translate3d(' + card.x.toFixed(2) + 'px, ' + card.y.toFixed(2) + 'px, 0) ' +
                    'rotate(' + card.rotate.toFixed(3) + 'deg) scale(' + Math.max(0, card.scale).toFixed(4) + ')';
            }

            if (state.layer !== hovered) {
                state.layer = hovered;
                cards.forEach(function (el, i) {
                    el.style.zIndex = i === hovered ? String(count + 1) : String(i + 1);
                    el.toggleAttribute('data-active', i === hovered);
                });
            }

            if (moving > 0.02) raf = requestAnimationFrame(frame);
        }

        function wake() {
            if (raf || stacked()) return;
            last = performance.now();
            raf = requestAnimationFrame(frame);
        }

        // Choose the card nearest the pointer by its resting slot, so cards
        // sliding around don't make the hover flicker.
        function pick(event) {
            if (stacked() || !settings.slots) return -1;
            var rect = root.getBoundingClientRect();
            var px = event.clientX - rect.left - rect.width / 2;
            var py = event.clientY - rect.top - rect.height / 2;
            var best = -1;
            var distance = Infinity;
            settings.slots.forEach(function (slot, i) {
                var gap = Math.abs(px - slot.x);
                if (gap < distance) {
                    distance = gap;
                    best = i;
                }
            });
            if (best < 0) return -1;
            var half = settings.cardSize / 2;
            if (Math.abs(py - settings.slots[best].y) > half + 12 || distance > half + 12) return -1;
            if (state.hovered >= 0 && state.hovered !== best) {
                var current = settings.slots[state.hovered];
                if (current && Math.abs(px - current.x) - distance < 6) return state.hovered;
            }
            return best;
        }

        root.addEventListener('pointermove', function (event) {
            var next = pick(event);
            if (next !== state.hovered) {
                state.hovered = next;
                wake();
            }
        });
        root.addEventListener('pointerleave', function () {
            if (state.hovered !== -1) {
                state.hovered = -1;
                wake();
            }
        });
        root.addEventListener('focusin', function (event) {
            var index = cards.indexOf(event.target);
            if (index >= 0) {
                state.hovered = index;
                wake();
            }
        });
        root.addEventListener('focusout', function () {
            state.hovered = -1;
            wake();
        });
        // A little squash on press, like the original's click bounce.
        root.addEventListener('pointerdown', function (event) {
            var index = pick(event);
            if (index >= 0 && bodies[index] && !reduce) bodies[index].vs -= 2.2;
            if (index !== state.hovered) state.hovered = index;
            wake();
        });

        if (window.ResizeObserver) {
            var ro = new ResizeObserver(function () {
                layout();
                wake();
            });
            ro.observe(root);
            if (root.parentElement) ro.observe(root.parentElement);
        } else {
            window.addEventListener('resize', function () {
                layout();
                wake();
            });
        }

        if (narrow) {
            var onBreak = function () { layout(); wake(); };
            if (narrow.addEventListener) narrow.addEventListener('change', onBreak);
            else if (narrow.addListener) narrow.addListener(onBreak);
        }

        wake();
    }

    function start() {
        document.querySelectorAll('.bounce-cards').forEach(init);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', start);
    } else {
        start();
    }
})();
