/*
   CIRCULAR GALLERY — plain-JS version of React Bits' <CircularGallery />.

   Usage (see about.html):
     <div class="circular-gallery" data-bend="3" data-text-color="#29434A">
         <img src="assets/photo.jpg" alt="..." data-title="Title" data-description="Shown when opened">
         <img alt="" data-title="Photo 2">   <!-- no src = placeholder card -->
     </div>

   Options (all optional, as data- attributes on the container):
     bend, text-color, border-radius, font, scroll-speed, scroll-ease,
     item-size, item-aspect, gap, wave, fade-edges, shadow, grayscale,
     show-titles, snap, auto-scroll, open-on-click, intro

   Note: WebGL can't read images opened straight from disk (file://).
   Preview with a local server (e.g. VS Code "Live Server") to see real photos.
*/
(function () {
    'use strict';

    var SEGMENTS_X = 32;
    var SEGMENTS_Y = 24;
    var INTRO_SECONDS = 1.4;
    var WORLD_HEIGHT = 16.57;
    var STEPS = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
    var PLACEHOLDER_COLORS = [
        ['#F3F4F4', '#E5E8E8'],
        ['#F1F2F2', '#E1E5E5']
    ];

    var VERTEX = [
        '#version 300 es',
        'in vec2 aPosition;',
        'uniform vec2 uResolution;',
        'uniform vec2 uCenter;',
        'uniform vec2 uSize;',
        'uniform float uAngle;',
        'uniform float uPad;',
        'uniform float uWave;',
        'uniform float uWaveTime;',
        'uniform float uFocal;',
        'out vec2 vLocal;',
        'void main() {',
        '  vec2 local = aPosition * (uSize + 2.0 * uPad);',
        '  vec2 unit = local / max(uSize, vec2(1.0));',
        '  float z = uWave * (sin(unit.x * 4.0 + uWaveTime) + cos(unit.y * 2.0 + uWaveTime)) * 0.5;',
        '  float depth = uFocal / max(uFocal - z, 1.0);',
        '  float c = cos(uAngle);',
        '  float s = sin(uAngle);',
        '  vec2 turned = vec2(c * local.x - s * local.y, s * local.x + c * local.y);',
        '  vLocal = local;',
        '  gl_Position = vec4((uCenter + turned * depth) / (uResolution * 0.5), 0.0, 1.0);',
        '}'
    ].join('\n');

    var FRAGMENT = [
        '#version 300 es',
        'precision highp float;',
        'uniform sampler2D uTexture;',
        'uniform vec2 uResolution;',
        'uniform vec2 uSize;',
        'uniform float uRadius;',
        'uniform float uImageAspect;',
        'uniform float uReady;',
        'uniform vec3 uPlaceholder;',
        'uniform float uGray;',
        'uniform float uDim;',
        'uniform float uAlpha;',
        'uniform float uRing;',
        'uniform vec3 uRingColor;',
        'uniform float uRingWidth;',
        'uniform float uRingGap;',
        'uniform float uFade;',
        'uniform float uShadow;',
        'uniform float uBlur;',
        'uniform vec2 uShadowOffset;',
        'in vec2 vLocal;',
        'out vec4 outColor;',
        'float roundBox(vec2 p, vec2 b, float r) {',
        '  vec2 q = abs(p) - b + r;',
        '  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;',
        '}',
        'float smoother(float x) {',
        '  x = clamp(x, 0.0, 1.0);',
        '  return x * x * x * (x * (x * 6.0 - 15.0) + 10.0);',
        '}',
        'float edgeFade() {',
        '  if (uFade <= 0.0) return 1.0;',
        '  float u = gl_FragCoord.x / uResolution.x;',
        '  return smoother(u / uFade) * smoother((1.0 - u) / uFade);',
        '}',
        'void main() {',
        '  vec2 extent = uSize * 0.5;',
        '  if (uShadow > 0.0) {',
        '    float d = roundBox(vLocal - uShadowOffset, extent, uRadius);',
        '    float a = uShadow * (1.0 - smoothstep(-uBlur, uBlur, d)) * uAlpha * edgeFade();',
        '    outColor = vec4(0.0, 0.0, 0.0, a);',
        '    return;',
        '  }',
        '  float d = roundBox(vLocal, extent, uRadius);',
        '  float pixel = max(length(vec2(dFdx(d), dFdy(d))), 1e-4);',
        '  float cover = clamp(0.5 - d / pixel, 0.0, 1.0);',
        '  vec2 uv = vLocal / uSize + 0.5;',
        '  float aspect = uSize.x / uSize.y;',
        '  vec2 crop = aspect > uImageAspect ? vec2(1.0, uImageAspect / aspect) : vec2(aspect / uImageAspect, 1.0);',
        '  vec3 image = texture(uTexture, (uv - 0.5) * crop + 0.5).rgb;',
        '  vec3 color = mix(uPlaceholder, image, uReady);',
        '  float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));',
        '  color = mix(color, vec3(luma), uGray) * (1.0 - uDim);',
        '  float body = cover * mix(0.08, 1.0, uReady);',
        '  float band = abs(d - uRingGap - uRingWidth * 0.5) - uRingWidth * 0.5;',
        '  float ring = clamp(0.5 - band / pixel, 0.0, 1.0) * uRing;',
        '  vec4 card = vec4(color * body, body);',
        '  vec4 outline = vec4(uRingColor * ring, ring);',
        '  outColor = (card + outline * (1.0 - card.a)) * uAlpha * edgeFade();',
        '}'
    ].join('\n');

    function clamp(value, min, max) { return Math.min(max, Math.max(min, value)); }
    function mix(a, b, t) { return a + (b - a) * t; }
    function ease(value) { return value * value * (3 - 2 * value); }
    function wrap(value, length) { return ((value % length) + length) % length; }
    function fontScale(font) {
        var match = String(font).match(/(\d+(?:\.\d+)?)px/);
        return match ? parseFloat(match[1]) / 30 : 1;
    }

    function compile(gl, type, source) {
        var shader = gl.createShader(type);
        if (!shader) return null;
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
        gl.deleteShader(shader);
        return null;
    }

    function link(gl) {
        var vertex = compile(gl, gl.VERTEX_SHADER, VERTEX);
        var fragment = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT);
        var program = gl.createProgram();
        if (!vertex || !fragment || !program) return null;
        gl.attachShader(program, vertex);
        gl.attachShader(program, fragment);
        gl.bindAttribLocation(program, 0, 'aPosition');
        gl.linkProgram(program);
        gl.deleteShader(vertex);
        gl.deleteShader(fragment);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
            gl.deleteProgram(program);
            return null;
        }
        var uniforms = {};
        var count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
        for (var i = 0; i < count; i++) {
            var info = gl.getActiveUniform(program, i);
            if (info) uniforms[info.name] = gl.getUniformLocation(program, info.name);
        }
        return { program: program, uniforms: uniforms };
    }

    // Soft gradient card used for items without an image.
    function placeholderCanvas(index, label, aspect) {
        var canvas = document.createElement('canvas');
        canvas.width = 800;
        canvas.height = Math.round(800 / aspect);
        var g = canvas.getContext('2d');
        var colors = PLACEHOLDER_COLORS[index % PLACEHOLDER_COLORS.length];
        var gradient = g.createLinearGradient(0, 0, canvas.width, canvas.height);
        gradient.addColorStop(0, colors[0]);
        gradient.addColorStop(1, colors[1]);
        g.fillStyle = gradient;
        g.fillRect(0, 0, canvas.width, canvas.height);
        // Thin image icon (same as the site's other placeholders)
        var cx = canvas.width / 2, cy = canvas.height / 2 - 40, k = 2.6;
        g.save();
        g.translate(cx - 24 * k, cy - 24 * k);
        g.scale(k, k);
        g.strokeStyle = '#879294';
        g.lineWidth = 1.6;
        g.lineCap = 'round';
        g.lineJoin = 'round';
        g.beginPath();
        g.roundRect ? g.roundRect(6, 9, 36, 30, 4) : g.rect(6, 9, 36, 30);
        g.stroke();
        g.beginPath(); g.arc(17, 19, 3.5, 0, Math.PI * 2); g.stroke();
        g.beginPath(); g.moveTo(6, 33); g.lineTo(17, 23); g.lineTo(25, 30); g.lineTo(31, 25); g.lineTo(42, 34); g.stroke();
        g.restore();
        g.fillStyle = '#7D888A';
        g.font = '600 26px Manrope, sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        if (g.letterSpacing !== undefined) g.letterSpacing = '4px';
        g.fillText(label.toUpperCase(), canvas.width / 2, cy + 24 * k + 50);
        return canvas;
    }

    function readOptions(root) {
        var d = root.dataset;
        var num = function (key, fallback) {
            var value = parseFloat(d[key]);
            return isNaN(value) ? fallback : value;
        };
        var bool = function (key, fallback) {
            return d[key] === undefined ? fallback : d[key] !== 'false';
        };
        return {
            bend: num('bend', 3),
            textColor: d.textColor || '#29434A',
            borderRadius: clamp(num('borderRadius', 0.05), 0, 0.5),
            font: d.font || '600 30px Manrope',
            scrollSpeed: Math.max(0, num('scrollSpeed', 2)),
            scrollEase: clamp(num('scrollEase', 0.05), 0.001, 1),
            itemSize: clamp(num('itemSize', 1), 0.2, 2),
            itemAspect: clamp(num('itemAspect', 0.78), 0.2, 5),
            gap: Math.max(0, num('gap', 0.26)),
            wave: Math.max(0, num('wave', 1)),
            fadeEdges: clamp(num('fadeEdges', 0.12), 0, 0.5),
            shadow: clamp(num('shadow', 0.25), 0, 1),
            grayscale: bool('grayscale', false),
            showTitles: bool('showTitles', true),
            snap: bool('snap', true),
            autoScroll: num('autoScroll', 0),
            openOnClick: bool('openOnClick', true),
            intro: bool('intro', true)
        };
    }

    function init(container) {
        var s = readOptions(container);

        // Read items from the <img> children, then clear them out.
        var items = Array.prototype.map.call(container.querySelectorAll(':scope > img'), function (img, i) {
            var src = img.getAttribute('src');
            var text = img.dataset.title || '';
            return {
                key: src || 'placeholder-' + i,
                source: src || placeholderCanvas(i, text || 'Image ' + (i + 1), s.itemAspect),
                text: text,
                description: img.dataset.description || '',
                alt: img.getAttribute('alt') || ''
            };
        });
        if (!items.length) return;
        container.replaceChildren();

        // ---- Build DOM ----
        container.setAttribute('role', 'region');
        container.setAttribute('aria-roledescription', 'carousel');
        if (!container.hasAttribute('aria-label')) container.setAttribute('aria-label', 'Image gallery');
        container.style.color = s.textColor;

        var canvas = document.createElement('canvas');
        canvas.className = 'circular-gallery-canvas';
        canvas.setAttribute('aria-hidden', 'true');

        var labelLayer = document.createElement('div');
        labelLayer.className = 'circular-gallery-labels';
        labelLayer.setAttribute('aria-hidden', 'true');

        var caption = document.createElement('div');
        caption.className = 'circular-gallery-caption';
        caption.setAttribute('aria-hidden', 'true');
        var captionText = document.createElement('p');
        captionText.className = 'circular-gallery-caption-text';
        caption.appendChild(captionText);

        var closeButton = document.createElement('button');
        closeButton.type = 'button';
        closeButton.className = 'circular-gallery-close';
        closeButton.setAttribute('data-gallery-close', '');
        closeButton.setAttribute('aria-label', 'Close');
        closeButton.tabIndex = -1;
        closeButton.innerHTML = '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">' +
            '<path d="M4 4l10 10M14 4L4 14" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';

        var listEl = document.createElement('ul');
        listEl.className = 'circular-gallery-hidden';
        listEl.setAttribute('data-gallery-list', '');
        var buttons = items.map(function (item, index) {
            var li = document.createElement('li');
            var button = document.createElement('button');
            button.type = 'button';
            button.textContent = item.text || item.alt || 'Image ' + (index + 1);
            button.setAttribute('aria-label', (item.text || item.alt || 'Image') + ', ' + (index + 1) + ' of ' + items.length);
            button.addEventListener('focus', function () { if (engine) engine.focus(index); });
            button.addEventListener('click', function () { if (engine) engine.open(index); });
            li.appendChild(button);
            listEl.appendChild(li);
            return button;
        });

        var live = document.createElement('div');
        live.className = 'circular-gallery-hidden';
        live.setAttribute('aria-live', 'polite');

        container.append(canvas, labelLayer, caption, closeButton, listEl, live);

        // ---- UI state (replaces React state) ----
        var engine = null; // set once WebGL is ready
        var activeIndex = 0;
        var isOpen = false;

        function renderUi() {
            var current = items[activeIndex % items.length] || items[0];
            buttons.forEach(function (button, i) {
                button.tabIndex = i === activeIndex ? 0 : -1;
                if (i === activeIndex) button.setAttribute('aria-current', 'true');
                else button.removeAttribute('aria-current');
            });
            captionText.textContent = current.description;
            captionText.hidden = !current.description;
            caption.setAttribute('aria-hidden', String(!isOpen));
            closeButton.toggleAttribute('data-visible', isOpen);
            closeButton.tabIndex = isOpen ? 0 : -1;
            live.textContent = isOpen ? (current.text || current.alt || 'Image') + ' opened' : '';
        }

        function setActive(index) { activeIndex = index; renderUi(); }
        function setOpen(value) { isOpen = value; renderUi(); }
        renderUi();

        closeButton.addEventListener('click', function () { if (engine) engine.close(); });

        // ---- WebGL ----
        var gl = canvas.getContext('webgl2', {
            alpha: true,
            premultipliedAlpha: true,
            antialias: false,
            depth: false,
            stencil: false
        });
        if (!gl) return;
        var program = link(gl);
        if (!program) return;
        var u = program.uniforms;

        var vertices = [];
        for (var y = 0; y <= SEGMENTS_Y; y++) {
            for (var x = 0; x <= SEGMENTS_X; x++) vertices.push(x / SEGMENTS_X - 0.5, y / SEGMENTS_Y - 0.5);
        }
        var indices = [];
        for (var yy = 0; yy < SEGMENTS_Y; yy++) {
            for (var xx = 0; xx < SEGMENTS_X; xx++) {
                var a0 = yy * (SEGMENTS_X + 1) + xx;
                var b0 = a0 + 1;
                var c0 = a0 + SEGMENTS_X + 1;
                var d0 = c0 + 1;
                indices.push(a0, b0, d0, a0, d0, c0);
            }
        }
        var vao = gl.createVertexArray();
        gl.bindVertexArray(vao);
        var vertexBuffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vertices), gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
        var indexBuffer = gl.createBuffer();
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(indices), gl.STATIC_DRAW);

        var anisotropy = gl.getExtension('EXT_texture_filter_anisotropic');
        var blank = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, blank);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 0]));

        var probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
        var colorCache = new Map();
        function parse(value) {
            var key = String(value);
            if (colorCache.has(key)) return colorCache.get(key);
            var rgb = [1, 1, 1];
            if (probe) {
                probe.clearRect(0, 0, 1, 1);
                probe.fillStyle = '#ffffff';
                probe.fillStyle = key;
                probe.fillRect(0, 0, 1, 1);
                var data = probe.getImageData(0, 0, 1, 1).data;
                rgb = [data[0] / 255, data[1] / 255, data[2] / 255];
            }
            colorCache.set(key, rgb);
            return rgb;
        }

        var reduce = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)').matches : false;
        var textures = new Map();
        var view = { width: 1, height: 1, ratio: 1 };
        var state = {
            scroll: 0,
            target: 0,
            velocity: 0,
            open: 0,
            openTarget: 0,
            intro: s.intro && !reduce ? 0 : 1,
            waveTime: 0,
            ring: 0,
            keyboard: false,
            hovered: null,
            hover: new Map(),
            focus: new Map(),
            drag: null,
            lastInput: 0,
            active: 0,
            spacing: 1
        };
        var cards = [];
        var pool = [];
        var raf = 0;
        var last = 0;
        var visible = true;
        var snapTimer = 0;
        var typing = false;

        function upload(entry, source) {
            var texture = gl.createTexture();
            gl.bindTexture(gl.TEXTURE_2D, texture);
            gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
            try {
                gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
            } catch (error) {
                // Usually a file:// security block — keep the plain placeholder.
                gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
                gl.deleteTexture(texture);
                return;
            }
            gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
            gl.generateMipmap(gl.TEXTURE_2D);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
            if (anisotropy) {
                var max = gl.getParameter(anisotropy.MAX_TEXTURE_MAX_ANISOTROPY_EXT);
                gl.texParameterf(gl.TEXTURE_2D, anisotropy.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, max));
            }
            entry.texture = texture;
            entry.aspect = (source.naturalWidth || source.width) / Math.max(1, source.naturalHeight || source.height);
            entry.loaded = true;
            wake();
        }

        function textureFor(item) {
            var existing = textures.get(item.key);
            if (existing) return existing;
            var entry = { texture: null, aspect: 1, ready: 0, loaded: false };
            textures.set(item.key, entry);
            if (typeof item.source !== 'string') {
                upload(entry, item.source);
                return entry;
            }
            var image = new Image();
            if (/^https?:/i.test(item.source) && new URL(item.source, location.href).origin !== location.origin) {
                image.crossOrigin = 'anonymous';
            }
            image.decoding = 'async';
            image.onload = function () { upload(entry, image); };
            image.src = item.source;
            return entry;
        }

        function measure() {
            var height = 0.6 * view.height * s.itemSize;
            var width = height * s.itemAspect;
            var scale = Math.min(1, (view.width * 0.82) / width);
            return { w: width * scale, h: height * scale, spacing: width * scale * (1 + s.gap) };
        }

        function arcOf(x) {
            if (!s.bend) return { y: 0, angle: 0 };
            var depth = (Math.abs(s.bend) * view.height) / WORLD_HEIGHT;
            var half = Math.max(view.width, view.height * 1.9) / 2;
            var radius = (half * half + depth * depth) / (2 * depth);
            var reach = Math.min(Math.abs(x), half, radius * 0.999);
            var arc = radius - Math.sqrt(radius * radius - reach * reach);
            var angle = Math.sign(x) * Math.asin(reach / radius);
            return s.bend > 0 ? { y: -arc, angle: -angle } : { y: arc, angle: angle };
        }

        function captionSize() { return clamp(view.height * 0.045, 15, 22); }

        function ensurePool(spacing) {
            var size = Math.ceil(view.width / Math.max(spacing, 1)) + 8;
            if (pool.length === size) return;
            labelLayer.replaceChildren();
            pool = Array.from({ length: size }, function () {
                var el = document.createElement('span');
                el.className = 'circular-gallery-label';
                el.style.opacity = '0';
                labelLayer.appendChild(el);
                return { el: el, slot: null, font: '', text: '' };
            });
        }

        function layout() {
            var count = items.length;
            var m = measure();
            var w = m.w, h = m.h, spacing = m.spacing;
            state.spacing = spacing;
            var introEase = 1 - Math.pow(1 - state.intro, 3);
            var scroll = state.scroll + (1 - introEase) * spacing * 1.6;
            var margin = Math.max(20, Math.min(view.width, view.height) * 0.06);
            var baseLabel = h * 0.072 * fontScale(s.font);
            function openFrame(item) {
                var aspect = textureFor(item).aspect || w / h;
                var titleSpace = item.text && s.showTitles ? captionSize() * 2.4 : 0;
                var captionSpace = titleSpace + (item.description ? 52 : 0);
                var width = Math.min(view.width - margin * 2, (view.height - margin * 2 - captionSpace) * aspect);
                return { width: width, height: width / aspect, y: captionSpace / 2, titleSpace: titleSpace };
            }
            var activeFrame = openFrame(items[wrap(state.active, count)]);
            var spread = Math.max(0, activeFrame.width / 2 - w / 2);
            var activeX = state.active * spacing - scroll;
            var first = Math.floor((scroll - view.width / 2 - spacing * 2) / spacing);
            var lastSlot = Math.ceil((scroll + view.width / 2 + spacing * 2) / spacing);
            var next = [];
            var lead = null;
            for (var slot = first; slot <= lastSlot; slot++) {
                var index = wrap(slot, count);
                var item = items[index];
                var entry = textureFor(item);
                var focus = ease(state.focus.get(slot) || 0);
                var x = slot * spacing - scroll;
                x += Math.sign(x - activeX) * state.open * (1 - focus) * spread;
                var arc = arcOf(x);
                var frame = focus > 0 ? openFrame(item) : activeFrame;
                var order = Math.abs(slot * spacing - state.scroll) / spacing;
                var shown = ease(clamp(state.intro * 2.2 - order * 0.22, 0, 1));
                var hover = state.hover.get(slot) || 0;
                var lift = 1 + hover * 0.04 * (1 - focus);
                var card = {
                    slot: slot,
                    index: index,
                    item: item,
                    entry: entry,
                    x: mix(x, 0, focus),
                    y: mix(arc.y, frame.y, focus) - (1 - shown) * h * 0.18,
                    angle: arc.angle * (1 - focus),
                    w: mix(w, frame.width, focus) * lift,
                    h: mix(h, frame.height, focus) * lift,
                    radius: s.borderRadius * Math.min(w, h),
                    alpha: shown * mix(1, 0.12, state.open * (1 - focus)),
                    dim: state.open * (1 - focus) * 0.4,
                    gray: s.grayscale ? 1 - Math.max(hover, focus, slot === state.active ? state.ring : 0) : 0,
                    focus: focus,
                    labelAlpha: mix(1 - state.open, 1, focus),
                    labelSize: mix(baseLabel, captionSize(), focus),
                    frame: frame
                };
                if (!lead || focus > lead.focus) lead = card;
                next.push(card);
            }
            next.sort(function (a, b) { return a.focus - b.focus || Math.abs(b.x) - Math.abs(a.x); });
            cards = next;
            var f = lead && lead.focus > 0 ? lead.frame : activeFrame;
            return { w: w, h: h, spacing: spacing, openH: f.height, openY: f.y, titleSpace: f.titleSpace };
        }

        function draw(metrics) {
            var ratio = view.ratio;
            var speed = Math.min(Math.abs(state.velocity) / Math.max(metrics.spacing * 4, 1), 1);
            var wavePx = reduce ? 0 : s.wave * speed * view.height * 0.08 * ratio;
            gl.viewport(0, 0, canvas.width, canvas.height);
            gl.clearColor(0, 0, 0, 0);
            gl.clear(gl.COLOR_BUFFER_BIT);
            gl.enable(gl.BLEND);
            gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
            gl.useProgram(program.program);
            gl.bindVertexArray(vao);
            gl.uniform2f(u.uResolution, canvas.width, canvas.height);
            gl.uniform1f(u.uFocal, view.height * 1.207 * ratio);
            gl.uniform1f(u.uWaveTime, state.waveTime);
            gl.uniform1f(u.uFade, s.fadeEdges);
            gl.uniform3fv(u.uPlaceholder, parse(s.textColor));
            gl.uniform3fv(u.uRingColor, parse(s.textColor));
            gl.uniform1f(u.uRingWidth, 2 * ratio);
            gl.uniform1f(u.uRingGap, 5 * ratio);
            gl.activeTexture(gl.TEXTURE0);
            gl.uniform1i(u.uTexture, 0);
            var count = SEGMENTS_X * SEGMENTS_Y * 6;
            var blur = Math.max(10, metrics.h * 0.09) * ratio;
            function place(card) {
                gl.uniform2f(u.uCenter, card.x * ratio, card.y * ratio);
                gl.uniform2f(u.uSize, card.w * ratio, card.h * ratio);
                gl.uniform1f(u.uAngle, card.angle);
                gl.uniform1f(u.uRadius, Math.min(card.radius, card.w / 2, card.h / 2) * ratio);
                gl.uniform1f(u.uWave, wavePx * (1 - card.focus));
                gl.uniform1f(u.uAlpha, card.alpha);
            }
            if (s.shadow > 0) {
                gl.uniform1f(u.uShadow, s.shadow);
                gl.uniform1f(u.uBlur, blur);
                gl.uniform2f(u.uShadowOffset, 0, -blur * 0.45);
                gl.uniform1f(u.uPad, blur * 1.6);
                gl.bindTexture(gl.TEXTURE_2D, blank);
                cards.forEach(function (card) {
                    place(card);
                    gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, 0);
                });
            }
            gl.uniform1f(u.uShadow, 0);
            gl.uniform1f(u.uPad, 10 * ratio);
            cards.forEach(function (card) {
                place(card);
                var entry = card.entry;
                gl.bindTexture(gl.TEXTURE_2D, entry.texture || blank);
                gl.uniform1f(u.uImageAspect, entry.aspect);
                gl.uniform1f(u.uReady, entry.ready);
                gl.uniform1f(u.uGray, card.gray);
                gl.uniform1f(u.uDim, card.dim);
                gl.uniform1f(u.uRing, card.slot === state.active ? state.ring * (1 - card.focus) : 0);
                gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, 0);
            });
        }

        function placeLabels(metrics) {
            ensurePool(metrics.spacing);
            var used = new Set();
            var font = s.font;
            function fade(value) {
                if (s.fadeEdges <= 0) return 1;
                var t = clamp(value / s.fadeEdges, 0, 1);
                return t * t * t * (t * (t * 6 - 15) + 10);
            }
            if (s.showTitles) {
                cards.forEach(function (card) {
                    if (!card.item.text) return;
                    var entry = pool[wrap(card.slot, pool.length)];
                    used.add(entry);
                    if (entry.slot !== card.slot || entry.text !== card.item.text) {
                        entry.slot = card.slot;
                        entry.text = card.item.text;
                        entry.el.textContent = card.item.text;
                    }
                    if (entry.font !== font) {
                        entry.font = font;
                        entry.el.style.font = font;
                    }
                    var size = card.labelSize;
                    var offset = card.h / 2 + size * 1.1;
                    var x = card.x + Math.sin(card.angle) * offset;
                    var y = card.y - Math.cos(card.angle) * offset;
                    var cssX = view.width / 2 + x;
                    var cssY = view.height / 2 - y;
                    var edge = fade(cssX / view.width) * fade(1 - cssX / view.width);
                    entry.el.style.fontSize = size + 'px';
                    entry.el.style.color = s.textColor;
                    entry.el.style.transform = 'translate(' + cssX + 'px, ' + cssY + 'px) translate(-50%, -50%) rotate(' + (-card.angle) + 'rad)';
                    entry.el.style.opacity = String(card.alpha * card.labelAlpha * mix(edge, 1, card.focus));
                });
            }
            pool.forEach(function (entry) {
                if (used.has(entry)) return;
                if (entry.el.style.opacity !== '0') entry.el.style.opacity = '0';
            });
            var top = view.height / 2 - (metrics.openY - metrics.openH / 2) + metrics.titleSpace + 4;
            caption.style.transform = 'translate(-50%, ' + top + 'px)';
            caption.style.opacity = String(ease(clamp((state.open - 0.5) / 0.5, 0, 1)));
            caption.style.color = s.textColor;
            if (caption.dataset.font !== font) {
                caption.dataset.font = font;
                caption.style.font = font;
                caption.style.fontWeight = '400';
            }
            caption.style.fontSize = captionSize() * 0.8 + 'px';
        }

        function nearest() { return Math.round(state.target / Math.max(state.spacing, 1)); }

        function setSlot(slot, announce) {
            if (announce === undefined) announce = true;
            state.target = slot * state.spacing;
            if (slot !== state.active) {
                state.active = slot;
                if (announce) setActive(wrap(slot, items.length));
            }
            wake();
        }

        function openSlot(slot) {
            setSlot(slot);
            state.openTarget = 1;
            setOpen(true);
            wake();
        }

        function close() {
            state.openTarget = 0;
            setOpen(false);
            wake();
        }

        var resizePending = false;
        function applyResize() {
            view.width = Math.max(1, container.clientWidth);
            view.height = Math.max(1, container.clientHeight);
            view.ratio = Math.min(window.devicePixelRatio || 1, 2);
            canvas.width = Math.max(1, Math.round(view.width * view.ratio));
            canvas.height = Math.max(1, Math.round(view.height * view.ratio));
            var before = state.spacing;
            var spacing = measure().spacing;
            if (before > 1 && spacing !== before) {
                state.scroll = (state.scroll / before) * spacing;
                state.target = (state.target / before) * spacing;
            }
            state.spacing = spacing;
        }

        function frame(now) {
            raf = 0;
            if (resizePending) {
                resizePending = false;
                applyResize();
            }
            if (!visible || document.hidden) return;
            var dt = last ? clamp((now - last) / 1000, 0.0005, 0.05) : 1 / 60;
            last = now;
            var idle = now - state.lastInput > 1800;
            var auto = s.autoScroll && !reduce && !state.drag && state.open < 0.01 &&
                state.hovered === null && !state.keyboard && idle;
            if (auto) state.target += s.autoScroll * state.spacing * 0.25 * dt;
            var follow = reduce ? 1 : 1 - Math.pow(1 - s.scrollEase, dt * 60);
            var before = state.scroll;
            state.scroll += (state.target - state.scroll) * follow;
            if (Math.abs(state.target - state.scroll) < 0.05) state.scroll = state.target;
            var velocity = (state.scroll - before) / dt;
            state.velocity += (velocity - state.velocity) * (1 - Math.exp(-dt / 0.08));
            if (Math.abs(state.velocity) < 0.5) state.velocity = 0;
            state.waveTime += dt * 2.4;
            var openFollow = reduce ? 1 : 1 - Math.exp(-dt / 0.14);
            state.open += (state.openTarget - state.open) * openFollow;
            if (Math.abs(state.openTarget - state.open) < 0.001) state.open = state.openTarget;
            var ringGoal = state.keyboard ? 1 : 0;
            state.ring += (ringGoal - state.ring) * (1 - Math.exp(-dt / 0.1));
            if (Math.abs(ringGoal - state.ring) < 0.002) state.ring = ringGoal;
            if (state.intro < 1) state.intro = Math.min(1, state.intro + dt / INTRO_SECONDS);
            var settling = false;
            state.hover.forEach(function (value, slot) {
                var goal = slot === state.hovered ? 1 : 0;
                var next = value + (goal - value) * (1 - Math.exp(-dt / 0.12));
                if (Math.abs(goal - next) < 0.002) {
                    if (goal === 0) state.hover.delete(slot);
                    else state.hover.set(slot, 1);
                } else {
                    state.hover.set(slot, next);
                    settling = true;
                }
            });
            if (state.openTarget > 0 && !state.focus.has(state.active)) state.focus.set(state.active, 0);
            state.focus.forEach(function (value, slot) {
                var goal = state.openTarget > 0 && slot === state.active ? 1 : 0;
                var next = reduce ? goal : value + (goal - value) * (1 - Math.exp(-dt / 0.16));
                if (Math.abs(goal - next) < 0.001) {
                    if (goal === 0) state.focus.delete(slot);
                    else state.focus.set(slot, 1);
                } else {
                    state.focus.set(slot, next);
                    settling = true;
                }
            });
            textures.forEach(function (entry) {
                if (!entry.loaded || entry.ready >= 1) return;
                entry.ready = reduce ? 1 : Math.min(1, entry.ready + dt / 0.45);
                settling = true;
            });
            var slot = auto ? Math.round(state.scroll / Math.max(state.spacing, 1)) : nearest();
            if (slot !== state.active && !state.drag) {
                state.active = slot;
                setActive(wrap(slot, items.length));
            }
            var metrics = layout();
            draw(metrics);
            placeLabels(metrics);
            var moving = (s.autoScroll && !reduce) ||
                state.scroll !== state.target ||
                state.velocity !== 0 ||
                state.open !== state.openTarget ||
                state.intro < 1 ||
                (state.ring !== 0 && state.ring !== 1) ||
                settling;
            if (moving) raf = requestAnimationFrame(frame);
            else last = 0;
        }

        function wake() {
            if (!raf && visible && !document.hidden) raf = requestAnimationFrame(frame);
        }

        function resize() {
            resizePending = true;
            wake();
        }

        function point(event) {
            var rect = container.getBoundingClientRect();
            return { x: event.clientX - rect.left - rect.width / 2, y: rect.height / 2 - (event.clientY - rect.top) };
        }

        function hit(p) {
            for (var i = cards.length - 1; i >= 0; i--) {
                var card = cards[i];
                if (card.alpha < 0.05) continue;
                var dx = p.x - card.x;
                var dy = p.y - card.y;
                var c = Math.cos(-card.angle);
                var sn = Math.sin(-card.angle);
                var lx = c * dx - sn * dy;
                var ly = sn * dx + c * dy;
                if (Math.abs(lx) <= card.w / 2 && Math.abs(ly) <= card.h / 2) return card;
            }
            return null;
        }

        function setPointer(card) {
            var slot = card ? card.slot : null;
            if (slot !== state.hovered) {
                state.hovered = slot;
                if (slot !== null && !state.hover.has(slot)) state.hover.set(slot, 0);
                wake();
            }
            if (card) container.setAttribute('data-pointer', '');
            else container.removeAttribute('data-pointer');
        }

        function snapNow() {
            if (!s.snap && state.open < 0.5) return;
            setSlot(nearest());
        }

        container.addEventListener('pointerdown', function (event) {
            if (event.button !== 0 || event.target.closest('[data-gallery-close]')) return;
            state.drag = {
                id: event.pointerId,
                x0: event.clientX,
                y0: event.clientY,
                start: state.target,
                moved: false,
                samples: [],
                p: point(event)
            };
            state.lastInput = performance.now();
            wake();
        });

        container.addEventListener('pointermove', function (event) {
            var drag = state.drag;
            if (drag && drag.id === event.pointerId) {
                var dx = event.clientX - drag.x0;
                var dy = event.clientY - drag.y0;
                if (!drag.moved && Math.hypot(dx, dy) > 6) {
                    if (Math.abs(dy) > Math.abs(dx) && event.pointerType !== 'mouse') {
                        state.drag = null;
                        return;
                    }
                    drag.moved = true;
                    if (container.setPointerCapture) container.setPointerCapture(event.pointerId);
                    container.setAttribute('data-dragging', '');
                    setPointer(null);
                }
                if (drag.moved) {
                    state.target = drag.start - dx * (s.scrollSpeed / 2);
                    drag.samples.push({ x: event.clientX, t: performance.now() });
                    if (drag.samples.length > 6) drag.samples.shift();
                    state.lastInput = performance.now();
                    wake();
                }
                return;
            }
            if (event.pointerType === 'mouse') setPointer(hit(point(event)));
        });

        container.addEventListener('pointerup', function (event) {
            var drag = state.drag;
            if (!drag || drag.id !== event.pointerId) return;
            state.drag = null;
            container.removeAttribute('data-dragging');
            if (container.hasPointerCapture && container.hasPointerCapture(event.pointerId)) {
                container.releasePointerCapture(event.pointerId);
            }
            if (drag.moved) {
                var samples = drag.samples;
                if (samples.length > 1) {
                    var a = samples[0];
                    var b = samples[samples.length - 1];
                    var span = Math.max(b.t - a.t, 16);
                    var speed = ((b.x - a.x) / span) * 1000;
                    state.target -= speed * 0.18 * (s.scrollSpeed / 2);
                }
                snapNow();
                return;
            }
            var card = hit(drag.p);
            if (!card) {
                if (state.open > 0.5) close();
                return;
            }
            if (!s.openOnClick) {
                setSlot(card.slot);
                return;
            }
            if (state.open > 0.5 && card.slot === state.active) close();
            else openSlot(card.slot);
        });

        container.addEventListener('pointercancel', function (event) {
            if (state.drag && state.drag.id === event.pointerId) {
                state.drag = null;
                container.removeAttribute('data-dragging');
                snapNow();
            }
        });

        container.addEventListener('pointerleave', function () { setPointer(null); });

        // Only sideways wheel/trackpad moves the gallery, so normal
        // up/down scrolling still scrolls the page.
        container.addEventListener('wheel', function (event) {
            if (Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
            var unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? view.height : 1;
            event.preventDefault();
            state.target += event.deltaX * unit * (s.scrollSpeed / 2);
            state.lastInput = performance.now();
            clearTimeout(snapTimer);
            snapTimer = setTimeout(snapNow, 140);
            wake();
        }, { passive: false });

        container.addEventListener('keydown', function (event) {
            var step = STEPS[event.key];
            state.lastInput = performance.now();
            if (step) {
                event.preventDefault();
                if (container.contains(document.activeElement) && document.activeElement !== container) state.keyboard = true;
                setSlot(nearest() + step);
                var index = wrap(state.active, items.length);
                if (container.contains(document.activeElement) && buttons[index]) buttons[index].focus({ preventScroll: true });
                return;
            }
            if (event.key === 'Home' || event.key === 'End') {
                event.preventDefault();
                var base = nearest() - wrap(nearest(), items.length);
                setSlot(event.key === 'Home' ? base : base + items.length - 1);
                return;
            }
            if (event.key === 'Escape' && state.openTarget > 0) {
                event.preventDefault();
                close();
            }
        });

        container.addEventListener('focusin', function (event) {
            if (!event.target.closest('[data-gallery-list]')) return;
            state.keyboard = typing || event.target.matches(':focus-visible');
            wake();
        });

        container.addEventListener('focusout', function (event) {
            if (container.contains(event.relatedTarget)) return;
            state.keyboard = false;
            wake();
        });

        document.addEventListener('keydown', function (event) {
            if (event.key === 'Tab' || event.key.indexOf('Arrow') === 0) typing = true;
        }, true);
        document.addEventListener('pointerdown', function () { typing = false; }, true);
        document.addEventListener('visibilitychange', function () {
            last = 0;
            wake();
        });

        new ResizeObserver(resize).observe(container);
        new IntersectionObserver(function (entries) {
            visible = entries.some(function (entry) { return entry.isIntersecting; });
            if (visible) {
                last = 0;
                wake();
            }
        }).observe(container);

        function slotFor(index) {
            var count = items.length;
            var slot = nearest();
            var base = slot - wrap(slot, count) + index;
            return [base - count, base, base + count].reduce(function (best, value) {
                return Math.abs(value - slot) < Math.abs(best - slot) ? value : best;
            });
        }

        engine = {
            open: function (index) { openSlot(slotFor(index)); },
            focus: function (index) { setSlot(slotFor(index), false); },
            close: close
        };

        items.forEach(textureFor);
        resize();

        // Re-draw once Manrope has loaded so placeholder labels use it.
        if (document.fonts && document.fonts.ready) {
            document.fonts.ready.then(function () {
                items.forEach(function (item, i) {
                    if (typeof item.source === 'string') return;
                    item.source = placeholderCanvas(i, item.text || 'Image ' + (i + 1), s.itemAspect);
                    var entry = textures.get(item.key);
                    if (entry && entry.texture) gl.deleteTexture(entry.texture);
                    if (entry) upload(entry, item.source);
                });
            });
        }
    }

    function start() {
        document.querySelectorAll('.circular-gallery').forEach(init);
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else start();
})();
