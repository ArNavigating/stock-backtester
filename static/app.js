/* =========================================================================
   HINDSIGHT CAPITAL // terminal front-end (v5)
   Vanilla JS: smooth scroll, scroll-scrubbed particle cover, velocity marquee,
   odometers, self-drawing SVG charts, zero-reload AJAX, Portfolio Lab.
   ========================================================================= */
(function () {
    "use strict";

    var SVG_NS = "http://" + "www.w3.org/2000/svg";
    var REDUCE = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    var tabHooks = [];
    var MON = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

    /* ---------------------------------------------------------------------
       Helpers
       --------------------------------------------------------------------- */
    function $(sel, root) { return (root || document).querySelector(sel); }
    function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
    function clamp(v, lo, hi) { return Math.min(Math.max(v, lo), hi); }

    function esc(v) {
        return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
            return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
        });
    }

    function h(tag, cls, text) {
        var n = document.createElement(tag);
        if (cls) n.className = cls;
        if (text != null) n.textContent = text;
        return n;
    }

    function s(tag, attrs, parent) {
        var n = document.createElementNS(SVG_NS, tag);
        if (attrs) for (var k in attrs) if (Object.prototype.hasOwnProperty.call(attrs, k)) n.setAttribute(k, attrs[k]);
        if (parent) parent.appendChild(n);
        return n;
    }

    function parseJSON(raw, fallback) {
        try {
            var v = JSON.parse(raw);
            return v == null ? fallback : v;
        } catch (e) {
            return fallback;
        }
    }

    function toNum(v) {
        var n = parseFloat(String(v == null ? "" : v).replace(/,/g, ""));
        return isFinite(n) ? n : NaN;
    }

    function toast(msg) {
        var host = $("#toastHost");
        if (!host) return;
        var t = h("div", "toast", msg);
        host.appendChild(t);
        setTimeout(function () {
            t.classList.add("out");
            setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 340);
        }, 5600);
    }

    /* ---------------------------------------------------------------------
       Live UTC clock (telemetry badge)
       --------------------------------------------------------------------- */
    function initClock() {
        var el = $("#utcClock");
        if (!el) return;
        function tick() { el.textContent = new Date().toISOString().slice(11, 19) + " UTC"; }
        tick();
        setInterval(tick, 1000);
    }

    /* ---------------------------------------------------------------------
       Smooth scroll: Lenis when it loads, plain native scrolling otherwise
       --------------------------------------------------------------------- */
    var lenis = null;

    function initSmoothScroll() {
        if (REDUCE || typeof window.Lenis !== "function") return;
        try {
            lenis = new window.Lenis({
                lerp: 0.085,
                wheelMultiplier: 1,
                smoothWheel: true,
                prevent: function (node) {
                    return !!(node && node.closest && node.closest("[data-lenis-prevent], .table-scroll"));
                }
            });
        } catch (e) { lenis = null; return; }
        if (document.documentElement.classList.contains("has-intro")) lenis.stop();
        (function raf(t) { lenis.raf(t); requestAnimationFrame(raf); })(performance.now());
    }

    function scrollToY(y, immediate) {
        y = Math.max(0, y);
        if (lenis) {
            lenis.scrollTo(y, {
                immediate: !!immediate, force: true, duration: 1.4,
                easing: function (x) { return x >= 1 ? 1 : 1 - Math.pow(2, -10 * x); }
            });
        } else {
            window.scrollTo({ top: y, behavior: (immediate || REDUCE) ? "auto" : "smooth" });
        }
    }

    function contentTop() {
        var s = $("#sheet");
        return s ? s.getBoundingClientRect().top + window.scrollY : 0;
    }
    function scrollToContentTop() { scrollToY(contentTop()); }

    /* ---------------------------------------------------------------------
       Scroll reveal: [data-reveal] rises into place, staggered per row
       --------------------------------------------------------------------- */
    function initReveal() {
        var items = $$("[data-reveal]");
        if (!items.length) return;
        items.forEach(function (n) {
            var p = n.parentNode;
            p.__rv = (p.__rv || 0) + 1;
            n.style.setProperty("--rd", (((p.__rv - 1) % 3) * 110) + "ms");
        });
        if (!window.IntersectionObserver || REDUCE) {
            items.forEach(function (n) { n.classList.add("in"); });
            return;
        }
        var io = new IntersectionObserver(function (es) {
            es.forEach(function (en) {
                if (en.isIntersecting) { en.target.classList.add("in"); io.unobserve(en.target); }
            });
        }, { threshold: 0.08, rootMargin: "0px 0px -5% 0px" });
        items.forEach(function (n) { io.observe(n); });
    }

    /* ---------------------------------------------------------------------
       Marquee: drifts on its own, speeds up, reverses and skews with scroll
       --------------------------------------------------------------------- */
    function initMarquee() {
        var host = $("#marquee"), track = $("#marqueeTrack");
        if (!host || !track || !track.firstElementChild) return;
        var group = track.firstElementChild;
        var gw = 0, x = 0, last = 0, prevY = window.scrollY, sv = 0, raf = 0, visible = true;

        function measure() {
            while (track.children.length > 1) track.removeChild(track.lastChild);
            var w = group.getBoundingClientRect().width;
            if (!w) { gw = 0; return false; }
            gw = w;
            var need = Math.ceil((host.clientWidth * 2) / gw) + 1;
            for (var i = 0; i < need; i++) {
                var c = group.cloneNode(true);
                c.setAttribute("aria-hidden", "true");
                track.appendChild(c);
            }
            return true;
        }

        function tick(now) {
            raf = 0;
            if (document.hidden || !visible || host.offsetParent === null) return;
            if (!gw && !measure()) return;
            var dt = Math.min(now - last, 50) / 16.667;
            last = now;
            var y = window.scrollY, d = y - prevY;
            prevY = y;
            sv += (d - sv) * Math.min(1, 0.12 * dt);
            var boost = clamp(sv, -90, 90) * 0.55;
            x -= (1.0 + boost) * dt;
            if (x <= -gw) x += gw; else if (x > 0) x -= gw;
            var skew = clamp(sv * 0.1, -9, 9);
            track.style.transform = "translate3d(" + x.toFixed(2) + "px,0,0) skewX(" + (-skew).toFixed(2) + "deg)";
            raf = requestAnimationFrame(tick);
        }
        function kick() {
            if (REDUCE || raf) return;
            last = performance.now();
            prevY = window.scrollY;
            raf = requestAnimationFrame(tick);
        }

        if (window.IntersectionObserver) {
            new IntersectionObserver(function (es) { visible = es[0].isIntersecting; if (visible) kick(); }).observe(host);
        }
        document.addEventListener("visibilitychange", kick);
        var rt = 0;
        window.addEventListener("resize", function () { clearTimeout(rt); rt = setTimeout(function () { measure(); }, 150); });
        if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { measure(); kick(); });
        tabHooks.push(function () { gw = 0; kick(); });
        measure();
        kick();
    }

    /* ---------------------------------------------------------------------
       Tabs with sliding glider
       --------------------------------------------------------------------- */
    function initTabs() {
        var dock = $("#dock");
        if (!dock) return;
        var ORDER = ["terminal", "portfolio", "hedge", "plan", "math", "faq"];
        var current = "terminal";
        var glider = $(".dock-glider", dock), btns = $$(".dock-btn", dock), more = $("#dockMore");

        function moveGlider(instant) {
            var a = $(".dock-btn.active", dock);
            /* phones tuck some pages under "More": highlight that instead */
            if (a && !a.offsetWidth && more) a = more;
            if (!a || !glider || !a.offsetWidth) return;
            if (more) more.classList.toggle("on", a === more);
            if (instant) glider.style.transition = "none";
            glider.style.width = a.offsetWidth + "px";
            glider.style.height = a.offsetHeight + "px";
            glider.style.transform = "translate(" + a.offsetLeft + "px," + a.offsetTop + "px)";
            if (instant) { void glider.offsetWidth; glider.style.transition = ""; }
        }

        function activate(target, user) {
            var view = document.getElementById("view-" + target);
            if (!view) return;
            var prev = current, forward = ORDER.indexOf(target) >= ORDER.indexOf(prev);
            current = target;
            btns.forEach(function (p) {
                var on = p.getAttribute("data-tab") === target;
                p.classList.toggle("active", on);
                if (on) p.setAttribute("aria-current", "page"); else p.removeAttribute("aria-current");
            });
            $$(".tab-view").forEach(function (v) {
                v.classList.remove("enter-r", "enter-l");
                v.classList.toggle("active", v === view);
            });
            if (user && prev !== target && !REDUCE) {
                void view.offsetWidth;
                view.classList.add(forward ? "enter-r" : "enter-l");
            }
            moveGlider(false);
            tabHooks.forEach(function (fn) { fn(target, view); });
            if (user) {
                try { history.replaceState(null, "", "#" + target); } catch (e) { /* ignore */ }
                scrollToContentTop();
            }
        }

        $$("[data-tab]").forEach(function (btn) {
            btn.addEventListener("click", function () { activate(btn.getAttribute("data-tab"), true); });
        });

        /* keyboard: 1-4 jump, [ and ] step */
        document.addEventListener("keydown", function (e) {
            if (introState.running || paletteOpen || e.metaKey || e.ctrlKey || e.altKey) return;
            var t = e.target;
            if (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) return;
            var i = -1, k = e.key;
            if (k >= "1" && k <= "6") i = parseInt(k, 10) - 1;
            else if (k === "]") i = (ORDER.indexOf(current) + 1) % ORDER.length;
            else if (k === "[") i = (ORDER.indexOf(current) + ORDER.length - 1) % ORDER.length;
            if (i < 0) return;
            e.preventDefault();
            activate(ORDER[i], true);
        });

        var initial = (location.hash || "").replace("#", "");
        if (initial && document.getElementById("view-" + initial)) activate(initial, false);

        moveGlider(true);
        window.addEventListener("resize", function () { moveGlider(true); });
        if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { moveGlider(true); });
    }

    /* ---------------------------------------------------------------------
       Story: a pinned photograph scrubbed by scroll (Apple-style).
       The frame opens from an inset card to full bleed, the camera climbs the
       tower, three beats of copy cross-fade over it, then the sheet rises over
       everything. Pure function of scroll position, so it reverses perfectly.
       --------------------------------------------------------------------- */
    function initStory() {
        var story = $("#story"), frame = $("#storyFrame"), img = $("#storyImg"), dim = $("#storyDim"),
            idx = $("#storyIdx"), bar = $("#storyBar"), stage = $("#storyStage"), sheet = $("#sheet");
        if (!story || !frame || !img || REDUCE) { document.documentElement.classList.add("dock-on"); return; }
        var root = document.documentElement;
        var beats = $$(".beat", story);

        function wrapWords(node) {
            Array.prototype.slice.call(node.childNodes).forEach(function (c) {
                if (c.nodeType === 3) {
                    var frag = document.createDocumentFragment();
                    c.nodeValue.split(/(\s+)/).forEach(function (p) {
                        if (!p) return;
                        if (/^\s+$/.test(p)) { frag.appendChild(document.createTextNode(" ")); return; }
                        var s = document.createElement("span");
                        s.className = "wd"; s.textContent = p; frag.appendChild(s);
                    });
                    node.replaceChild(frag, c);
                } else if (c.nodeType === 1) wrapWords(c);
            });
        }
        $$("h2 .ln", story).forEach(wrapWords);

        var B = [
            { a: 0.085, b: 0.19, c: 0.29, d: 0.36 },
            { a: 0.40, b: 0.50, c: 0.63, d: 0.70 },
            { a: 0.73, b: 0.82, c: 9, d: 9 }
        ];
        var items = beats.map(function (el, i) {
            return { el: el, words: $$(".wd", el), stats: $$(".stat", el), nums: $$(".num[data-count]", el), k: $(".beat-k", el), sub: $(".beat-sub", el), t: B[i] };
        });

        function sstep(t) { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }
        function easeOut(t) { t = clamp(t, 0, 1); return 1 - Math.pow(1 - t, 3); }
        function easeIO(t) { t = clamp(t, 0, 1); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }

        var raf = 0, lastQ = -1, lastRise = -1;
        function update() {
            raf = 0;
            var vh = window.innerHeight, vw = window.innerWidth;
            var r = story.getBoundingClientRect();
            var sr = sheet ? sheet.getBoundingClientRect().top : vh * 2;
            root.classList.toggle("dock-on", sr < vh * 0.3);
            if (r.bottom < -50) { stage.style.visibility = "hidden"; return; }
            stage.style.visibility = "";
            if (r.top > vh + 50) return;

            var Hc = story.offsetHeight, total = Math.max(1, Hc - 2 * vh);
            var q = clamp(-r.top / total, 0, 1);
            var rise = clamp((-r.top - total) / vh, 0, 1);
            if (q === lastQ && rise === lastRise) return;
            lastQ = q; lastRise = rise;

            /* 1. the frame opens from an inset card to full bleed */
            var open = easeOut(q / 0.17);
            var it = (vw < 720 ? 13 : 11) * (1 - open), il = (vw < 720 ? 7 : 20) * (1 - open), rad = 34 * (1 - open);
            frame.style.clipPath = "inset(" + it.toFixed(2) + "vh " + il.toFixed(2) + "vw round " + rad.toFixed(1) + "px)";

            /* 2. the camera climbs the tower */
            var s = lerp(1.06, 2.05, easeIO(q));
            img.style.transform = "scale(" + s.toFixed(4) + ")";
            dim.style.opacity = (0.18 * sstep(q / 0.2) + 0.7 * rise * rise).toFixed(3);

            /* 3. beats */
            var n = 0, i, j, it_, t, o, inn, out, w, wi, y, nn;
            for (i = 0; i < items.length; i++) {
                it_ = items[i]; t = it_.t;
                inn = sstep((q - t.a) / (t.b - t.a));
                out = t.c > 5 ? 0 : sstep((q - t.c) / (t.d - t.c));
                o = inn * (1 - out);
                it_.el.style.opacity = o.toFixed(3);
                it_.el.style.visibility = o < 0.004 ? "hidden" : "";
                y = (1 - inn) * 26 - out * 34;
                it_.el.style.transform = "translate3d(0," + y.toFixed(1) + "px,0)";
                if (it_.k) it_.k.style.opacity = sstep((q - t.a) / (t.b - t.a) * 1.6).toFixed(3);
                for (j = 0; j < it_.words.length; j++) {
                    w = sstep((q - t.a - j * 0.011) / (t.b - t.a));
                    wi = it_.words[j].style;
                    wi.opacity = w.toFixed(3);
                    wi.transform = "translate3d(0," + ((1 - w) * 0.55).toFixed(3) + "em,0)";
                }
                if (it_.sub) it_.sub.style.opacity = sstep((q - t.a - 0.05) / (t.b - t.a)).toFixed(3);
                for (j = 0; j < it_.stats.length; j++) {
                    w = sstep((q - t.a - j * 0.028) / (t.b - t.a));
                    it_.stats[j].style.opacity = w.toFixed(3);
                    it_.stats[j].style.transform = "translate3d(0," + ((1 - w) * 46).toFixed(1) + "px,0)";
                }
                for (j = 0; j < it_.nums.length; j++) {
                    nn = parseInt(it_.nums[j].getAttribute("data-count"), 10) || 0;
                    it_.nums[j].textContent = String(Math.round(nn * easeOut((q - t.a - 0.02) / 0.14)));
                }
                if (o > 0.5) n = i;
            }
            if (idx) idx.textContent = "0" + (n + 1);
            if (bar) bar.style.setProperty("--q", q.toFixed(4));
        }
        function request() { if (!raf) raf = requestAnimationFrame(update); }
        window.addEventListener("scroll", request, { passive: true });
        window.addEventListener("resize", function () { lastQ = -1; request(); });
        update();
    }

    /* ---------------------------------------------------------------------
       Hero liquidity wave (60fps canvas, DPR-aware, pauses off-screen)
       --------------------------------------------------------------------- */
    function initHeroWave() {
        var canvas = $("#heroWave");
        if (!canvas || !canvas.getContext) return;
        var ctx = canvas.getContext("2d");
        if (!ctx) return;
        var host = canvas.parentElement;

        var LAYERS = 6, STEP = 6;
        var w = 0, hgt = 0, t = 0, raf = 0, last = 0, onScreen = true;
        var gradLine = null, gradFill = null;
        var ptr = { x: -9999, y: -9999, tx: -9999, ty: -9999, a: 0, ta: 0 };

        var particles = [];
        for (var i = 0; i < 130; i++) {
            particles.push({
                u: Math.random(), l: i % LAYERS, v: 0.00011 + Math.random() * 0.00026,
                r: 0.6 + Math.random() * 1.5, p: Math.random() * 6.283, gold: Math.random() < 0.3
            });
        }

        function resize() {
            var r = canvas.getBoundingClientRect();
            if (!r.width || !r.height) { w = hgt = 0; return; }
            var dpr = Math.min(window.devicePixelRatio || 1, 2);
            w = r.width; hgt = r.height;
            canvas.width = Math.round(w * dpr);
            canvas.height = Math.round(hgt * dpr);
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

            gradLine = ctx.createLinearGradient(0, 0, w, 0);
            gradLine.addColorStop(0, "rgba(255,255,255,0)");
            gradLine.addColorStop(0.18, "rgba(255,255,255,1)");
            gradLine.addColorStop(0.55, "rgba(198,255,58,1)");
            gradLine.addColorStop(0.74, "rgba(255,255,255,1)");
            gradLine.addColorStop(1, "rgba(184,184,184,0)");

            gradFill = ctx.createLinearGradient(0, hgt * 0.35, 0, hgt);
            gradFill.addColorStop(0, "rgba(198,255,58,0.14)");
            gradFill.addColorStop(1, "rgba(198,255,58,0)");

            if (REDUCE) draw(0);
        }

        function waveY(x, l, time) {
            var u = x / w;
            var amp = hgt * (0.085 - l * 0.006);
            var y = hgt * (0.6 + l * 0.022)
                + Math.sin(u * 5.2 + time * 0.55 + l * 0.62) * amp
                + Math.sin(u * 11.0 - time * 0.8 + l * 1.3) * amp * 0.34
                + Math.cos(u * 2.1 + time * 0.3) * hgt * 0.035;
            if (ptr.a > 0.01) {
                var dx = x - ptr.x, dy = y - ptr.y;
                y -= Math.exp(-(dx * dx + dy * dy) / (2 * 130 * 130)) * 36 * ptr.a;
            }
            return y;
        }

        function draw(dt) {
            if (!w) return;
            t += dt * 0.001;
            ptr.x += (ptr.tx - ptr.x) * 0.16;
            ptr.y += (ptr.ty - ptr.y) * 0.16;
            ptr.a += (ptr.ta - ptr.a) * 0.08;

            ctx.clearRect(0, 0, w, hgt);
            ctx.globalCompositeOperation = "lighter";

            var l, x, y;
            for (l = 0; l < LAYERS; l++) {
                ctx.beginPath();
                for (x = 0; x <= w + STEP; x += STEP) {
                    y = waveY(x, l, t);
                    if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
                }
                ctx.globalAlpha = 0.14 + (LAYERS - l) * 0.075;
                ctx.lineWidth = l === 0 ? 1.8 : 1;
                ctx.strokeStyle = gradLine;
                ctx.stroke();
                if (l === 0) {
                    ctx.lineTo(w, hgt); ctx.lineTo(0, hgt); ctx.closePath();
                    ctx.globalAlpha = 1;
                    ctx.fillStyle = gradFill;
                    ctx.fill();
                }
            }

            for (var i = 0; i < particles.length; i++) {
                var p = particles[i];
                p.u += p.v * dt;
                if (p.u > 1) p.u -= 1;
                var px = p.u * w;
                var py = waveY(px, p.l, t) + Math.sin(t * 1.5 + p.p) * 6;
                var tw = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * 2 + p.p));
                ctx.globalAlpha = tw * 0.9;
                ctx.fillStyle = p.gold ? "#C6FF3A" : "#FFFFFF";
                ctx.beginPath();
                ctx.arc(px, py, p.r, 0, 6.283);
                ctx.fill();
            }
            ctx.globalAlpha = 1;
            ctx.globalCompositeOperation = "source-over";
        }

        function frame(now) {
            raf = requestAnimationFrame(frame);
            var dt = Math.min(now - last, 50);
            last = now;
            draw(dt);
        }
        function start() {
            if (raf || REDUCE || !onScreen || document.hidden) return;
            last = performance.now();
            raf = requestAnimationFrame(frame);
        }
        function stop() { if (raf) cancelAnimationFrame(raf); raf = 0; }

        host.addEventListener("pointermove", function (e) {
            var r = canvas.getBoundingClientRect();
            ptr.tx = e.clientX - r.left; ptr.ty = e.clientY - r.top; ptr.ta = 1;
            if (ptr.a < 0.02) { ptr.x = ptr.tx; ptr.y = ptr.ty; }
        }, { passive: true });
        host.addEventListener("pointerleave", function () { ptr.ta = 0; });

        if (window.ResizeObserver) new ResizeObserver(function () { resize(); start(); }).observe(host);
        else window.addEventListener("resize", resize);
        if (window.IntersectionObserver) {
            new IntersectionObserver(function (entries) {
                onScreen = entries[0].isIntersecting;
                if (onScreen) start(); else stop();
            }).observe(host);
        }
        document.addEventListener("visibilitychange", function () { if (document.hidden) stop(); else start(); });

        resize();
        start();
    }

    /* ---------------------------------------------------------------------
       Rolling odometer counters (elements with [data-odo="key"])
       Digits roll from the previous value stored under the same key.
       --------------------------------------------------------------------- */
    var odoMemory = {};

    function odoColumn(target, start, rank) {
        var col = h("span", "odo");
        col.setAttribute("aria-hidden", "true");
        var strip = h("span", "odo-s");
        for (var i = 0; i < 20; i++) strip.appendChild(h("span", null, String(i % 10)));
        var s0 = start == null ? 0 : start;
        var dist = start == null ? 10 + target : (target - start + 10) % 10;
        strip.style.setProperty("--s", s0);
        strip.style.setProperty("--e", s0 + dist);
        strip.style.setProperty("--dur", (0.9 + Math.min(dist, 12) * 0.045).toFixed(2) + "s");
        strip.style.setProperty("--dl", (rank * 0.035).toFixed(3) + "s");
        col.appendChild(strip);
        return { col: col, strip: strip, moves: dist > 0 };
    }

    function runOdometers(root) {
        if (!root) return;
        $$("[data-odo]", root).forEach(function (el) {
            if (el.__odo || el.closest("[data-panel][hidden]")) return;
            el.__odo = true;

            var key = el.getAttribute("data-odo");
            var full = el.textContent.replace(/\s+/g, " ").trim();
            var digits = full.replace(/\D/g, "");
            var prev = odoMemory[key];
            odoMemory[key] = digits;
            if (!digits) return;

            el.setAttribute("role", "img");
            el.setAttribute("aria-label", full);
            if (REDUCE) return;

            var walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
            var nodes = [];
            while (walker.nextNode()) nodes.push(walker.currentNode);

            var total = digits.length, seen = 0, cols = [];
            nodes.forEach(function (node) {
                var text = node.nodeValue;
                if (!/\d/.test(text)) return;
                var frag = document.createDocumentFragment();
                var buf = "";
                for (var i = 0; i < text.length; i++) {
                    var ch = text.charAt(i);
                    if (ch >= "0" && ch <= "9") {
                        if (buf) { frag.appendChild(document.createTextNode(buf)); buf = ""; }
                        var fromRight = total - 1 - seen;
                        var ps = prev && fromRight < prev.length ? +prev.charAt(prev.length - 1 - fromRight) : null;
                        var c = odoColumn(+ch, ps, seen);
                        cols.push(c);
                        frag.appendChild(c.col);
                        seen++;
                    } else {
                        buf += ch;
                    }
                }
                if (buf) frag.appendChild(document.createTextNode(buf));
                node.parentNode.replaceChild(frag, node);
            });

            requestAnimationFrame(function () {
                requestAnimationFrame(function () {
                    cols.forEach(function (c) { if (c.moves) c.strip.classList.add("go"); });
                });
            });
        });
    }

    /* ---------------------------------------------------------------------
       Chart toolkit
       --------------------------------------------------------------------- */
    var chartRegistry = [];

    function disposeCharts() {
        chartRegistry.splice(0).forEach(function (c) { if (c.ro) c.ro.disconnect(); });
    }

    function setupChart(svgEl, draw) {
        var wrap = svgEl.parentElement;
        var drawn = false, raf = 0, lw = 0, lh = 0;

        function render() {
            var w = Math.round(wrap.clientWidth), hh = Math.round(wrap.clientHeight);
            if (w < 40 || hh < 40) return;                  // hidden tab or collapsed layout
            if (drawn && w === lw && hh === lh) return;
            lw = w; lh = hh;
            draw(w, hh, !drawn && !REDUCE);
            drawn = true;
        }

        render();
        var ro = null;
        if (window.ResizeObserver) {
            ro = new ResizeObserver(function () {
                cancelAnimationFrame(raf);
                raf = requestAnimationFrame(render);
            });
            ro.observe(wrap);
        }
        chartRegistry.push({ ro: ro });
    }

    function niceScale(min, max, count) {
        if (!(max > min)) { min -= 1; max += 1; }
        var raw = (max - min) / count;
        var mag = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10));
        var n = raw / mag;
        var step = (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * mag;
        var lo = Math.floor(min / step) * step;
        var hi = Math.ceil(max / step) * step;
        var ticks = [];
        for (var v = lo; v <= hi + step * 0.5; v += step) ticks.push(+v.toFixed(10));
        return { lo: lo, hi: hi, ticks: ticks, step: step };
    }

    function fmtCompact(v, step) {
        var a = Math.abs(v);
        if (a >= 1e9) return String(+(v / 1e9).toFixed(2)) + "B";
        if (a >= 1e6) return String(+(v / 1e6).toFixed(2)) + "M";
        if (a >= 1e4) return String(+(v / 1e3).toFixed(1)) + "K";
        var d = step >= 1 ? 0 : step >= 0.1 ? 1 : 2;
        return v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
    }

    function fmtDate(str, n) {
        var p = String(str).split("-");
        if (p.length < 3) return String(str);
        var mi = clamp(+p[1] - 1, 0, 11);
        return n <= 160 ? (+p[2]) + " " + MON[mi] : MON[mi] + " " + p[0].slice(2);
    }

    function money(cur, v) {
        return cur + Number(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    function pathOf(arr, X, Y) {
        var out = "";
        for (var i = 0; i < arr.length; i++) out += (i ? "L" : "M") + X(i).toFixed(1) + " " + Y(arr[i]).toFixed(1);
        return out;
    }

    function chartDefs(svgEl, id, color, glowStd) {
        var defs = s("defs", null, svgEl);
        var g = s("linearGradient", { id: id + "Area", x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
        s("stop", { offset: "0%", "stop-color": color, "stop-opacity": 0.34 }, g);
        s("stop", { offset: "100%", "stop-color": color, "stop-opacity": 0 }, g);
        var f = s("filter", { id: id + "Glow", x: "-10%", y: "-40%", width: "120%", height: "180%" }, defs);
        s("feGaussianBlur", { stdDeviation: glowStd, result: "b" }, f);
        var mg = s("feMerge", null, f);
        s("feMergeNode", { "in": "b" }, mg);
        s("feMergeNode", { "in": "SourceGraphic" }, mg);
        var clip = s("clipPath", { id: id + "Clip" }, defs);
        return s("rect", { x: 0, y: 0, width: 0, height: 0 }, clip);
    }

    function drawAxes(svgEl, m, w, hgt, pw, scale, Y, dates, n) {
        var g = s("g", null, svgEl);
        scale.ticks.forEach(function (tv) {
            if (tv < scale.lo - 1e-9 || tv > scale.hi + 1e-9) return;
            var y = Y(tv);
            s("line", { "class": "grid-line", x1: m.l, x2: w - m.r, y1: y, y2: y }, g);
            var tx = s("text", { "class": "ax", x: w - m.r + 8, y: y + 3.5 }, g);
            tx.textContent = fmtCompact(tv, scale.step);
        });
        var nl = clamp(Math.floor(pw / 120), 2, 6);
        for (var k = 0; k < nl; k++) {
            var i = Math.round(k * (n - 1) / (nl - 1));
            var x = m.l + (i / (n - 1)) * pw;
            var tx2 = s("text", { "class": "ax", x: x, y: hgt - 8, "text-anchor": k === 0 ? "start" : k === nl - 1 ? "end" : "middle" }, g);
            tx2.textContent = fmtDate(dates[i], n);
        }
    }

    function ttRow(color, label) {
        var row = h("div", "tt-row");
        if (color) { var sw = h("i", "sw"); sw.style.background = color; row.appendChild(sw); }
        row.appendChild(h("span", null, label));
        var val = h("b", null, "");
        row.appendChild(val);
        return { row: row, val: val };
    }

    function placeTip(tip, wrap, x, y) {
        tip.style.display = "block";
        var tw = tip.offsetWidth, th = tip.offsetHeight, ww = wrap.clientWidth, wh = wrap.clientHeight;
        var left = x + 18;
        if (left + tw > ww - 4) left = x - tw - 18;
        left = clamp(left, 4, Math.max(4, ww - tw - 4));
        var top = clamp(y - th / 2, 4, Math.max(4, wh - th - 4));
        tip.style.transform = "translate(" + left.toFixed(0) + "px," + top.toFixed(0) + "px)";
    }

    function attachHover(svgEl, w, hgt, m, pw, n, onIdx, onLeave) {
        var overlay = s("rect", { x: 0, y: 0, width: w, height: hgt, fill: "transparent" }, svgEl);
        function move(e) {
            var r = svgEl.getBoundingClientRect();
            var idx = clamp(Math.round((e.clientX - r.left - m.l) / pw * (n - 1)), 0, n - 1);
            onIdx(idx);
        }
        overlay.addEventListener("pointermove", move);
        overlay.addEventListener("pointerdown", move);
        overlay.addEventListener("pointerleave", onLeave);
    }

    /* reveal: eased left-to-right sweep that "draws" every series at once */
    function reveal(svgEl, duration, onFrame, onDone) {
        var token = {};
        svgEl.__rev = token;
        var t0 = performance.now();
        (function step(now) {
            if (svgEl.__rev !== token) return;
            var p = clamp((now - t0) / duration, 0, 1);
            var e = 1 - Math.pow(1 - p, 3);
            onFrame(e);
            if (p < 1) requestAnimationFrame(step); else if (onDone) onDone();
        })(t0);
    }

    /* ---------------------------------------------------------------------
       Equity curve
       --------------------------------------------------------------------- */
    function drawEquity(svgEl, w, hgt, animate, d) {
        var ml = d.ml, bh = d.bh, dates = d.dates, n = ml.length, cur = d.currency;
        if (n < 2 || bh.length !== n) return;

        svgEl.__rev = null;
        svgEl.textContent = "";
        svgEl.setAttribute("viewBox", "0 0 " + w + " " + hgt);
        svgEl.setAttribute("preserveAspectRatio", "xMidYMid meet");

        var m = { t: 16, r: w < 520 ? 50 : 68, b: 28, l: 8 };
        var pw = w - m.l - m.r, ph = hgt - m.t - m.b;
        var lo = Math.min.apply(null, ml.concat(bh)), hi = Math.max.apply(null, ml.concat(bh));
        var pad = (hi - lo) * 0.06 || Math.abs(hi) * 0.02 || 1;
        var scale = niceScale(lo - pad, hi + pad, 5);
        function X(i) { return m.l + (i / (n - 1)) * pw; }
        function Y(v) { return m.t + (1 - (v - scale.lo) / (scale.hi - scale.lo)) * ph; }

        var clipRect = chartDefs(svgEl, "eq", "#C6FF3A", 3.4);
        clipRect.setAttribute("height", hgt);
        clipRect.setAttribute("width", animate ? 0 : w);

        drawAxes(svgEl, m, w, hgt, pw, scale, Y, dates, n);

        var base = bh[0];
        s("line", { "class": "base-line", x1: m.l, x2: w - m.r, y1: Y(base), y2: Y(base) }, svgEl);
        var bl = s("text", { "class": "ax ax-gold", x: m.l + 2, y: Y(base) - 6 }, svgEl);
        bl.textContent = "START";

        var gClip = s("g", { "clip-path": "url(#eqClip)" }, svgEl);
        var mlPath = pathOf(ml, X, Y);
        s("path", { d: mlPath + "L" + X(n - 1).toFixed(1) + " " + (m.t + ph) + "L" + X(0).toFixed(1) + " " + (m.t + ph) + "Z", fill: "url(#eqArea)" }, gClip);
        s("path", { d: pathOf(bh, X, Y), fill: "none", stroke: "#B8B8B8", "stroke-width": 1.6, "stroke-dasharray": "5 5", "stroke-linejoin": "round", opacity: 0.95 }, gClip);
        s("path", { d: mlPath, fill: "none", stroke: "#C6FF3A", "stroke-width": 2.4, "stroke-linejoin": "round", "stroke-linecap": "round", filter: "url(#eqGlow)" }, gClip);

        var markerAt = {};
        var gMark = s("g", { "class": "markers" }, svgEl);
        (d.markers || []).forEach(function (mk) {
            var i = mk.idx;
            if (typeof i !== "number" || i < 0 || i >= n) return;
            markerAt[i] = mk;
            var x = X(i), y = Y(ml[i]), up = mk.side === "BUY";
            s("polygon", {
                points: up
                    ? x + "," + (y - 11) + " " + (x - 5.5) + "," + (y - 2) + " " + (x + 5.5) + "," + (y - 2)
                    : x + "," + (y + 11) + " " + (x - 5.5) + "," + (y + 2) + " " + (x + 5.5) + "," + (y + 2),
                fill: up ? "#C6FF3A" : "#8E8E8E", stroke: "#030303", "stroke-width": 1.2
            }, gMark);
        });

        var head = s("circle", { r: 4.5, fill: "#F6FFD6", stroke: "#C6FF3A", "stroke-width": 2, opacity: 0 }, svgEl);

        var xh = s("line", { "class": "xhair", y1: m.t, y2: m.t + ph, style: "display:none" }, svgEl);
        var dotA = s("circle", { r: 4.5, fill: "#C6FF3A", stroke: "#030303", "stroke-width": 2, style: "display:none" }, svgEl);
        var dotB = s("circle", { r: 4, fill: "#B8B8B8", stroke: "#030303", "stroke-width": 2, style: "display:none" }, svgEl);

        var tip = $("#chartTooltip"), wrap = svgEl.parentElement;
        var tDate, r1, r2, r3, tSig;
        if (tip) {
            tip.textContent = "";
            tDate = h("div", "tt-date");
            r1 = ttRow("#C6FF3A", "STRATEGY");
            r2 = ttRow("#B8B8B8", "BUY & HOLD");
            r3 = ttRow(null, "VS BENCHMARK");
            tSig = h("div", "tt-sig");
            tip.appendChild(tDate); tip.appendChild(r1.row); tip.appendChild(r2.row); tip.appendChild(r3.row); tip.appendChild(tSig);
        }

        attachHover(svgEl, w, hgt, m, pw, n, function (idx) {
            var x = X(idx);
            xh.setAttribute("x1", x); xh.setAttribute("x2", x); xh.style.display = "";
            dotA.setAttribute("cx", x); dotA.setAttribute("cy", Y(ml[idx])); dotA.style.display = "";
            dotB.setAttribute("cx", x); dotB.setAttribute("cy", Y(bh[idx])); dotB.style.display = "";
            if (!tip) return;
            tDate.textContent = dates[idx];
            r1.val.textContent = money(cur, ml[idx]);
            r2.val.textContent = money(cur, bh[idx]);
            var diff = bh[idx] ? (ml[idx] / bh[idx] - 1) * 100 : 0;
            r3.val.textContent = (diff > 0 ? "+" : "") + diff.toFixed(2) + "%";
            r3.val.className = diff >= 0 ? "pos" : "neg-text";
            var mk = markerAt[idx];
            tSig.style.display = mk ? "" : "none";
            if (mk) {
                tSig.textContent = (mk.side === "BUY" ? "▲ BUY @ " : "▼ SELL @ ") + cur + mk.price;
                tSig.className = "tt-sig " + (mk.side === "BUY" ? "pos" : "neg-text");
            }
            placeTip(tip, wrap, x, Y(ml[idx]));
        }, function () {
            xh.style.display = "none"; dotA.style.display = "none"; dotB.style.display = "none";
            if (tip) tip.style.display = "none";
        });

        if (animate) {
            reveal(svgEl, 1600, function (e) {
                clipRect.setAttribute("width", e >= 1 ? w : (m.l + pw * e).toFixed(1));
                var fi = e * (n - 1), i0 = Math.floor(fi), i1 = Math.min(i0 + 1, n - 1);
                var yy = Y(ml[i0]) + (Y(ml[i1]) - Y(ml[i0])) * (fi - i0);
                head.setAttribute("cx", (m.l + pw * e).toFixed(1));
                head.setAttribute("cy", yy.toFixed(1));
                head.setAttribute("opacity", e >= 1 ? 0 : 1);
            }, function () { gMark.setAttribute("class", "markers on"); });
        } else {
            gMark.setAttribute("class", "markers on");
        }
    }

    /* ---------------------------------------------------------------------
       Monte Carlo cone
       --------------------------------------------------------------------- */
    function drawCone(svgEl, w, hgt, animate, d) {
        var med = d.med, bull = d.bull, bear = d.bear, dates = d.dates, n = med.length, cur = d.currency, spot = d.spot;
        if (n < 2 || bull.length !== n || bear.length !== n) return;
        var hasSpot = isFinite(spot);

        svgEl.__rev = null;
        svgEl.textContent = "";
        svgEl.setAttribute("viewBox", "0 0 " + w + " " + hgt);
        svgEl.setAttribute("preserveAspectRatio", "xMidYMid meet");

        var m = { t: 16, r: w < 520 ? 50 : 68, b: 28, l: 8 };
        var pw = w - m.l - m.r, ph = hgt - m.t - m.b;
        var all = bull.concat(bear, med, hasSpot ? [spot] : []);
        var lo = Math.min.apply(null, all), hi = Math.max.apply(null, all);
        var pad = (hi - lo) * 0.06 || Math.abs(hi) * 0.02 || 1;
        var scale = niceScale(lo - pad, hi + pad, 5);
        function X(i) { return m.l + (i / (n - 1)) * pw; }
        function Y(v) { return m.t + (1 - (v - scale.lo) / (scale.hi - scale.lo)) * ph; }

        var clipRect = chartDefs(svgEl, "mc", "#FFFFFF", 3.2);
        clipRect.setAttribute("height", hgt);
        clipRect.setAttribute("width", animate ? 0 : w);

        drawAxes(svgEl, m, w, hgt, pw, scale, Y, dates, n);

        if (hasSpot) {
            s("line", { "class": "base-line", x1: m.l, x2: w - m.r, y1: Y(spot), y2: Y(spot) }, svgEl);
            var sl = s("text", { "class": "ax ax-gold", x: m.l + 2, y: Y(spot) - 6 }, svgEl);
            sl.textContent = "SPOT";
        }

        var gClip = s("g", { "clip-path": "url(#mcClip)" }, svgEl);
        var cone = pathOf(bull, X, Y);
        for (var i = n - 1; i >= 0; i--) cone += "L" + X(i).toFixed(1) + " " + Y(bear[i]).toFixed(1);
        s("path", { d: cone + "Z", fill: "url(#mcArea)" }, gClip);
        s("path", { d: pathOf(bear, X, Y), fill: "none", stroke: "#8E8E8E", "stroke-width": 1.6, "stroke-dasharray": "5 5", "stroke-linejoin": "round" }, gClip);
        s("path", { d: pathOf(bull, X, Y), fill: "none", stroke: "#FFFFFF", "stroke-width": 1.8, "stroke-linejoin": "round" }, gClip);
        s("path", { d: pathOf(med, X, Y), fill: "none", stroke: "#C6FF3A", "stroke-width": 2.5, "stroke-linejoin": "round", "stroke-linecap": "round", filter: "url(#mcGlow)" }, gClip);

        var head = s("circle", { r: 4.5, fill: "#F6FFD6", stroke: "#C6FF3A", "stroke-width": 2, opacity: 0 }, svgEl);
        var xh = s("line", { "class": "xhair", y1: m.t, y2: m.t + ph, style: "display:none" }, svgEl);
        var dots = [["#FFFFFF", bull], ["#C6FF3A", med], ["#8E8E8E", bear]].map(function (c) {
            return { arr: c[1], el: s("circle", { r: 4, fill: c[0], stroke: "#030303", "stroke-width": 2, style: "display:none" }, svgEl) };
        });

        var tip = $("#mcTooltip"), wrap = svgEl.parentElement;
        var tDate, rows;
        if (tip) {
            tip.textContent = "";
            tDate = h("div", "tt-date");
            rows = [ttRow("#FFFFFF", "P95 BULL"), ttRow("#C6FF3A", "P50 MEDIAN"), ttRow("#8E8E8E", "P5 BEAR")];
            tip.appendChild(tDate);
            rows.forEach(function (r) { tip.appendChild(r.row); });
        }

        attachHover(svgEl, w, hgt, m, pw, n, function (idx) {
            var x = X(idx);
            xh.setAttribute("x1", x); xh.setAttribute("x2", x); xh.style.display = "";
            dots.forEach(function (dt) { dt.el.setAttribute("cx", x); dt.el.setAttribute("cy", Y(dt.arr[idx])); dt.el.style.display = ""; });
            if (!tip) return;
            tDate.textContent = dates[idx];
            [bull, med, bear].forEach(function (arr, k) {
                var txt = money(cur, arr[idx]);
                if (hasSpot && spot) {
                    var pc = (arr[idx] / spot - 1) * 100;
                    txt += "  (" + (pc > 0 ? "+" : "") + pc.toFixed(1) + "%)";
                }
                rows[k].val.textContent = txt;
            });
            placeTip(tip, wrap, x, Y(med[idx]));
        }, function () {
            xh.style.display = "none";
            dots.forEach(function (dt) { dt.el.style.display = "none"; });
            if (tip) tip.style.display = "none";
        });

        if (animate) {
            reveal(svgEl, 1600, function (e) {
                clipRect.setAttribute("width", e >= 1 ? w : (m.l + pw * e).toFixed(1));
                var fi = e * (n - 1), i0 = Math.floor(fi), i1 = Math.min(i0 + 1, n - 1);
                var yy = Y(med[i0]) + (Y(med[i1]) - Y(med[i0])) * (fi - i0);
                head.setAttribute("cx", (m.l + pw * e).toFixed(1));
                head.setAttribute("cy", yy.toFixed(1));
                head.setAttribute("opacity", e >= 1 ? 0 : 1);
            });
        }
    }

    /* net-equity sparkline inside the hero KPI card */
    function drawSpark(svgEl, ml) {
        var W = 300, H = 86, n = ml.length;
        if (n < 2) return;
        svgEl.textContent = "";
        svgEl.setAttribute("viewBox", "0 0 " + W + " " + H);
        svgEl.setAttribute("preserveAspectRatio", "none");
        var lo = Math.min.apply(null, ml), hi = Math.max.apply(null, ml), rng = hi - lo || 1;
        function X(i) { return (i / (n - 1)) * W; }
        function Y(v) { return H - 6 - ((v - lo) / rng) * (H - 14); }
        var defs = s("defs", null, svgEl);
        var g = s("linearGradient", { id: "sparkGrad", x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
        s("stop", { offset: "0%", "stop-color": "#C6FF3A", "stop-opacity": 0.3 }, g);
        s("stop", { offset: "100%", "stop-color": "#C6FF3A", "stop-opacity": 0 }, g);
        var line = pathOf(ml, X, Y);
        s("path", { "class": "spark-area", d: line + "L" + W + " " + H + "L0 " + H + "Z", fill: "url(#sparkGrad)" }, svgEl);
        s("path", { "class": "spark-line", d: line, pathLength: 1 }, svgEl);
    }

    /* ---------------------------------------------------------------------
       Terminal output wiring (charts, sparkline, odometers)
       --------------------------------------------------------------------- */
    function initOutput() {
        disposeCharts();

        var eq = $("#equitySvg");
        if (eq) {
            var eqData = {
                ml: parseJSON(eq.getAttribute("data-ml"), []),
                bh: parseJSON(eq.getAttribute("data-bh"), []),
                dates: parseJSON(eq.getAttribute("data-dates"), []),
                markers: parseJSON(eq.getAttribute("data-markers"), []),
                currency: eq.getAttribute("data-currency") || ""
            };
            setupChart(eq, function (w, hh, anim) { drawEquity(eq, w, hh, anim, eqData); });
            var sp = $("#sparkEquity");
            if (sp) drawSpark(sp, eqData.ml);
        }

        var mc = $("#mcSvg");
        if (mc) {
            var mcData = {
                med: parseJSON(mc.getAttribute("data-median"), []),
                bull: parseJSON(mc.getAttribute("data-bull"), []),
                bear: parseJSON(mc.getAttribute("data-bear"), []),
                dates: parseJSON(mc.getAttribute("data-dates"), []),
                currency: mc.getAttribute("data-currency") || "",
                spot: toNum(mc.getAttribute("data-spot"))
            };
            setupChart(mc, function (w, hh, anim) { drawCone(mc, w, hh, anim, mcData); });
        }

        initSections($("#terminalOutput"));
        initLuck($("#terminalOutput"));
        runOdometers($("#terminalOutput"));
        afterResults($("#terminalOutput"));
    }

    function csvCell(v) {
        var str = String(v == null ? "" : v);
        return /[",\n]/.test(str) ? '"' + str.replace(/"/g, '""') + '"' : str;
    }

    function exportCsv() {
        var eq = $("#equitySvg");
        if (!eq) return;
        var ml = parseJSON(eq.getAttribute("data-ml"), []);
        var bh = parseJSON(eq.getAttribute("data-bh"), []);
        var dates = parseJSON(eq.getAttribute("data-dates"), []);
        var markers = parseJSON(eq.getAttribute("data-markers"), []);
        var ticker = eq.getAttribute("data-ticker") || "ASSET";

        var byIdx = {};
        markers.forEach(function (mk) { byIdx[mk.idx] = mk; });

        var rows = [["Date", "Strategy_Equity", "Buy_Hold_Equity", "Signal", "Exec_Price"]];
        for (var i = 0; i < dates.length; i++) {
            var mk = byIdx[i];
            rows.push([dates[i], ml[i], bh[i], mk ? mk.side : "", mk ? mk.price : ""]);
        }

        var mcEl = $("#mcSvg");
        if (mcEl) {
            var fDates = parseJSON(mcEl.getAttribute("data-dates"), []);
            var fBull = parseJSON(mcEl.getAttribute("data-bull"), []);
            var fMed = parseJSON(mcEl.getAttribute("data-median"), []);
            var fBear = parseJSON(mcEl.getAttribute("data-bear"), []);
            rows.push([]);
            rows.push(["Forecast_Date", "MC_Bull_95", "MC_Median_50", "MC_Bear_5"]);
            for (var j = 0; j < fDates.length; j++) rows.push([fDates[j], fBull[j], fMed[j], fBear[j]]);
        }

        var csv = rows.map(function (r) { return r.map(csvCell).join(","); }).join("\n");
        var url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
        var a = document.createElement("a");
        a.href = url;
        a.download = ticker.replace(/[^\w.\-^]+/g, "_") + "_hindsight_v4_tearsheet.csv";
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
    }

    /* ---------------------------------------------------------------------
       Terminal form: presets, slider, ticket mirror, AJAX submit
       --------------------------------------------------------------------- */
    function humanMoney(n) {
        if (!isFinite(n) || n <= 0) return "";
        if (n >= 1e7) return String(+(n / 1e7).toFixed(2)) + " CR";
        if (n >= 1e5) return String(+(n / 1e5).toFixed(2)) + " L";
        if (n >= 1e3) return String(+(n / 1e3).toFixed(1)) + " K";
        return "";
    }

    function mirrorValue(id) {
        var f = document.getElementById(id);
        if (!f) return "—";
        if (f.tagName === "SELECT") {
            var o = f.options[f.selectedIndex];
            return o ? o.text.split("//")[0].trim() : "—";
        }
        var v = String(f.value).trim();
        if (!v) return "—";
        if (id === "ticker") return v.toUpperCase();
        if (id === "capital") { var n = toNum(v); return isFinite(n) ? n.toLocaleString("en-IN") : v; }
        if (id === "confidence") return v + "%";
        if (id === "fee_pct") return v + "% per order";
        return v;
    }

    function updateTicket() {
        $$("[data-mirror]").forEach(function (el) { el.textContent = mirrorValue(el.getAttribute("data-mirror")); });
    }

    function initForm() {
        var tickerInput = $("#ticker");
        var chips = $$(".preset-row button[data-ticker]");

        function syncChips() {
            var v = (tickerInput ? tickerInput.value : "").trim().toUpperCase();
            chips.forEach(function (b) { b.classList.toggle("active-chip", b.getAttribute("data-ticker").toUpperCase() === v); });
        }
        chips.forEach(function (b) {
            b.addEventListener("click", function () {
                tickerInput.value = b.getAttribute("data-ticker");
                syncChips(); updateTicket();
            });
        });
        if (tickerInput) tickerInput.addEventListener("input", function () { syncChips(); updateTicket(); });
        syncChips();

        var cap = $("#capital"), capHint = $("#capHint");
        function syncCap() {
            if (capHint && cap) {
                var hm = humanMoney(toNum(cap.value));
                capHint.textContent = hm ? "≈ " + hm : "";
            }
        }
        $$(".cap-btn").forEach(function (btn) {
            btn.addEventListener("click", function () {
                cap.value = btn.getAttribute("data-cap");
                syncCap(); updateTicket();
            });
        });
        if (cap) cap.addEventListener("input", function () { syncCap(); updateTicket(); });
        syncCap();

        var slider = $("#confidence"), confVal = $("#confVal");
        function syncSlider() {
            if (!slider) return;
            var mn = +slider.min, mx = +slider.max;
            slider.style.setProperty("--fill", ((+slider.value - mn) / (mx - mn) * 100) + "%");
            if (confVal) confVal.textContent = slider.value + "%";
        }
        if (slider) slider.addEventListener("input", function () { syncSlider(); updateTicket(); });
        syncSlider();

        var form = $("#backtestForm");
        if (form) {
            form.addEventListener("invalid", function (e) {
                var fold = e.target.closest("details");
                if (fold) fold.open = true;
            }, true);
            $$("select, input", form).forEach(function (f) {
                f.addEventListener("change", updateTicket);
                f.addEventListener("input", updateTicket);
            });
            form.addEventListener("keydown", function (e) {
                if ((e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); submitBacktest(); }
            });
            form.addEventListener("submit", function (e) { e.preventDefault(); submitBacktest(); });
        }
        updateTicket();

        $$(".port-preset").forEach(function (btn) {
            btn.addEventListener("click", function () {
                document.getElementById("portTickers").value = btn.getAttribute("data-tickers");
            });
        });
    }

    var busy = false;

    function switchStrategy(key) {
        var sel = $("#strategy"), form = $("#backtestForm");
        if (!sel || !form) return;
        sel.value = key;
        updateTicket();
        if (form.requestSubmit) form.requestSubmit();
        else form.dispatchEvent(new Event("submit", { cancelable: true }));
    }

    /* small motion added on top: signature stroke, folding panels, button ripple, run steps */
    function initFlourishes() {
        var sig = $("#signature"), steps = $(".pipeline");
        if ("IntersectionObserver" in window && !REDUCE) {
            var io = new IntersectionObserver(function (entries) {
                entries.forEach(function (en) {
                    if (en.isIntersecting) { en.target.classList.add("seen"); io.unobserve(en.target); }
                });
            }, { threshold: 0.6 });
            if (sig) io.observe(sig);
            /* the steps wait for the intro to finish, so they are not played unseen */
            if (steps) afterIntro(function () { io.observe(steps); });
        } else if (sig) sig.classList.add("seen");

        if (REDUCE) return;

        document.addEventListener("click", function (e) {
            var sum = e.target.closest("summary");
            var box = sum && sum.parentElement;
            if (!box || !box.matches(".advanced, .faq-item") || !box.animate) return;
            e.preventDefault();
            var from = box.offsetHeight;
            var closing = box.open && !box.classList.contains("closing");
            if (box._fold) { box._fold.onfinish = null; box._fold.cancel(); }
            box.open = true;
            box.classList.toggle("closing", closing);
            var edge = box.offsetHeight - box.clientHeight;
            var to = closing ? sum.offsetHeight + edge : box.offsetHeight;
            box.style.overflow = "hidden";
            box._fold = box.animate([{ height: from + "px" }, { height: to + "px" }],
                { duration: 480, easing: "cubic-bezier(0.16, 1, 0.3, 1)", fill: "forwards" });
            box._fold.onfinish = function () {
                if (closing) box.open = false;
                box.classList.remove("closing");
                box.style.overflow = "";
                box._fold.cancel();
                box._fold = null;
            };
        });

        document.addEventListener("pointerdown", function (e) {
            var b = e.target.closest(".launch-btn, .preset-row button");
            if (!b || b.disabled) return;
            var r = b.getBoundingClientRect(), size = Math.max(r.width, r.height) * 2.2;
            var dot = h("i", "ripple");
            dot.style.width = dot.style.height = size + "px";
            dot.style.left = (e.clientX - r.left - size / 2) + "px";
            dot.style.top = (e.clientY - r.top - size / 2) + "px";
            b.appendChild(dot);
            setTimeout(function () { dot.remove(); }, 700);
        });
    }

    function initOutputDelegation() {
        var out = $("#terminalOutput");
        if (!out) return;
        out.addEventListener("click", function (e) {
            var row = e.target.closest("[data-switch-strategy]");
            if (row) { switchStrategy(row.getAttribute("data-switch-strategy")); return; }
            if (e.target.closest("#exportCsvBtn")) exportCsv();
        });
        out.addEventListener("keydown", function (e) {
            if (e.key !== "Enter" && e.key !== " ") return;
            var row = e.target.closest("[data-switch-strategy]");
            if (row) { e.preventDefault(); switchStrategy(row.getAttribute("data-switch-strategy")); }
        });
    }

    async function submitBacktest() {
        if (busy) return;
        var btn = $("#submitBtn"), out = $("#terminalOutput");
        if (!btn || !out) return;

        busy = true;
        var originalHTML = btn.innerHTML;
        btn.innerHTML = "<span>Running 4-strategy benchmark &amp; permutation audit…</span><span class=\"spin\" aria-hidden=\"true\"></span>";
        btn.disabled = true;
        out.classList.add("is-loading");
        var steps = $(".pipeline");
        if (steps) steps.classList.add("running");

        var payload = new URLSearchParams({
            ticker: document.getElementById("ticker").value.trim(),
            strategy: document.getElementById("strategy").value,
            period: document.getElementById("period").value,
            capital: document.getElementById("capital").value,
            n_estimators: document.getElementById("n_estimators").value,
            confidence: document.getElementById("confidence").value,
            fee_pct: document.getElementById("fee_pct").value,
            forecast_days: document.getElementById("forecast_days").value,
            n_sims: document.getElementById("n_sims").value
        });

        try {
            var res = await fetch("/", {
                method: "POST",
                headers: { "Content-Type": "application/x-www-form-urlencoded" },
                body: payload.toString()
            });
            var html = await res.text();
            var doc = new DOMParser().parseFromString(html, "text/html");
            var next = doc.getElementById("terminalOutput");
            if (!next) throw new Error("Unexpected server response (HTTP " + res.status + "). Check the ticker and try again.");

            var nodes = Array.prototype.slice.call(next.childNodes).map(function (n) { return document.importNode(n, true); });
            out.replaceChildren.apply(out, nodes);

            // keep the server-normalised ticker in the field when a run succeeded
            var nt = doc.getElementById("ticker");
            var tickerInput = $("#ticker");
            if (nt && nt.value && tickerInput && out.querySelector("#equitySvg")) tickerInput.value = nt.value;
            updateTicket();

            initOutput();

            var top = out.getBoundingClientRect().top;
            if (top > window.innerHeight * 0.85) {
                scrollToY(window.scrollY + top - 90);
            }
        } catch (err) {
            toast("Simulation request failed: " + (err && err.message ? err.message : err));
        } finally {
            btn.innerHTML = originalHTML;
            btn.disabled = false;
            out.classList.remove("is-loading");
            if (steps) steps.classList.remove("running");
            busy = false;
        }
    }

    /* ---------------------------------------------------------------------
       Portfolio Lab
       --------------------------------------------------------------------- */
    function corrColor(v) {
        if (v >= 0.7) return "rgba(142,142,142," + (0.16 + clamp((v - 0.7) / 0.3, 0, 1) * 0.32).toFixed(2) + ")";
        if (v <= 0.25) return "rgba(198,255,58," + (0.12 + clamp(0.25 - v, 0, 1) * 0.3).toFixed(2) + ")";
        return "rgba(255,255,255,0.08)";
    }

    function renderPortfolio(d) {
        var cur = esc(d.currency == null ? "" : d.currency);
        var tickers = (d.tickers || []).map(esc);
        var ratio = Number(d.diversification_ratio);
        var good = ratio >= 1.15;
        var amt = function (v) { return Number(v).toLocaleString(); };

        var corrHead = tickers.map(function (t) { return "<th>" + t + "</th>"; }).join("");
        var corrRows = (d.corr_matrix || []).map(function (row, r) {
            var cells = row.map(function (val, c) {
                var v = Number(val);
                if (r === c) return '<td class="corr-cell corr-self">' + v.toFixed(2) + "</td>";
                return '<td class="corr-cell" style="background:' + corrColor(v) + '">' + v.toFixed(2) + "</td>";
            }).join("");
            return "<tr><td><strong>" + (tickers[r] || "") + "</strong></td>" + cells + "</tr>";
        }).join("");

        var weightRows = (d.weights_table || []).map(function (w) {
            var eqw = clamp(Number(w.eq_weight_pct), 0, 100), mvw = clamp(Number(w.mv_weight_pct), 0, 100);
            return "<tr><td><strong>" + esc(w.ticker) + "</strong></td>" +
                "<td>" + esc(w.vol_pct) + "%</td>" +
                '<td><div class="wbar eq"><i style="--w:' + eqw + '%"></i><span>' + esc(w.eq_weight_pct) + "%</span></div></td>" +
                '<td><div class="wbar mv"><i style="--w:' + mvw + '%"></i><span class="acid">' + esc(w.mv_weight_pct) + "%</span></div></td></tr>";
        }).join("");

        return '' +
            '<div class="section-head">' +
                '<h2>Portfolio diversification &amp; tail risk (' + tickers.length + ' assets)</h2>' +
                '<div class="header-actions"><span class="verdict ' + (good ? "win" : "loss") + '">DIVERSIFICATION RATIO: ' + esc(d.diversification_ratio) + 'x</span></div>' +
            '</div>' +
            '<div class="sections" data-sections="portfolio"><div data-panel="Risk"><div class="bento">' +
                '<div class="glass kpi-card highlight cell c-4 r-2">' +
                    '<span class="kpi-label">DIVERSIFICATION RATIO</span>' +
                    '<div class="div-ring-wrap"><div class="div-ring">' +
                        '<svg viewBox="0 0 100 100" aria-hidden="true"><circle class="track" cx="50" cy="50" r="46"></circle>' +
                        '<circle class="meter ' + (good ? "good" : "bad") + '" cx="50" cy="50" r="46" data-frac="' + clamp(ratio - 1, 0, 1).toFixed(3) + '"></circle></svg>' +
                        '<div class="center"><b data-odo="p.ratio">' + esc(d.diversification_ratio) + 'x</b><small>' + (good ? "WELL SPREAD" : "CROWDED") + '</small></div>' +
                    '</div></div>' +
                    '<span class="kpi-delta muted">ABOVE 1.25 = REAL DIVERSIFICATION. NEAR 1.00 = LOCKSTEP.</span>' +
                '</div>' +
                '<div class="glass kpi-card cell c-8">' +
                    '<span class="kpi-label">MIN-VARIANCE vs. EQUAL VOL</span>' +
                    '<span class="kpi-val acid" data-odo="p.mv">' + esc(d.min_var_vol_pct) + '% <span class="muted">/ ' + esc(d.equal_vol_pct) + '%</span></span>' +
                    '<span class="kpi-delta pos">ANNUALIZED PORTFOLIO VOLATILITY</span>' +
                    '<p class="kpi-note">The first number is the volatility of the minimum-variance mix. The second is the same assets held at equal weight.</p>' +
                '</div>' +
                '<div class="glass kpi-card cell c-4">' +
                    '<span class="kpi-label">PORTFOLIO 95% VaR</span>' +
                    '<span class="kpi-val neg-text" data-odo="p.var">-' + cur + amt(d.var_95_amount) + '</span>' +
                    '<span class="kpi-delta muted">-' + esc(d.var_95_pct) + '% TAIL LOSS THRESHOLD</span>' +
                '</div>' +
                '<div class="glass kpi-card cell c-4">' +
                    '<span class="kpi-label">PORTFOLIO 95% CVaR</span>' +
                    '<span class="kpi-val neg-text" data-odo="p.cvar">-' + cur + amt(d.cvar_95_amount) + '</span>' +
                    '<span class="kpi-delta muted">-' + esc(d.cvar_95_pct) + '% WORST-5% CRASH AVG</span>' +
                '</div>' +
            '</div></div><div data-panel="Holdings"><div class="bento">' +
                '<section class="glass cell c-6">' +
                    '<div class="panel-header"><span>Pairwise correlation matrix</span><span class="mono-dim">Grey ≥ 0.70 = high concentration</span></div>' +
                    '<div class="table-scroll" data-lenis-prevent><table class="trade-table corr-table"><thead><tr><th>ASSET</th>' + corrHead + '</tr></thead><tbody>' + corrRows + '</tbody></table></div>' +
                    '<div class="corr-legend"><span><i style="background:rgba(142,142,142,0.45)"></i>0.70 and above</span><span><i style="background:rgba(255,255,255,0.2)"></i>moderate</span><span><i style="background:rgba(198,255,58,0.4)"></i>0.25 and below</span></div>' +
                '</section>' +
                '<section class="glass cell c-6">' +
                    '<div class="panel-header"><span>Optimal minimum-variance allocation</span></div>' +
                    '<div class="table-scroll" data-lenis-prevent><table class="trade-table"><thead><tr><th>ASSET</th><th>ANNUAL VOL</th><th>EQUAL WEIGHT</th><th>MIN-VARIANCE WEIGHT</th></tr></thead><tbody>' + weightRows + '</tbody></table></div>' +
                '</section>' +
            '</div></div></div>';
    }

    function initPortfolio() {
        var portForm = $("#portfolioForm");
        if (!portForm) return;

        portForm.addEventListener("submit", async function (e) {
            e.preventDefault();
            var btn = document.getElementById("portSubmitBtn");
            var out = document.getElementById("portfolioResults");
            var orig = btn.innerHTML;
            btn.innerHTML = "<span>Computing Cholesky correlation &amp; portfolio VaR…</span><span class=\"spin\" aria-hidden=\"true\"></span>";
            btn.disabled = true;

            try {
                var res = await fetch("/api/portfolio", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        tickers: document.getElementById("portTickers").value,
                        capital: document.getElementById("portCapital").value,
                        period: document.getElementById("period") ? document.getElementById("period").value : "2y",
                        forecast_days: document.getElementById("portDays").value
                    })
                });
                var d = await res.json();
                if (!res.ok) throw new Error(d.error || "Portfolio calculation failed");

                out.innerHTML = renderPortfolio(d);
                initSections(out);
                runOdometers(out);
                requestAnimationFrame(function () {
                    requestAnimationFrame(function () {
                        $$(".div-ring .meter", out).forEach(function (m) {
                            m.style.strokeDashoffset = String(289 * (1 - parseFloat(m.getAttribute("data-frac") || "0")));
                        });
                    });
                });
            } catch (err) {
                out.innerHTML = '<section class="glass cell error-box">[!] ' + esc(err.message) + "</section>";
            } finally {
                btn.innerHTML = orig;
                btn.disabled = false;
            }
        });
    }

    /* =====================================================================
       LABS: Hedging lab + Long-term plan. Results are drawn as inline SVG.
       ===================================================================== */
    var UNH = "rgba(255,255,255,0.5)", LIME = "#C6FF3A", WHITE = "#FFFFFF", GREY = "#8E8E8E";

    function amt(cur, v, dec) {
        v = Number(v);
        var s = Math.abs(v).toLocaleString(cur === "\u20b9" ? "en-IN" : "en-US", { minimumFractionDigits: dec || 0, maximumFractionDigits: dec || 0 });
        return (v < 0 ? "-" : "") + cur + s;
    }
    function compact(cur, v) {
        v = Number(v);
        var a = Math.abs(v), sgn = v < 0 ? "-" : "";
        if (cur === "\u20b9") {
            if (a >= 1e7) return sgn + cur + (a / 1e7).toFixed(2) + " Cr";
            if (a >= 1e5) return sgn + cur + (a / 1e5).toFixed(2) + " L";
            if (a >= 1e3) return sgn + cur + (a / 1e3).toFixed(1) + "K";
            return sgn + cur + a.toFixed(0);
        }
        if (a >= 1e9) return sgn + cur + (a / 1e9).toFixed(2) + "B";
        if (a >= 1e6) return sgn + cur + (a / 1e6).toFixed(2) + "M";
        if (a >= 1e3) return sgn + cur + (a / 1e3).toFixed(1) + "K";
        return sgn + cur + a.toFixed(0);
    }
    function pc(v, d) { return Number(v).toFixed(d == null ? 1 : d) + "%"; }
    function sgn(v, d) { v = Number(v); return (v > 0 ? "+" : "") + v.toFixed(d == null ? 1 : d) + "%"; }
    function cleanNum(id) {
        var el = document.getElementById(id);
        return el ? String(el.value).replace(/[^0-9.\-]/g, "") : "";
    }
    function lineKey(color, label, dash) {
        return '<span><i style="display:inline-block;width:16px;height:0;border-top:2px ' + (dash ? "dashed " : "solid ") + color + ';margin-right:7px;vertical-align:middle"></i>' + label + "</span>";
    }
    function niceTicks(lo, hi, n) {
        var span = hi - lo;
        if (!(span > 0)) return [lo];
        var step = Math.pow(10, Math.floor(Math.log(span / n) / Math.LN10)), err = span / n / step;
        step *= err >= 7.5 ? 10 : err >= 3.5 ? 5 : err >= 1.5 ? 2 : 1;
        var t = [], v = Math.ceil(lo / step - 1e-9) * step;
        while (v <= hi + step * 1e-9) { t.push(+v.toFixed(10)); v += step; }
        return t;
    }

    /* A small, dependency-free line / band chart. Returns an SVG string. */
    function svgChart(o) {
        var NARROW = window.innerWidth < 700, W = NARROW ? 440 : 760, H = o.h || 330, L = NARROW ? Math.min(o.l || 64, 58) : (o.l || 64), R = NARROW ? Math.min(o.r || 78, 26) : (o.r || 78), T = 14, B = 34, iw = W - L - R, ih = H - T - B, i;
        var xmin = o.xmin, xmax = o.xmax, ymin = Infinity, ymax = -Infinity;
        function eat(a) { for (var k = 0; k < a.length; k++) { if (a[k] < ymin) ymin = a[k]; if (a[k] > ymax) ymax = a[k]; } }
        (o.series || []).forEach(function (s) { eat(s.y); });
        (o.bands || []).forEach(function (b) { eat(b.lo); eat(b.hi); });
        (o.hlines || []).forEach(function (l) { if (!l.noscale) eat([l.y]); });
        var pad = (ymax - ymin) * 0.06 || 1;
        ymin = o.ymin != null ? o.ymin : ymin - pad;
        ymax = o.ymax != null ? o.ymax : ymax + pad;
        function X(x) { return L + (x - xmin) / ((xmax - xmin) || 1) * iw; }
        function Y(y) { return T + (1 - (y - ymin) / ((ymax - ymin) || 1)) * ih; }
        var f = function (n) { return n.toFixed(1); };
        var out = '<svg class="viz-svg" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(o.label || "chart") + '">';

        var yt = niceTicks(ymin, ymax, 5);
        out += '<g class="grid">';
        yt.forEach(function (v) { out += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + f(Y(v)) + '" y2="' + f(Y(v)) + '"/>'; });
        out += "</g>";
        yt.forEach(function (v) { out += '<text x="' + (L - 10) + '" y="' + f(Y(v) + 3.5) + '" text-anchor="end">' + esc(o.yFmt ? o.yFmt(v) : v) + "</text>"; });
        (o.xTicks || []).forEach(function (t) { out += '<text x="' + f(X(t.x)) + '" y="' + (H - 10) + '" text-anchor="middle">' + esc(t.label) + "</text>"; });
        if (o.zero && ymin < 0 && ymax > 0) out += '<line class="axis-zero" x1="' + L + '" x2="' + (W - R) + '" y1="' + f(Y(0)) + '" y2="' + f(Y(0)) + '"/>';

        (o.bands || []).forEach(function (b) {
            var d = "";
            for (i = 0; i < b.x.length; i++) d += (i ? "L" : "M") + f(X(b.x[i])) + " " + f(Y(b.hi[i]));
            for (i = b.x.length - 1; i >= 0; i--) d += "L" + f(X(b.x[i])) + " " + f(Y(b.lo[i]));
            out += '<path class="band" d="' + d + 'Z" style="fill:' + b.c + ";--op:" + (b.op == null ? 0.2 : b.op) + '"/>';
        });
        (o.hlines || []).forEach(function (l) {
            out += '<line class="ref" x1="' + L + '" x2="' + (W - R) + '" y1="' + f(Y(l.y)) + '" y2="' + f(Y(l.y)) + '" style="stroke:' + l.c + '"/>';
            if (l.label) out += '<text x="' + (L + 8) + '" y="' + f(Y(l.y) - 7) + '" style="fill:' + l.c + '">' + esc(l.label) + "</text>";
        });
        (o.vlines || []).forEach(function (l) {
            out += '<line class="ref" x1="' + f(X(l.x)) + '" x2="' + f(X(l.x)) + '" y1="' + T + '" y2="' + (T + ih) + '" style="stroke:' + l.c + '"/>';
            if (l.label) out += '<text x="' + f(X(l.x) + 7) + '" y="' + (T + 12) + '" style="fill:' + l.c + '">' + esc(l.label) + "</text>";
        });
        (o.series || []).forEach(function (s) {
            var d = "";
            for (i = 0; i < s.y.length; i++) d += (i ? "L" : "M") + f(X(s.x[i])) + " " + f(Y(s.y[i]));
            if (s.area) {
                var base = Y(Math.max(ymin, 0));
                out += '<path class="band" d="' + d + "L" + f(X(s.x[s.x.length - 1])) + " " + f(base) + "L" + f(X(s.x[0])) + " " + f(base) + 'Z" style="fill:' + s.c + ";--op:" + (s.area === true ? 0.14 : s.area) + '"/>';
            }
            out += '<path class="ln ' + (s.dash ? "fade" : "draw") + '"' + (s.dash ? ' stroke-dasharray="' + s.dash + '"' : ' pathLength="1"') + ' d="' + d + '" style="stroke:' + s.c + ";stroke-width:" + (s.w || 2) + '"/>';
            if (s.label) out += '<text class="end" x="' + f(X(s.x[s.x.length - 1]) + 8) + '" y="' + f(Y(s.y[s.y.length - 1]) + 3.5) + '" style="fill:' + s.c + '">' + esc(s.label) + "</text>";
        });
        (o.points || []).forEach(function (p) {
            out += '<circle cx="' + f(X(p.x)) + '" cy="' + f(Y(p.y)) + '" r="4" style="fill:' + p.c + '"/>';
        });
        return out + "</svg>";
    }

    /* shared submit -> fetch -> render flow for both labs */
    function labForm(cfg) {
        var form = document.getElementById(cfg.form);
        if (!form) return;
        form.addEventListener("submit", async function (e) {
            e.preventDefault();
            var btn = document.getElementById(cfg.button), out = document.getElementById(cfg.out), orig = btn.innerHTML;
            btn.innerHTML = "<span>" + cfg.busy + '</span><span class="spin" aria-hidden="true"></span>';
            btn.disabled = true;
            try {
                var res = await fetch(cfg.url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cfg.payload()) });
                var d;
                try { d = await res.json(); } catch (_) { throw new Error("The server sent an unreadable reply (it may have timed out). Please try again."); }
                if (!res.ok) throw new Error(d.error || "Request failed");
                out.classList.remove("boot-in");
                out.innerHTML = cfg.render(d);
                initSections(out);
                $$(".glass, .section-head", out).forEach(function (el, i) { el.style.setProperty("--bi", i); });
                void out.offsetWidth;
                out.classList.add("boot-in");
                clearTimeout(out.__boot);
                out.__boot = setTimeout(function () { out.classList.remove("boot-in"); }, 2700);
                setTimeout(function () { scrollToY(out.getBoundingClientRect().top + window.scrollY - 130); }, 80);
            } catch (err) {
                out.innerHTML = '<section class="glass cell error-box">[!] ' + esc(err.message) + "</section>";
            } finally {
                btn.innerHTML = orig;
                btn.disabled = false;
            }
        });
    }

    function initLabPresets() {
        $$(".lab-preset").forEach(function (btn) {
            btn.addEventListener("click", function () {
                var t = document.getElementById(btn.getAttribute("data-target"));
                if (t) t.value = btn.getAttribute("data-value");
            });
        });
    }

    /* ---------------------------------------------------------------- hedging */
    var HEDGE_SHORT = { put: "PROTECTIVE PUT", collar: "COLLAR", beta: "MARKET HEDGE" };

    function renderHedge(d) {
        var cur = d.currency, by = {};
        d.strategies.forEach(function (s) { by[s.key] = s; });
        var u = by.unhedged, pu = by.put, co = by.collar, be = by.beta;
        var best = d.best_value_key, low = d.lowest_cvar_key;
        var money = function (v) { return amt(cur, v); };
        var neg = function (v) { return '<span class="neg-text">' + esc(v) + "</span>"; };

        var chip = best
            ? '<span class="verdict win">BEST VALUE: ' + HEDGE_SHORT[best] + "</span>"
            : '<span class="verdict loss">NO HEDGE REDUCED TAIL RISK</span>';

        /* KPI cards */
        var costTxt = function (s) { return s.cost_amount < 0 ? "CREDIT " + money(-s.cost_amount) : money(s.cost_amount); };
        var kpi =
            '<div class="glass kpi-card highlight cell c-3">' +
                '<span class="kpi-label">UNHEDGED 95% CVaR</span>' +
                '<span class="kpi-val neg-text">-' + money(u.cvar_amount).replace("-", "") + "</span>" +
                '<span class="kpi-delta muted">-' + pc(u.cvar_pct) + " AVERAGE OF THE WORST 5% OF OUTCOMES</span>" +
                '<p class="kpi-note">Over ' + d.horizon_days + " trading days, using " + pc(d.sigma_realized_pct, 0) + " annual volatility.</p>" +
            "</div>" +
            '<div class="glass kpi-card cell c-3">' +
                '<span class="kpi-label">PROTECTIVE PUT &middot; ' + d.put_strike_pct + "%</span>" +
                '<span class="kpi-val acid">' + costTxt(pu) + "</span>" +
                '<span class="kpi-delta muted">' + pc(pu.cost_pct, 2) + " OF THE POSITION, UPFRONT</span>" +
                '<p class="kpi-note">Worst case ' + neg(pc(pu.worst_pct)) + ". Tail loss falls to -" + pc(pu.cvar_pct) + ". Unlimited upside.</p>" +
            "</div>" +
            '<div class="glass kpi-card cell c-3">' +
                '<span class="kpi-label">COLLAR &middot; ' + d.put_strike_pct + "% / " + d.call_cap_pct + "%</span>" +
                '<span class="kpi-val acid">' + costTxt(co) + "</span>" +
                '<span class="kpi-delta muted">' + (co.cost_pct < 0 ? "NET CREDIT " : "NET COST ") + pc(Math.abs(co.cost_pct), 2) + " OF THE POSITION</span>" +
                '<p class="kpi-note">Worst case ' + neg(pc(co.worst_pct)) + ", best case " + sgn(co.best_pct) + ". You sell the upside above " + d.call_cap_pct + "% to pay for the floor.</p>" +
            "</div>" +
            '<div class="glass kpi-card cell c-3">' +
                '<span class="kpi-label">MARKET HEDGE &middot; ' + d.benchmark + "</span>" +
                (be
                    ? '<span class="kpi-val acid">&beta; ' + Number(d.beta).toFixed(2) + "</span>" +
                      '<span class="kpi-delta muted">CORRELATION ' + Number(d.correlation).toFixed(2) + " TO THE MARKET</span>" +
                      '<p class="kpi-note">Shorting index futures cuts tail loss only to -' + pc(be.cvar_pct) + ", because most of this stock's risk is its own, not the market's.</p>"
                    : '<span class="kpi-val muted">N/A</span><span class="kpi-delta muted">BENCHMARK DATA UNAVAILABLE</span><p class="kpi-note">Benchmark prices could not be downloaded, so the market hedge was skipped.</p>') +
            "</div>";

        /* charts */
        var pf = d.payoff;
        var payoff = svgChart({
            label: "Profit and loss at expiry for each hedge", h: 320, zero: true, xmin: -40, xmax: 40,
            yFmt: function (v) { return v + "%"; },
            xTicks: [-40, -20, 0, 20, 40].map(function (v) { return { x: v, label: (v > 0 ? "+" : "") + v + "%" }; }),
            vlines: [{ x: 0, c: "rgba(255,255,255,0.18)" }],
            series: [
                { x: pf.move_pct, y: pf.unhedged, c: UNH, w: 1.6, dash: "5 5" },
                { x: pf.move_pct, y: pf.collar, c: WHITE, w: 2.2 },
                { x: pf.move_pct, y: pf.put, c: LIME, w: 2.6 }
            ]
        });
        var ds = d.dist, dSeries = [{ x: ds.x, y: ds.unhedged, c: UNH, w: 1.6, area: 0.1 }, { x: ds.x, y: ds.collar, c: WHITE, w: 2 }, { x: ds.x, y: ds.put, c: LIME, w: 2.4, area: 0.1 }];
        if (be) dSeries.push({ x: ds.x, y: ds.beta, c: GREY, w: 1.6, dash: "2 4" });
        var dens = svgChart({
            label: "Distribution of outcomes", h: 320, ymin: 0, xmin: -50, xmax: 60, l: 44, r: 20,
            yFmt: function (v) { return v + "%"; },
            xTicks: [-40, -20, 0, 20, 40].map(function (v) { return { x: v, label: (v > 0 ? "+" : "") + v + "%" }; }),
            vlines: [{ x: 0, c: "rgba(255,255,255,0.2)" }],
            series: dSeries
        });

        /* head to head */
        var rows = d.strategies.map(function (s) {
            var tags = "";
            if (s.key === best) tags += ' <span class="tag lime">BEST VALUE</span>';
            if (s.key === low && low !== best) tags += ' <span class="tag">LOWEST TAIL RISK</span>';
            var cost = s.key === "unhedged" ? "&mdash;" : (s.cost_amount < 0 ? "credit " + money(-s.cost_amount) : money(s.cost_amount)) + ' <span class="muted">(' + pc(s.cost_pct, 2) + ")</span>";
            var eff = s.efficiency == null ? "&mdash;" : s.cvar_reduction_pct <= 0 ? '<span class="muted">none</span>' : Number(s.efficiency).toFixed(1) + "&times;";
            return "<tr" + (s.key === best ? ' class="sel"' : "") + "><td><strong>" + esc(s.label) + "</strong>" + tags + "</td><td>" + cost + "</td>" +
                "<td>" + sgn(s.mean_pct, 2) + "</td><td>-" + pc(s.var_pct) + "</td><td>-" + pc(s.cvar_pct) + "</td>" +
                "<td>" + neg(pc(s.worst_pct)) + "</td><td>" + (s.best_pct == null ? "no cap" : sgn(s.best_pct)) + "</td><td>" + eff + "</td></tr>";
        }).join("");

        var menu = d.menu.map(function (m) {
            return "<tr" + (m.selected ? ' class="sel"' : "") + "><td><strong>" + m.strike_pct + "%</strong> <span class=\"muted\">" + esc(cur + Number(m.strike_price).toLocaleString(cur === "\u20b9" ? "en-IN" : "en-US", { maximumFractionDigits: 2 })) + "</span></td>" +
                "<td>" + money(m.premium_amount) + ' <span class="muted">(' + pc(m.premium_pct, 2) + ")</span></td>" +
                "<td>" + neg(pc(m.floor_pct)) + "</td><td>+" + pc(m.breakeven_pct, 2) + "</td><td>-" + pc(m.cvar_pct) + "</td></tr>";
        }).join("");

        return '' +
            '<div class="section-head"><h2>Hedging ' + esc(d.ticker) + " for " + d.horizon_days + " trading days (" + money(d.capital) + ' position)</h2><div class="header-actions">' + chip + "</div></div>" +
            '<div class="sections" data-sections="hedge"><div data-panel="Overview"><div class="bento">' + kpi +
                '<section class="glass cell c-7">' +
                    '<div class="panel-header"><span>Profit &amp; loss at expiry</span><div class="legend-group">' + lineKey(UNH, "UNHEDGED", true) + lineKey(LIME, "PUT") + lineKey(WHITE, "COLLAR") + "</div></div>" +
                    '<div class="viz-box">' + payoff + "</div>" +
                    '<p class="fine-print">Horizontal axis is how far the stock moves by expiry. The put draws a floor under the loss; the collar adds a ceiling on the gain.</p>' +
                "</section>" +
                '<section class="glass cell c-5">' +
                    '<div class="panel-header"><span>Where outcomes land</span><div class="legend-group">' + lineKey(UNH, "UNHEDGED") + lineKey(LIME, "PUT") + lineKey(WHITE, "COLLAR") + (be ? lineKey(GREY, "MARKET", true) : "") + "</div></div>" +
                    '<div class="viz-box">' + dens + "</div>" +
                    '<p class="fine-print">Share of ' + Number(d.n_sims).toLocaleString() + " simulations ending in each 2% band. A tall narrow hump near zero means less risk.</p>" +
                "</section>" +
            '</div></div><div data-panel="Compare"><div class="bento">' +
                '<section class="glass cell c-12">' +
                    '<div class="panel-header"><span>Head to head</span><span class="mono-dim">Same ' + Number(d.n_sims).toLocaleString() + " simulated futures</span></div>" +
                    '<div class="table-scroll" data-lenis-prevent><table class="trade-table"><thead><tr><th>STRATEGY</th><th>UPFRONT COST</th><th>AVG RETURN</th><th>95% VaR</th><th>95% CVaR</th><th>WORST CASE</th><th>BEST CASE</th><th>TAIL RISK REMOVED PER 1% GIVEN UP</th></tr></thead><tbody>' + rows + "</tbody></table></div>" +
                "</section>" +
                '<section class="glass cell c-7">' +
                    '<div class="panel-header"><span>Protection menu</span><span class="mono-dim">Put at each strike</span></div>' +
                    '<div class="table-scroll" data-lenis-prevent><table class="trade-table"><thead><tr><th>STRIKE</th><th>PREMIUM</th><th>WORST CASE</th><th>BREAK-EVEN</th><th>95% CVaR AFTER</th></tr></thead><tbody>' + menu + "</tbody></table></div>" +
                    '<p class="fine-print">Closer strikes buy a tighter floor but cost far more. The 5%-below put is usually the knee of the curve.</p>' +
                "</section>" +
                '<section class="glass cell c-5">' +
                    '<div class="panel-header"><span>Assumptions</span></div>' +
                    '<div class="stat-list">' +
                        "<div><span>Spot price</span><b>" + esc(cur + Number(d.spot).toLocaleString(cur === "\u20b9" ? "en-IN" : "en-US", { maximumFractionDigits: 2 })) + "</b></div>" +
                        "<div><span>Realized volatility</span><b>" + pc(d.sigma_realized_pct) + "</b></div>" +
                        "<div><span>Volatility used to price options</span><b>" + pc(d.sigma_option_pct) + "</b></div>" +
                        "<div><span>Drift used for outcomes</span><b>" + sgn(d.drift_pct) + " a year</b></div>" +
                        "<div><span>Interest rate</span><b>" + pc(d.rate_pct) + "</b></div>" +
                    "</div>" +
                    '<p class="fine-print">Educational model. Real option quotes include skew, spreads and lot sizes. Drift is capped at &plusmn;25% a year so one hot streak does not flatter a hedge.</p>' +
                "</section>" +
            "</div></div></div>";
    }

    function initHedge() {
        labForm({
            form: "hedgeForm", button: "hedgeSubmitBtn", out: "hedgeResults", url: "/api/hedge",
            busy: "Pricing options &amp; simulating outcomes…", render: renderHedge,
            payload: function () {
                return {
                    ticker: document.getElementById("hedgTicker").value, capital: cleanNum("hedgCapital"),
                    horizon_days: document.getElementById("hedgDays").value, put_strike_pct: document.getElementById("hedgStrike").value,
                    call_cap_pct: document.getElementById("hedgCap").value, hedge_ratio_pct: document.getElementById("hedgRatio").value,
                    iv_premium_pct: document.getElementById("hedgIv").value, period: "2y"
                };
            }
        });
    }

    /* ---------------------------------------------------------------- long-term plan */
    function renderPlan(d) {
        var cur = d.currency, hist = d.history;
        var C = function (v) { return compact(cur, v); };
        var goalOn = d.goal_today > 0, odds = d.prob_goal_pct;
        var chip = !goalOn ? '<span class="verdict loss">NO GOAL SET</span>'
            : '<span class="verdict ' + (odds >= 70 ? "win" : "loss") + '">GOAL ODDS ' + pc(odds, 0) + "</span>";
        var req = d.required_sip || {}, sip = d.monthly_sip;
        var reqOk = req["80"] != null && sip >= req["80"];

        var kpi =
            '<div class="glass kpi-card highlight cell c-4">' +
                '<span class="kpi-label">' + (goalOn ? "ODDS OF REACHING YOUR GOAL" : "MEDIAN OUTCOME") + "</span>" +
                '<span class="kpi-val acid">' + (goalOn ? pc(odds, 0) : C(d.median_end)) + "</span>" +
                '<span class="kpi-delta muted">' + (goalOn ? "TARGET " + C(d.goal_nominal) + " IN " + d.years + "-YEAR MONEY (" + C(d.goal_today) + " TODAY)" : d.years + " YEARS, NOMINAL") + "</span>" +
                '<p class="kpi-note">Share of ' + Number(d.n_sims).toLocaleString() + " simulated futures that end at or above the goal, after inflation of " + pc(d.inflation_pct, 0) + " a year.</p>" +
            "</div>" +
            '<div class="glass kpi-card cell c-4">' +
                '<span class="kpi-label">MEDIAN OUTCOME</span>' +
                '<span class="kpi-val">' + C(d.median_end) + "</span>" +
                '<span class="kpi-delta pos">' + C(d.median_end_real) + " IN TODAY'S MONEY</span>" +
                '<p class="kpi-note">You put in ' + C(d.total_invested) + " over " + d.years + " years. Half of the runs end above this and half below.</p>" +
            "</div>" +
            '<div class="glass kpi-card cell c-4">' +
                '<span class="kpi-label">BAD-LUCK CASE (5TH PERCENTILE)</span>' +
                '<span class="kpi-val">' + C(d.p5_end) + "</span>" +
                '<span class="kpi-delta muted">' + C(d.p5_end_real) + " IN TODAY'S MONEY</span>" +
                '<p class="kpi-note">95 out of 100 futures beat this. Chance of ending below what you invested: ' + pc(d.prob_loss_pct) + ".</p>" +
            "</div>";

        var fanX = d.year_axis, fanTicks = [];
        var stepT = d.years <= 10 ? 1 : 5;
        for (var yv = 0; yv <= d.years; yv += stepT) fanTicks.push({ x: yv, label: yv + "y" });
        var fan = svgChart({
            label: "Range of outcomes for the investment plan", h: 300, ymin: 0, xmin: 0, xmax: d.years, l: 74, r: 24,
            yFmt: function (v) { return C(v); }, xTicks: fanTicks,
            hlines: goalOn ? [{ y: d.goal_nominal, c: WHITE, label: "GOAL " + C(d.goal_nominal) }] : [],
            bands: [{ x: fanX, lo: d.p5, hi: d.p95, c: LIME, op: 0.1 }, { x: fanX, lo: d.p25, hi: d.p75, c: LIME, op: 0.2 }],
            series: [
                { x: fanX, y: d.invested_path, c: UNH, w: 1.6, dash: "5 5" },
                { x: fanX, y: d.p50, c: LIME, w: 2.8 }
            ]
        });

        var needRows = [["Coin flip", "50"], ["Comfortable", "80"], ["Near certain", "90"]].map(function (r) {
            var v = req[r[1]];
            return "<div><span>" + r[0] + " &middot; " + r[1] + "% odds</span><b>" + (v == null ? "n/a" : amt(cur, Math.round(v)) + " a month") + "</b></div>";
        }).join("");
        var need = goalOn
            ? '<section class="glass cell c-4"><div class="panel-header"><span>The SIP you need</span></div><div class="stat-list">' + needRows +
              "<div><span>Your SIP</span><b class=\"" + (reqOk ? "acid" : "") + "\">" + amt(cur, Math.round(sip)) + " a month</b></div></div>" +
              '<p class="fine-print">' + (req["80"] == null ? "This goal is out of reach at any realistic SIP." : reqOk ? "Your SIP clears the 80% bar. Starting later or skipping the yearly step-up would erode that margin." : "At your current SIP the goal is a stretch. A yearly step-up or a longer horizon moves the odds fastest.") + "</p></section>"
            : '<section class="glass cell c-4"><div class="panel-header"><span>The SIP you need</span></div><p class="fine-print">Enter a goal in the plan builder to see the monthly SIP needed for 50%, 80% and 90% odds.</p></section>';

        var histHtml = "";
        if (hist) {
            var n = hist.labels.length, ht = [], hs = Math.max(1, Math.round(n / 5));
            for (var k = 0; k < n; k += hs) ht.push({ x: k, label: hist.labels[k].slice(0, 4) });
            var idx = hist.labels.map(function (_, i) { return i; });
            var hchart = svgChart({
                label: "SIP versus lump sum on real history", h: 320, ymin: 0, xmin: 0, xmax: n - 1, l: 74, r: 24,
                yFmt: function (v) { return C(v); }, xTicks: ht,
                series: [
                    { x: idx, y: hist.invested, c: UNH, w: 1.6, dash: "5 5" },
                    { x: idx, y: hist.lump_value, c: WHITE, w: 2 },
                    { x: idx, y: hist.sip_value, c: LIME, w: 2.6 }
                ]
            });
            var wr = hist.sip_win_rate_pct;
            var lesson = wr == null ? "" : wr < 50
                ? "In a rising market a lump sum usually wins, because the money works for longer. A SIP's strength is discipline and a smoother entry, not a higher return."
                : "Over rolling windows the SIP kept pace or won, because it avoided putting everything in just before a fall.";
            histHtml =
                '<section class="glass cell c-7"><div class="panel-header"><span>SIP vs. lump sum on ' + esc(d.ticker) + '</span><div class="legend-group">' + lineKey(LIME, "SIP") + lineKey(WHITE, "LUMP SUM") + lineKey(UNH, "MONEY IN", true) + "</div></div>" +
                '<div class="viz-box">' + hchart + "</div>" +
                '<p class="fine-print">Both put in the same total, ' + C(hist.total_invested) + ", over " + Math.round(hist.n_months / 12) + " years. SIP of " + amt(cur, Math.round(hist.monthly_amount)) + " a month versus all of it on day one.</p></section>" +
                '<section class="glass cell c-5"><div class="panel-header"><span>How they compared</span></div><div class="stat-list">' +
                    "<div><span>SIP ended at</span><b>" + C(hist.sip_final) + "</b></div>" +
                    "<div><span>Lump sum ended at</span><b>" + C(hist.lump_final) + "</b></div>" +
                    "<div><span>SIP annualized return</span><b>" + (hist.sip_irr_pct == null ? "n/a" : pc(hist.sip_irr_pct)) + "</b></div>" +
                    "<div><span>Lump sum annualized return</span><b>" + pc(hist.lump_cagr_pct) + "</b></div>" +
                    "<div><span>SIP beat lump sum in</span><b>" + (wr == null ? "n/a" : pc(wr, 0) + " of " + Math.round(hist.rolling_window_months / 12) + "-year windows") + "</b></div>" +
                    "<div><span>The index itself, per year</span><b>" + pc(d.asset_cagr_pct) + "</b></div>" +
                "</div>" + (lesson ? '<p class="fine-print">' + lesson + "</p>" : "") + "</section>";
        } else {
            histHtml = '<section class="glass cell c-12"><p class="fine-print">Not enough monthly history (under 2 years) to compare a SIP with a lump sum. Choose a longer history window.</p></section>';
        }

        var dd = (d.drawdowns || []).map(function (e) {
            return "<tr><td>" + esc(e.peak_date) + "</td><td>" + esc(e.trough_date) + "</td><td>" + '<span class="neg-text">' + pc(e.depth_pct) + "</span></td><td>" + e.days_to_trough.toLocaleString() + " days</td><td>" +
                (e.recovered ? e.days_to_recover.toLocaleString() + " days" : '<span class="tag">STILL RECOVERING</span>') + "</td></tr>";
        }).join("");
        var ddHtml = dd
            ? '<section class="glass cell c-12"><div class="panel-header"><span>Deepest drawdowns and how long they took to heal</span><span class="mono-dim">' + esc(d.ticker) + " &middot; " + d.history_years + " years of data</span></div>" +
              '<div class="table-scroll" data-lenis-prevent><table class="trade-table"><thead><tr><th>PEAK</th><th>LOWEST POINT</th><th>FALL</th><th>PEAK TO LOW</th><th>PEAK TO NEW HIGH</th></tr></thead><tbody>' + dd + "</tbody></table></div>" +
              '<p class="fine-print">A SIP keeps buying through these. The time to recover is what a plan has to survive, not just the fall itself.</p></section>'
            : "";

        return '' +
            '<div class="section-head"><h2>Long-term plan: ' + amt(cur, Math.round(sip)) + " a month for " + d.years + " years" + (d.step_up_pct ? ", rising " + pc(d.step_up_pct, 0) + " a year" : "") + '</h2><div class="header-actions">' + chip + "</div></div>" +
            '<div class="sections" data-sections="plan"><div data-panel="Outlook"><div class="bento">' + kpi +
                '<section class="glass cell c-8"><div class="panel-header"><span>Range of outcomes</span><div class="legend-group">' + lineKey(LIME, "MEDIAN") + lineKey(UNH, "MONEY IN", true) + "</div></div>" +
                '<div class="viz-box">' + fan + "</div>" +
                '<p class="fine-print">The bright band holds the middle half of outcomes; the pale band, 90%. Assumes ' + pc(d.expected_return_pct, 0) + " a year with " + pc(d.vol_pct, 0) + " volatility (" + (d.vol_source === "history" ? "measured from " + esc(d.ticker) + " history" : "your choice") + ").</p></section>" +
                need + "</div></div>" +
                '<div data-panel="History"><div class="bento">' + histHtml + "</div></div>" +
                (ddHtml ? '<div data-panel="Crashes"><div class="bento">' + ddHtml + "</div></div>" : "") +
            "</div>";
    }

    function initPlan() {
        labForm({
            form: "planForm", button: "planSubmitBtn", out: "planResults", url: "/api/longterm",
            busy: "Simulating thousands of futures…", render: renderPlan,
            payload: function () {
                return {
                    ticker: document.getElementById("planTicker").value, period: document.getElementById("planPeriod").value,
                    monthly_sip: cleanNum("planSip"), corpus: cleanNum("planCorpus"), years: document.getElementById("planYears").value,
                    step_up_pct: document.getElementById("planStep").value, goal: cleanNum("planGoal"),
                    inflation_pct: document.getElementById("planInfl").value, expected_return_pct: document.getElementById("planRet").value,
                    vol_pct: document.getElementById("planVol").value
                };
            }
        });
    }

    /* =====================================================================
       MOTION LAYER
       ===================================================================== */
    var MONO = "500 10px 'Geist Mono', ui-monospace, monospace";

    function smooth(x) { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); }
    function lerp(a, b, t) { return a + (b - a) * t; }
    function mulberry32(a) {
        return function () {
            a |= 0; a = (a + 0x6D2B79F5) | 0;
            var t = Math.imul(a ^ (a >>> 15), 1 | a);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }
    function gauss(rng) {
        var u = 0;
        while (u === 0) u = rng();
        return Math.sqrt(-2 * Math.log(u)) * Math.cos(6.283185307179586 * rng());
    }
    function ctext(ctx, str, x, y, color, align) {
        ctx.fillStyle = color; ctx.textAlign = align || "left"; ctx.fillText(str, x, y);
    }

    /* ---------- split headline letters + scramble-decode text ---------- */
    function splitChars(el) {
        var label = el.textContent.replace(/\s+/g, " ").trim();
        var walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), nodes = [], n = 0;
        while (walker.nextNode()) nodes.push(walker.currentNode);
        nodes.forEach(function (node) {
            var frag = document.createDocumentFragment(), txt = node.nodeValue, word = null;
            for (var i = 0; i < txt.length; i++) {
                var c = txt.charAt(i);
                if (c === " " || c === "\n" || c === "\t") {
                    word = null;
                    frag.appendChild(document.createTextNode(" "));
                    continue;
                }
                if (!word) { word = h("span", "w"); frag.appendChild(word); }
                var sp = h("span", "ch", c);
                sp.style.setProperty("--i", n++);
                sp.setAttribute("aria-hidden", "true");
                word.appendChild(sp);
            }
            node.parentNode.replaceChild(frag, node);
        });
        /* accent letters get a slice of one continuous gradient */
        var acc = $$(".accent .ch", el);
        acc.forEach(function (c, i) {
            c.style.setProperty("--c", i);
            c.style.setProperty("--n", Math.max(2, acc.length));
        });
        el.setAttribute("aria-label", label);
        el.classList.add("is-split");
    }

    var SCR = "01▮▯/\\<>+-=#$%&*";
    function scramble(el, dur) {
        if (REDUCE || !el) return;
        var finalText = el.getAttribute("data-text");
        if (finalText == null) { finalText = el.textContent; el.setAttribute("data-text", finalText); }
        var token = {}, t0 = performance.now(), len = finalText.length;
        el.__scr = token;
        (function step(now) {
            if (el.__scr !== token) return;
            var p = clamp((now - t0) / dur, 0, 1), upto = Math.floor(p * len), out = "";
            for (var i = 0; i < len; i++) {
                var c = finalText.charAt(i);
                out += (i < upto || c === " ") ? c : SCR.charAt(Math.floor(Math.random() * SCR.length));
            }
            el.textContent = out;
            if (p < 1) requestAnimationFrame(step); else el.textContent = finalText;
        })(t0);
    }

    function playHero(view) {
        view = view || $(".tab-view.active");
        if (!view) return;
        var h1 = $(".hero h1", view);
        if (h1 && h1.classList.contains("is-split")) {
            h1.classList.remove("in");
            void h1.offsetWidth;
            h1.classList.add("in");
        }
        scramble($(".kicker", view), 900);
    }

    /* ---------- headline plays when it scrolls into view ---------- */
    function initHeroReveal() {
        var hs = $$(".hero h1.is-split");
        if (!hs.length) return;
        if (!window.IntersectionObserver) { hs.forEach(function (x) { x.classList.add("in"); }); return; }
        var io = new IntersectionObserver(function (es) {
            es.forEach(function (en) {
                if (!en.isIntersecting || en.target.classList.contains("in")) return;
                en.target.classList.add("in");
                var view = en.target.closest(".tab-view");
                if (view) scramble($(".kicker", view), 900);
            });
        }, { threshold: 0.3 });
        hs.forEach(function (x) { io.observe(x); });
    }

    /* =====================================================================
       COVER: particles form HINDSIGHT, then scroll scrubs them apart while
       the sheet rises over the top. Fully reversible.
       ===================================================================== */
    var introState = { running: false, queue: [] };
    var coverApi = null;

    function afterIntro(fn) { if (introState.running) introState.queue.push(fn); else fn(); }

    function finishIntro() {
        introState.running = false;
        document.documentElement.classList.remove("has-intro");
        document.body.classList.add("intro-done");
        if (lenis) lenis.start();
        introState.queue.splice(0).forEach(function (f) { try { f(); } catch (e) { /* ignore */ } });
    }

    function fontsReady() {
        var timeout = new Promise(function (r) { setTimeout(r, 1100); });
        if (!document.fonts || !document.fonts.load) return timeout;
        return Promise.race([document.fonts.load("800 120px 'Bricolage Grotesque'").catch(function () { /* ignore */ }), timeout]);
    }

    function initCover() {
        var el = $("#cover"), cv = $("#introCanvas"), spacer = $("#coverSpacer");
        if (!el || !cv || !cv.getContext || REDUCE) return null;
        var ctx = cv.getContext("2d");
        if (!ctx) return null;
        var log = $("#introLog"), bar = $("#introBar"), pct = $("#introPct"), sub = $("#introSub"),
            skipBtn = $("#introSkip"), cue = $("#scrollCue"), hud = $("#introHud");
        if (!log || !bar || !pct || !sub || !skipBtn || !cue || !hud) return null;

        var root = document.documentElement;
        var READY = 3700, NB = 12;
        var PAL = [[255, 255, 255], [238, 255, 186], [198, 255, 58]];
        var LOGS = [
            [150, "BOOT HINDSIGHT KERNEL v4.0"], [600, "FEATURE ENGINE ........ 8 / 8"], [1100, "CHRONOLOGICAL SPLIT ..... 70 / 30"],
            [1650, "PERMUTATION AUDIT ....... ARMED x300"], [2200, "MONTE CARLO ............. ANTITHETIC GBM"],
            [2750, "RISK ENGINE ............. VaR / CVaR / KELLY"], [3250, "ALL SYSTEMS NOMINAL"]
        ];

        var bucketRGB = [], bi;
        for (bi = 0; bi < NB; bi++) {
            var u = (bi + 0.5) / NB * (PAL.length - 1), i0 = Math.min(Math.floor(u), PAL.length - 2), f = u - i0, A = PAL[i0], B = PAL[i0 + 1];
            bucketRGB.push("rgba(" + Math.round(lerp(A[0], B[0], f)) + "," + Math.round(lerp(A[1], B[1], f)) + "," + Math.round(lerp(A[2], B[2], f)) + ",");
        }

        var W = 0, H = 0, dpr = 1, parts = [], buckets = [];
        var state = "boot", T0 = 0, logIdx = 0, raf = 0, hidden = false, last = 0, skipPending = false, safety = 0;
        var ptr = { x: -9999, y: -9999 };

        function spanH() { var s = spacer ? spacer.offsetHeight : 0; return s || window.innerHeight; }

        function buildTargets() {
            var scale = 0.5, oc = document.createElement("canvas");
            oc.width = Math.max(1, Math.round(W * scale)); oc.height = Math.max(1, Math.round(H * scale));
            var o = oc.getContext("2d");
            if (!o) return { pts: [], x0: 0, x1: W };
            var fam = "'Bricolage Grotesque', 'Helvetica Neue', Arial, sans-serif";
            var fs = Math.min(W * 0.158, 250) * scale;
            o.font = "800 " + fs + "px " + fam;
            var mw = o.measureText("HINDSIGHT").width;
            if (mw > oc.width * 0.9) { fs *= oc.width * 0.9 / mw; o.font = "800 " + fs + "px " + fam; }
            o.textAlign = "center"; o.textBaseline = "middle"; o.fillStyle = "#fff";
            o.fillText("HINDSIGHT", oc.width / 2, oc.height * 0.46);
            var d = o.getImageData(0, 0, oc.width, oc.height).data, pts = [], x0 = 1e9, x1 = -1e9, x, y;
            for (y = 0; y < oc.height; y += 2) {
                for (x = 0; x < oc.width; x += 2) {
                    if (d[(y * oc.width + x) * 4 + 3] > 128) {
                        var px = x / scale, py = y / scale;
                        pts.push([px, py]);
                        if (px < x0) x0 = px;
                        if (px > x1) x1 = px;
                    }
                }
            }
            for (var i = pts.length - 1; i > 0; i--) {
                var j = Math.floor(Math.random() * (i + 1)), tmp = pts[i]; pts[i] = pts[j]; pts[j] = tmp;
            }
            return { pts: pts, x0: x0, x1: x1 };
        }

        function assign(tg, nT) {
            var cx = W / 2, cy = H * 0.46, i, q, a;
            buckets = [];
            for (i = 0; i < NB; i++) buckets.push([]);
            for (i = 0; i < parts.length; i++) {
                q = parts[i];
                if (i < nT) {
                    q.tx = tg.pts[i][0]; q.ty = tg.pts[i][1];
                    q.g = clamp(Math.floor((q.tx - tg.x0) / Math.max(1, tg.x1 - tg.x0) * NB), 0, NB - 1);
                    a = Math.atan2(q.ty - cy, q.tx - cx) + (Math.random() - 0.5) * 0.9;
                } else {
                    q.tx = null; q.ty = null;
                    q.g = Math.floor(Math.random() * NB);
                    a = Math.random() * 6.283;
                }
                q.ux = Math.cos(a); q.uy = Math.sin(a);
                buckets[q.g].push(q);
            }
        }

        function scatter() {
            for (var i = 0; i < parts.length; i++) {
                var q = parts[i];
                q.x = Math.random() * W; q.y = Math.random() * H; q.vx = 0; q.vy = 0;
            }
        }

        function layout(force) {
            var nw = window.innerWidth, nh = window.innerHeight;
            if (!force && nw === W && Math.abs(nh - H) < 120) return;
            var first = !parts.length;
            W = nw; H = nh; dpr = Math.min(window.devicePixelRatio || 1, 2);
            cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            var tg = buildTargets();
            var nT = Math.min(tg.pts.length, W < 700 ? 1900 : 5200), nD = W < 700 ? 30 : 80;
            if (first) {
                for (var i = 0; i < nT + nD; i++) {
                    parts.push({ x: 0, y: 0, vx: 0, vy: 0, tx: null, ty: null, ph: Math.random() * 6.283, g: 0, k: 0.5 + Math.random() * 1.1, ux: 0, uy: 0 });
                }
                scatter();
            }
            assign(tg, Math.min(nT, parts.length));
        }

        function becomeReady() {
            if (state === "hold") return;
            state = "hold";
            clearTimeout(safety);
            document.removeEventListener("keydown", onKey);
            bar.style.width = "100%"; pct.textContent = "100%";
            sub.classList.add("on"); cue.classList.add("on");
            hud.classList.add("done"); skipBtn.classList.add("off");
            finishIntro();
        }

        function skipNow() {
            if (state === "boot") { skipPending = true; return; }
            if (state !== "intro") return;
            var T = performance.now() - T0;
            if (T < READY) T0 = performance.now() - READY;
        }
        function onKey(e) {
            if (e.key === "Enter" || e.key === "Escape" || e.key === " ") { e.preventDefault(); skipNow(); }
        }

        function wake() {
            if (hidden && window.scrollY < spanH()) { hidden = false; el.style.visibility = ""; }
            if (!hidden && !raf && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(frame); }
        }

        function frame(now) {
            raf = 0;
            var y = window.scrollY, p = clamp(y / spanH(), 0, 1);
            if (p >= 1) {                         /* fully covered: stop drawing */
                if (!hidden) { hidden = true; el.style.visibility = "hidden"; }
                return;
            }
            if (document.hidden) return;
            raf = requestAnimationFrame(frame);
            if (state === "boot") return;

            var k = clamp((now - last) / 16.667, 0.2, 3);
            last = now;
            var T = Math.max(0, now - T0);

            if (state === "intro") {
                while (logIdx < LOGS.length && T >= LOGS[logIdx][0]) {
                    var line = h("div", "intro-line");
                    line.appendChild(h("i", null, "▸"));
                    line.appendChild(document.createTextNode(LOGS[logIdx][1]));
                    log.appendChild(line); logIdx++;
                }
                var pr = clamp(T / READY, 0, 1);
                bar.style.width = (pr * 100).toFixed(1) + "%";
                pct.textContent = Math.round(pr * 100) + "%";
                if (T > 2300) sub.classList.add("on");
                if (T >= READY) becomeReady();
            }
            T = Math.max(T, state === "hold" ? READY : 0);

            var e = smooth(p), push = e * Math.max(W, H) * 0.9;
            var cg = smooth((T - 1100) / 1500), tt = T * 0.001;
            var dT = Math.pow(0.97 - 0.09 * cg, k), dD = Math.pow(0.965, k);
            var repel = e < 0.7 && ptr.x > -999, R = 120, R2 = R * R;
            var i, q, ax, ay, fx, fy;

            for (i = 0; i < parts.length; i++) {
                q = parts[i];
                fx = Math.sin(q.y * 0.006 + tt * 0.9 + q.ph) * 0.09 + Math.cos(q.x * 0.004 - tt * 0.6) * 0.07;
                fy = Math.cos(q.x * 0.005 + tt * 0.8) * 0.09 + Math.sin(q.y * 0.003 + tt * 0.5 + q.ph) * 0.07;
                if (q.tx !== null) {
                    ax = fx * (1 - cg) + (q.tx + q.ux * push * q.k - q.x) * 0.028 * cg;
                    ay = fy * (1 - cg) + (q.ty + q.uy * push * q.k - q.y) * 0.028 * cg;
                    if (T > 2700 && e < 0.05) { ax += (Math.random() - 0.5) * 0.22; ay += (Math.random() - 0.5) * 0.22; }
                } else {
                    ax = fx * 1.6 + q.ux * e * 0.5;
                    ay = fy * 1.6 + q.uy * e * 0.5;
                }
                if (repel) {
                    var rx = q.x - ptr.x, ry = q.y - ptr.y, rd = rx * rx + ry * ry;
                    if (rd < R2 && rd > 0.01) {
                        var rr = Math.sqrt(rd), rf = (1 - rr / R) * 1.7 * (1 - e);
                        ax += rx / rr * rf; ay += ry / rr * rf;
                    }
                }
                var dd = q.tx !== null ? dT : dD;
                q.vx = (q.vx + ax * k) * dd; q.vy = (q.vy + ay * k) * dd;
                q.x += q.vx * k; q.y += q.vy * k;
                if (q.tx === null || cg < 0.3) {
                    if (q.x < -10) q.x = W + 10; else if (q.x > W + 10) q.x = -10;
                    if (q.y < -10) q.y = H + 10; else if (q.y > H + 10) q.y = -10;
                }
            }

            /* draw: fade the old frame, then add every colour bucket additively */
            ctx.globalCompositeOperation = "destination-out";
            ctx.fillStyle = "rgba(0,0,0,0.3)";
            ctx.fillRect(0, 0, W, H);
            ctx.globalCompositeOperation = "lighter";
            var alpha = 0.92 * (1 - e * 0.55), b, arr, n;
            for (b = 0; b < NB; b++) {
                arr = buckets[b];
                ctx.fillStyle = bucketRGB[b] + (0.075 * (1 - e * 0.5)).toFixed(3) + ")";
                for (n = 0; n < arr.length; n++) ctx.fillRect(arr[n].x - 2.5, arr[n].y - 2.5, 6, 6);
                ctx.fillStyle = bucketRGB[b] + alpha.toFixed(3) + ")";
                for (n = 0; n < arr.length; n++) ctx.fillRect(arr[n].x, arr[n].y, 2.1, 2.1);
            }

            if (state === "intro" && T > 2650 && T < READY) {      /* light sweep across the finished word */
                var band = ((T - 2650) / 900) * (W + H * 0.4) - H * 0.2;
                ctx.fillStyle = "#fff";
                for (i = 0; i < parts.length; i++) {
                    q = parts[i];
                    if (q.tx === null) continue;
                    var sh = 1 - Math.abs((q.x + q.y * 0.4) - band) / 70;
                    if (sh > 0) { ctx.globalAlpha = sh * 0.95; ctx.fillRect(q.x - 0.5, q.y - 0.5, 2.8, 2.8); }
                }
                ctx.globalAlpha = 1;
            }
            ctx.globalCompositeOperation = "source-over";

            /* scroll-scrubbed camera: drift up, push in, fade out */
            el.style.setProperty("--p", p.toFixed(4));
            el.style.transform = "translate3d(0," + (-e * H * 0.14).toFixed(1) + "px,0) scale(" + (1 + e * 0.1).toFixed(4) + ")";
            el.style.opacity = (1 - smooth((p - 0.6) / 0.4)).toFixed(3);
        }

        function play() {
            introState.running = true;
            root.classList.add("has-intro");
            document.body.classList.remove("intro-done");
            if (lenis) { lenis.stop(); lenis.scrollTo(0, { immediate: true, force: true }); }
            window.scrollTo(0, 0);
            hidden = false; el.style.visibility = ""; el.style.opacity = "1"; el.style.transform = "";
            log.textContent = ""; bar.style.width = "0%"; pct.textContent = "0%";
            sub.classList.remove("on"); cue.classList.remove("on"); hud.classList.remove("done"); skipBtn.classList.remove("off");
            state = "boot"; logIdx = 0; skipPending = false;
            document.removeEventListener("keydown", onKey);
            document.addEventListener("keydown", onKey);
            clearTimeout(safety);
            safety = setTimeout(becomeReady, 10000);
            if (skipBtn) skipBtn.focus({ preventScroll: true });
            wake();
            fontsReady().then(function () {
                layout(true);
                scatter();
                T0 = performance.now() - (skipPending ? READY : 0);
                state = "intro";
                wake();
            }).catch(function () { becomeReady(); });
        }

        window.addEventListener("scroll", wake, { passive: true });
        document.addEventListener("visibilitychange", wake);
        var rz = 0;
        window.addEventListener("resize", function () { clearTimeout(rz); rz = setTimeout(function () { if (parts.length) layout(false); }, 160); });
        window.addEventListener("pointermove", function (e) { ptr.x = e.clientX; ptr.y = e.clientY; }, { passive: true });
        document.documentElement.addEventListener("mouseleave", function () { ptr.x = ptr.y = -9999; });
        el.addEventListener("click", function (e) { if (!e.target.closest("#scrollCue")) skipNow(); });
        cue.addEventListener("click", function () { if (!introState.running) scrollToY(spanH()); });

        return { replay: play };
    }

    /* ---------- scroll progress bar + brand link ---------- */
    function initPointerFx() {
        var bar = $("#scrollProg");
        function onScroll() {
            if (!bar) return;
            var max = document.documentElement.scrollHeight - window.innerHeight;
            bar.style.setProperty("--sp", max > 0 ? clamp(window.scrollY / max, 0, 1).toFixed(4) : "0");
        }
        window.addEventListener("scroll", onScroll, { passive: true });
        window.addEventListener("resize", onScroll);
        onScroll();

        var brand = $("#brandHome");
        if (brand) {
            var goHome = function () {
                if (introState.running) return;
                scrollToY(0);
                if (coverApi) setTimeout(function () { if (!introState.running) coverApi.replay(); }, 1500);
            };
            brand.addEventListener("click", goHome);
            brand.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); goHome(); } });
        }
    }

    /* ---------- results ignition: boot-in stagger, scan line, audit burst / glitch ---------- */
    var burstRaf = 0;
    function fxBurst(x, y) {
        if (REDUCE) return;
        var c = $("#fxCanvas");
        if (!c) { c = document.createElement("canvas"); c.id = "fxCanvas"; document.body.appendChild(c); }
        var ctx = c.getContext && c.getContext("2d");
        if (!ctx) return;
        var dpr = Math.min(window.devicePixelRatio || 1, 2), W = window.innerWidth, H = window.innerHeight;
        c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        var colors = ["#C6FF3A", "#C6FF3A", "#FFFFFF", "#FFFFFF", "#9A9A9A", "#C6FF3A", "#FFFFFF"], ps = [], i;
        for (i = 0; i < 26; i++) {
            var a = Math.random() * 6.283, sp = 1.5 + Math.random() * 4.5;
            ps.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 3, r: Math.random() * 6.283, vr: (Math.random() - 0.5) * 0.4, s: 3 + Math.random() * 4, c: colors[i % colors.length], l: 1 });
        }
        cancelAnimationFrame(burstRaf);
        (function step() {
            ctx.clearRect(0, 0, W, H);
            var alive = 0;
            for (var n = 0; n < ps.length; n++) {
                var p = ps[n];
                if (p.l <= 0) continue;
                alive++;
                p.vy += 0.16; p.vx *= 0.985; p.vy *= 0.985; p.x += p.vx; p.y += p.vy; p.r += p.vr; p.l -= 0.011;
                ctx.save();
                ctx.globalAlpha = clamp(p.l, 0, 1);
                ctx.translate(p.x, p.y); ctx.rotate(p.r);
                ctx.fillStyle = p.c; ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2);
                ctx.restore();
            }
            if (alive) burstRaf = requestAnimationFrame(step);
            else if (c.parentNode) c.parentNode.removeChild(c);
        })();
    }

    function afterResults(out) {
        if (!out || REDUCE) return;
        $$(".glass, .section-head", out).forEach(function (c, i) { c.style.setProperty("--bi", Math.min(i, 26)); });
        out.style.setProperty("--oh", out.offsetHeight + "px");
        out.classList.remove("boot-in", "scanning");
        void out.offsetWidth;
        out.classList.add("boot-in", "scanning");
        setTimeout(function () { out.classList.remove("scanning"); }, 1900);
        clearTimeout(out.__boot);
        out.__boot = setTimeout(function () { out.classList.remove("boot-in"); }, 2700);
        $$(".section-head h2", out).forEach(function (hh) { scramble(hh, 800); });

        var panel = $(".audit-panel", out);
        if (!panel) return;
        var pass = panel.classList.contains("audit-pass");
        setTimeout(function () {
            if (pass) {
                var r = panel.getBoundingClientRect();
                fxBurst(r.left + r.width * 0.82, r.top + 34);
            } else {
                var v = $(".verdict", panel);
                if (v) { v.classList.remove("glitch"); void v.offsetWidth; v.classList.add("glitch"); }
                panel.classList.remove("shake"); void panel.offsetWidth; panel.classList.add("shake");
            }
        }, 900);
    }

    /* =====================================================================
       LIVE VISUALS: shared plumbing
       ===================================================================== */
    var vizList = [], vizRaf = 0;

    function vizLoop(now) {
        vizRaf = 0;
        var any = false;
        for (var i = 0; i < vizList.length; i++) {
            var v = vizList[i];
            if (v.visible && v.host.offsetParent !== null) { v.api.frame(now); any = true; }
        }
        if (any && !REDUCE) vizRaf = requestAnimationFrame(vizLoop);
    }
    function kickViz() { if (!vizRaf) vizRaf = requestAnimationFrame(vizLoop); }

    function registerViz(host, api) {
        var rec = { host: host, api: api, visible: true };
        vizList.push(rec);
        if (window.IntersectionObserver) {
            rec.visible = false;
            new IntersectionObserver(function (es) {
                rec.visible = es[0].isIntersecting;
                if (rec.visible) kickViz();
            }, { rootMargin: "80px" }).observe(host);
        }
        kickViz();
    }

    function bindCanvas(c, onResize) {
        var ctx = c.getContext("2d");
        var o = { c: c, ctx: ctx, w: 0, h: 0 };
        function size() {
            var r = c.getBoundingClientRect();
            if (!r.width || !r.height) return;
            var dpr = Math.min(window.devicePixelRatio || 1, 2);
            o.w = r.width; o.h = r.height;
            c.width = Math.round(o.w * dpr); c.height = Math.round(o.h * dpr);
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            if (onResize) onResize();
            kickViz();
        }
        if (window.ResizeObserver) new ResizeObserver(size).observe(c);
        size();
        return o;
    }

    function vizShell(host, height, onResize) {
        host.textContent = "";
        var readout = h("div", "viz-readout");
        var c = document.createElement("canvas");
        c.className = "viz-canvas"; c.style.height = height + "px";
        var controls = h("div", "viz-controls");
        host.appendChild(readout); host.appendChild(c); host.appendChild(controls);
        return { cv: bindCanvas(c, onResize), readout: readout, controls: controls };
    }

    function vizSlider(box, label, min, max, step, val, fmt, onInput) {
        var wrap = h("label", "vc"), top = h("span", "vc-top");
        top.appendChild(h("span", null, label));
        var out = h("b", null, fmt(val));
        top.appendChild(out);
        var inp = document.createElement("input");
        inp.type = "range"; inp.min = min; inp.max = max; inp.step = step; inp.value = val;
        function sync() {
            inp.style.setProperty("--fill", ((inp.value - min) / (max - min) * 100) + "%");
            out.textContent = fmt(+inp.value);
        }
        inp.addEventListener("input", function () { sync(); onInput(+inp.value); });
        sync();
        wrap.appendChild(top); wrap.appendChild(inp); box.appendChild(wrap);
        return inp;
    }

    function dotLabel(cls, text) { return '<span><i class="dot ' + cls + '"></i>' + text + "</span>"; }

    /* ---------- 01: leak-proof timeline ---------- */
    function vizSplit(host) {
        var sh = vizShell(host, 250), cv = sh.cv, ctx = cv.ctx;
        var rng = mulberry32(11), N = 240, p = [100], i;
        for (i = 1; i < N; i++) p.push(p[i - 1] * Math.exp(0.0009 + 0.013 * gauss(rng)));
        var lo = Math.min.apply(null, p), hi = Math.max.apply(null, p), SPLIT = Math.floor(N * 0.7), LB = 30, t0 = performance.now();
        sh.readout.innerHTML = dotLabel("ion", "FIT: oldest 70%") + dotLabel("gold", "TRADE: unseen 30%") + '<span>features look <b>back ≤ 30 bars</b>, never forward</span>';

        return { frame: function (now) {
            var w = cv.w, hh = cv.h;
            if (!w) return;
            var M = { l: 14, r: 14, t: 38, b: 34 }, pw = w - M.l - M.r, ph = hh - M.t - M.b;
            function X(k) { return M.l + k / (N - 1) * pw; }
            function Y(v) { return M.t + (1 - (v - lo) / (hi - lo)) * ph; }
            var T = REDUCE ? 5.2 : ((now - t0) / 1000) % 8;
            var c = SPLIT + smooth(T / 5.2) * (N - 1 - SPLIT), ci = Math.floor(c), cf = c - ci;
            ctx.clearRect(0, 0, w, hh);

            ctx.fillStyle = "rgba(255,255,255,0.07)"; ctx.fillRect(M.l, M.t - 18, X(SPLIT) - M.l, ph + 26);
            ctx.fillStyle = "rgba(198,255,58,0.07)"; ctx.fillRect(X(SPLIT), M.t - 18, w - M.r - X(SPLIT), ph + 26);
            ctx.font = MONO;
            ctext(ctx, "TRAIN · OLDEST 70%", M.l + 8, M.t - 6, "rgba(255,255,255,0.95)");
            ctext(ctx, "TRADE · UNSEEN 30%", X(SPLIT) + 8, M.t - 6, "rgba(198,255,58,0.95)");

            var pulse = 0.5 + 0.5 * Math.sin(now * 0.004);
            ctx.save();
            ctx.shadowColor = "rgba(198,255,58,0.9)"; ctx.shadowBlur = 10 + pulse * 10;
            ctx.strokeStyle = "rgba(198,255,58," + (0.55 + pulse * 0.3) + ")"; ctx.lineWidth = 1.4; ctx.setLineDash([4, 4]);
            ctx.beginPath(); ctx.moveTo(X(SPLIT), M.t - 18); ctx.lineTo(X(SPLIT), M.t + ph + 8); ctx.stroke();
            ctx.restore();

            function trace(a, b, fracEnd) {
                ctx.beginPath();
                for (var k = a; k <= b; k++) { if (k === a) ctx.moveTo(X(k), Y(p[k])); else ctx.lineTo(X(k), Y(p[k])); }
                if (fracEnd && b < N - 1) ctx.lineTo(X(b + fracEnd), Y(lerp(p[b], p[b + 1], fracEnd)));
            }
            ctx.lineJoin = "round"; ctx.lineWidth = 1.7; ctx.setLineDash([]);
            ctx.strokeStyle = "#FFFFFF"; trace(0, SPLIT, 0); ctx.stroke();

            var a0 = Math.max(0, c - LB), ax = X(a0), cx = X(c);
            ctx.fillStyle = "rgba(198,255,58,0.11)"; ctx.fillRect(ax, M.t - 6, cx - ax, ph + 12);
            ctx.strokeStyle = "rgba(198,255,58,0.55)"; ctx.lineWidth = 1; ctx.strokeRect(ax, M.t - 6, cx - ax, ph + 12);
            ctext(ctx, "◀ 30-BAR LOOKBACK", ax + 6, M.t + ph + 22, "rgba(235,255,176,0.9)");

            ctx.save();
            ctx.shadowColor = "rgba(198,255,58,0.8)"; ctx.shadowBlur = 8;
            ctx.strokeStyle = "#C6FF3A"; ctx.lineWidth = 2.2; trace(SPLIT, ci, cf); ctx.stroke();
            ctx.restore();

            ctx.setLineDash([3, 5]); ctx.strokeStyle = "rgba(255,255,255,0.2)"; ctx.lineWidth = 1.2;
            ctx.beginPath(); ctx.moveTo(cx, Y(lerp(p[ci], p[Math.min(ci + 1, N - 1)], cf)));
            for (var k = ci + 1; k < N; k++) ctx.lineTo(X(k), Y(p[k]));
            ctx.stroke(); ctx.setLineDash([]);

            var cy = Y(lerp(p[ci], p[Math.min(ci + 1, N - 1)], cf));
            ctx.strokeStyle = "rgba(255,255,255,0.45)"; ctx.beginPath(); ctx.moveTo(cx, M.t - 6); ctx.lineTo(cx, M.t + ph + 6); ctx.stroke();
            ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(cx, cy, 4, 0, 6.283); ctx.fill();
            ctext(ctx, "t", cx + 6, M.t + 4, "#fff");
            if (cx < w - M.r - 90) ctext(ctx, "t+1 = ?  (hidden)", cx + 12, cy - 10, "rgba(255,255,255,0.45)");

            ctext(ctx, "weights frozen after fit ▸", X(SPLIT) - 8, hh - 8, "rgba(255,255,255,0.9)", "right");
            ctext(ctx, "fees charged every order", X(SPLIT) + 8, hh - 8, "rgba(198,255,58,0.9)");
        } };
    }

    /* ---------- 02: live permutation audit ---------- */
    function vizPerm(host) {
        var dirty = true, born = performance.now();
        var sh = vizShell(host, 240, function () { dirty = true; }), cv = sh.cv, ctx = cv.ctx;
        var n = 360, seed = 5, skill = 0.12, BINS = 28, R = [], E = [], nullS = [], actual = 0, pval = 1, beat = 0;
        var target = new Array(BINS).fill(0), disp = new Array(BINS).fill(0), bLo = 0, bHi = 1;

        function sharpe(d) {
            var m = 0, i, v = 0;
            for (i = 0; i < d.length; i++) m += d[i];
            m /= d.length;
            for (i = 0; i < d.length; i++) v += (d[i] - m) * (d[i] - m);
            v /= d.length - 1;
            return v > 1e-14 ? m / Math.sqrt(v) * Math.sqrt(252) : 0;
        }
        function build() {
            var rng = mulberry32(seed * 97 + 13), i;
            R = []; E = [];
            for (i = 0; i <= n; i++) { R.push(0.0005 + 0.011 * gauss(rng)); E.push(gauss(rng)); }
            compute();
        }
        function compute() {
            var s = Math.sqrt(Math.max(0, 1 - skill * skill)), pos = [], ret = R.slice(1), t, k;
            for (t = 0; t < n; t++) pos.push(skill * ((R[t + 1] - 0.0005) / 0.011) + s * E[t] > 0 ? 1 : 0);
            function sr(shift) {
                var d = new Array(n);
                for (var q = 0; q < n; q++) d[q] = pos[(q - shift + n) % n] * ret[q];
                return sharpe(d);
            }
            actual = sr(0);
            var offs = [], rng = mulberry32(seed * 31 + 7);
            for (k = 18; k <= n - 18; k++) offs.push(k);
            for (k = offs.length - 1; k > 0; k--) { var j = Math.floor(rng() * (k + 1)), tmp = offs[k]; offs[k] = offs[j]; offs[j] = tmp; }
            offs = offs.slice(0, 300);
            nullS = offs.map(sr);
            beat = 0;
            nullS.forEach(function (v) { if (v >= actual - 1e-9) beat++; });
            pval = (1 + beat) / (1 + nullS.length);
            var mn = Math.min(actual, Math.min.apply(null, nullS)), mx = Math.max(actual, Math.max.apply(null, nullS));
            bLo = mn - 0.15; bHi = mx + 0.15;
            target.fill(0);
            nullS.forEach(function (v) { target[clamp(Math.floor((v - bLo) / (bHi - bLo) * BINS), 0, BINS - 1)]++; });
            var good = pval < 0.05;
            sh.readout.innerHTML = dotLabel("ion", "300 random re-timings") + dotLabel("gold", "your Sharpe " + actual.toFixed(2)) +
                '<span>p = <b>' + pval.toFixed(4) + '</b> &nbsp;(' + beat + " of " + nullS.length + ' matched it)</span>' +
                '<span class="verdict ' + (good ? "win" : "loss") + '">' + (good ? "TIMING SKILL" : "LOOKS LIKE LUCK") + "</span>";
            dirty = true;
        }
        sh.controls.appendChild(h("span", null, ""));
        vizSlider(sh.controls, "REAL TIMING SKILL (corr. with next day)", 0, 0.35, 0.01, skill, function (v) { return v.toFixed(2); }, function (v) { skill = v; compute(); });
        var btn = h("button", "viz-btn", "↻ RE-ROLL LUCK");
        btn.type = "button";
        btn.addEventListener("click", function () { seed++; build(); });
        sh.controls.appendChild(btn);
        build();

        return { frame: function (now) {
            var w = cv.w, hh = cv.h;
            if (!w) return;
            var moving = false, i;
            for (i = 0; i < BINS; i++) {
                var goal = target[i] * (REDUCE ? 1 : smooth((now - born - i * 25) / 900));
                if (Math.abs(goal - disp[i]) > 0.02) { disp[i] += (goal - disp[i]) * 0.18; moving = true; } else disp[i] = goal;
            }
            if (!dirty && !moving) return;
            dirty = false;
            var M = { l: 14, r: 14, t: 18, b: 30 }, pw = w - M.l - M.r, ph = hh - M.t - M.b, bw = pw / BINS;
            var maxC = Math.max(4, Math.max.apply(null, target));
            function XV(v) { return M.l + (v - bLo) / (bHi - bLo) * pw; }
            ctx.clearRect(0, 0, w, hh);
            ctx.strokeStyle = "rgba(255,255,255,0.08)"; ctx.lineWidth = 1;
            ctx.beginPath(); ctx.moveTo(M.l, M.t + ph); ctx.lineTo(w - M.r, M.t + ph); ctx.stroke();
            ctx.font = MONO;
            for (i = 0; i < BINS; i++) {
                var bx = M.l + i * bw, bh = disp[i] / maxC * ph * 0.92, center = bLo + (i + 0.5) / BINS * (bHi - bLo);
                var hot = center >= actual;
                ctx.fillStyle = hot ? "rgba(142,142,142,0.78)" : "rgba(255,255,255,0.6)";
                ctx.fillRect(bx + 1.5, M.t + ph - bh, bw - 3, bh);
            }
            var ax = XV(actual);
            ctx.save();
            ctx.shadowColor = "rgba(198,255,58,0.9)"; ctx.shadowBlur = 12;
            ctx.strokeStyle = "#C6FF3A"; ctx.lineWidth = 2;
            ctx.beginPath(); ctx.moveTo(ax, M.t); ctx.lineTo(ax, M.t + ph); ctx.stroke();
            ctx.restore();
            var right = ax > w * 0.7;
            ctext(ctx, "YOURS " + actual.toFixed(2), right ? ax - 8 : ax + 8, M.t + 12, "#C6FF3A", right ? "right" : "left");
            ctext(ctx, "LUCK-ONLY SHARPE ▸", M.l, hh - 10, "rgba(255,255,255,0.9)");
            ctext(ctx, "grey = luck matched or beat you", w - M.r, hh - 10, "rgba(142,142,142,0.9)", "right");
        } };
    }

    /* ---------- 03: EWMA vs rolling volatility ---------- */
    function vizEwma(host) {
        var dirty = true, born = performance.now(), lam = 0.94;
        var sh = vizShell(host, 270, function () { dirty = true; }), cv = sh.cv, ctx = cv.ctx;
        var N = 320, SHOCK = 120, rng = mulberry32(21), sig = [], r = [], ew = [], rw = [], i;
        for (i = 0; i < N; i++) {
            var sg = i < SHOCK ? 0.008 : 0.012 + 0.022 * Math.exp(-(i - SHOCK) / 38);
            sig.push(sg * Math.sqrt(252)); r.push(sg * gauss(rng));
        }
        function calc() {
            var v = 0, k;
            for (k = 0; k < 20; k++) v += r[k] * r[k];
            v /= 20; ew = []; rw = [];
            for (var t = 0; t < N; t++) {
                v = lam * v + (1 - lam) * r[t] * r[t];
                ew.push(Math.sqrt(v * 252));
                var a = Math.max(0, t - 59), q = 0;
                for (k = a; k <= t; k++) q += r[k] * r[k];
                rw.push(Math.sqrt(q / (t - a + 1) * 252));
            }
            var hl = Math.log(0.5) / Math.log(lam);
            sh.readout.innerHTML = dotLabel("gold", "EWMA σ " + (ew[N - 1] * 100).toFixed(1) + "%") + dotLabel("ion", "60-day σ " + (rw[N - 1] * 100).toFixed(1) + "%") +
                dotLabel("white", "true σ " + (sig[N - 1] * 100).toFixed(1) + "%") + '<span>half-life <b>' + hl.toFixed(1) + " days</b></span>";
            dirty = true;
        }
        vizSlider(sh.controls, "DECAY FACTOR λ", 0.8, 0.99, 0.01, lam, function (v) { return v.toFixed(2); }, function (v) { lam = v; calc(); });
        calc();

        return { frame: function (now) {
            var w = cv.w, hh = cv.h;
            if (!w) return;
            var prog = REDUCE ? 1 : smooth((now - born) / 2200);
            if (!dirty && prog >= 1) return;
            if (prog >= 1) dirty = false;
            var M = { l: 12, r: 12, t: 16, b: 14 }, pw = w - M.l - M.r;
            var topH = hh * 0.6, barTop = hh * 0.7, barH = hh * 0.25;
            var mx = Math.max(Math.max.apply(null, ew), Math.max.apply(null, rw), Math.max.apply(null, sig)) * 1.1;
            function X(k) { return M.l + k / (N - 1) * pw; }
            function Y(v) { return M.t + (1 - v / mx) * (topH - M.t); }
            var upto = Math.floor(prog * (N - 1));
            ctx.clearRect(0, 0, w, hh);
            ctx.font = MONO;
            ctx.strokeStyle = "rgba(255,255,255,0.06)"; ctx.lineWidth = 1;
            for (var g = 0; g <= 4; g++) { var gy = M.t + g / 4 * (topH - M.t); ctx.beginPath(); ctx.moveTo(M.l, gy); ctx.lineTo(w - M.r, gy); ctx.stroke(); ctext(ctx, ((1 - g / 4) * mx * 100).toFixed(0) + "%", w - M.r, gy - 3, "rgba(255,255,255,0.3)", "right"); }
            ctx.fillStyle = "rgba(198,255,58,0.06)"; ctx.fillRect(X(SHOCK), M.t, w - M.r - X(SHOCK), topH - M.t);
            ctx.setLineDash([4, 4]); ctx.strokeStyle = "rgba(198,255,58,0.6)";
            ctx.beginPath(); ctx.moveTo(X(SHOCK), M.t); ctx.lineTo(X(SHOCK), barTop + barH); ctx.stroke(); ctx.setLineDash([]);
            ctext(ctx, "VOL SHOCK ▸", X(SHOCK) + 6, M.t + 12, "#C6FF3A");

            function line(arr, color, width, dash, glow) {
                ctx.save();
                if (glow) { ctx.shadowColor = color; ctx.shadowBlur = 10; }
                ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineJoin = "round"; ctx.setLineDash(dash || []);
                ctx.beginPath();
                for (var k = 0; k <= upto; k++) { if (k === 0) ctx.moveTo(X(k), Y(arr[k])); else ctx.lineTo(X(k), Y(arr[k])); }
                ctx.stroke(); ctx.restore();
            }
            line(sig, "rgba(255,255,255,0.45)", 1.2, [3, 4], false);
            line(rw, "#FFFFFF", 1.8, null, false);
            line(ew, "#C6FF3A", 2.4, null, true);

            var bw = Math.max(1, pw / N - 0.6), rmax = 0.07;
            for (var k = 0; k <= upto; k++) {
                var bh = clamp(Math.abs(r[k]) / rmax, 0, 1) * barH * 0.5;
                ctx.fillStyle = r[k] >= 0 ? "rgba(198,255,58,0.6)" : "rgba(142,142,142,0.6)";
                ctx.fillRect(X(k) - bw / 2, barTop + barH * 0.5 - (r[k] >= 0 ? bh : 0), bw, bh);
            }
            ctext(ctx, "DAILY RETURNS", M.l, hh - 4, "rgba(255,255,255,0.3)");
        } };
    }

    /* ---------- 04: antithetic GBM fan ---------- */
    function vizGbm(host) {
        var mu = 0.12, sg = 0.3, STEPS = 126, PAIRS = 45, S0 = 100, dt = 1 / 252, startT = performance.now();
        var sh = vizShell(host, 290), cv = sh.cv, ctx = cv.ctx;
        var rng = mulberry32(33), Z = [], i, k;
        for (i = 0; i < PAIRS; i++) { var row = []; for (k = 0; k < STEPS; k++) row.push(gauss(rng)); Z.push(row); }
        var paths = [], P5 = [], P50 = [], P95 = [], term = [], yLo = 60, yHi = 160, tLo = 60, tHi = 160;

        function calc() {
            paths = [];
            var inc = (mu - 0.5 * sg * sg) * dt, sd = sg * Math.sqrt(dt), a, b;
            for (var q = 0; q < PAIRS; q++) {
                a = [S0]; b = [S0];
                for (var t = 0; t < STEPS; t++) { a.push(a[t] * Math.exp(inc + sd * Z[q][t])); b.push(b[t] * Math.exp(inc - sd * Z[q][t])); }
                paths.push(a, b);
            }
            P5 = []; P50 = []; P95 = [];
            for (var s2 = 0; s2 <= STEPS; s2++) {
                var col = paths.map(function (pp) { return pp[s2]; }).sort(function (x, y) { return x - y; });
                P5.push(col[Math.floor(col.length * 0.05)]); P50.push(col[Math.floor(col.length * 0.5)]); P95.push(col[Math.floor(col.length * 0.95)]);
            }
            term = paths.map(function (pp) { return pp[STEPS]; });
            var all = [];
            paths.forEach(function (pp) { all.push(Math.min.apply(null, pp), Math.max.apply(null, pp)); });
            tLo = Math.min.apply(null, all) * 0.97; tHi = Math.max.apply(null, all) * 1.03;
            var win = term.filter(function (v) { return v > S0; }).length / term.length * 100;
            sh.readout.innerHTML = dotLabel("ion", "+Z paths") + dotLabel("gold", "−Z mirror paths") + dotLabel("white", "median " + P50[STEPS].toFixed(1) + " (" + ((P50[STEPS] / S0 - 1) * 100).toFixed(1) + "%)") +
                '<span>P5–P95 <b>' + P5[STEPS].toFixed(0) + " – " + P95[STEPS].toFixed(0) + "</b></span><span>P(profit) <b>" + win.toFixed(0) + "%</b></span>";
        }
        vizSlider(sh.controls, "DRIFT μ (annual)", -0.2, 0.5, 0.01, mu, function (v) { return (v * 100).toFixed(0) + "%"; }, function (v) { mu = v; calc(); startT = performance.now() - 1500; kickViz(); });
        vizSlider(sh.controls, "VOLATILITY σ (annual)", 0.05, 0.8, 0.01, sg, function (v) { return (v * 100).toFixed(0) + "%"; }, function (v) { sg = v; calc(); startT = performance.now() - 1500; kickViz(); });
        calc(); yLo = tLo; yHi = tHi;

        return { frame: function (now) {
            var w = cv.w, hh = cv.h;
            if (!w) return;
            yLo += (tLo - yLo) * 0.15; yHi += (tHi - yHi) * 0.15;
            var cyc = REDUCE ? 3 : ((now - startT) / 1000) % 7.5, prog = REDUCE ? 1 : smooth(cyc / 2.8), hist = REDUCE ? 1 : smooth((cyc - 2.8) / 0.9);
            var M = { l: 12, r: 74, t: 14, b: 22 }, pw = w - M.l - M.r, ph = hh - M.t - M.b, upto = Math.floor(prog * STEPS);
            function X(t) { return M.l + t / STEPS * pw; }
            function Y(v) { return M.t + (1 - (v - yLo) / (yHi - yLo)) * ph; }
            ctx.clearRect(0, 0, w, hh);
            ctx.font = MONO;
            ctx.setLineDash([3, 5]); ctx.strokeStyle = "rgba(198,255,58,0.45)"; ctx.lineWidth = 1;
            ctx.beginPath(); ctx.moveTo(M.l, Y(S0)); ctx.lineTo(M.l + pw, Y(S0)); ctx.stroke(); ctx.setLineDash([]);
            ctext(ctx, "S₀ = 100", M.l + 2, Y(S0) - 5, "rgba(198,255,58,0.8)");

            ctx.globalCompositeOperation = "lighter"; ctx.lineWidth = 1; ctx.lineJoin = "round";
            for (var q = 0; q < paths.length; q++) {
                ctx.strokeStyle = q % 2 === 0 ? "rgba(255,255,255,0.22)" : "rgba(198,255,58,0.2)";
                ctx.beginPath();
                for (var t = 0; t <= upto; t++) { if (t === 0) ctx.moveTo(X(0), Y(paths[q][0])); else ctx.lineTo(X(t), Y(paths[q][t])); }
                ctx.stroke();
            }
            ctx.globalCompositeOperation = "source-over";
            function pline(arr, color, width, dash, glow) {
                ctx.save();
                if (glow) { ctx.shadowColor = color; ctx.shadowBlur = 10; }
                ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash || []);
                ctx.beginPath();
                for (var t2 = 0; t2 <= upto; t2++) { if (t2 === 0) ctx.moveTo(X(0), Y(arr[0])); else ctx.lineTo(X(t2), Y(arr[t2])); }
                ctx.stroke(); ctx.restore();
            }
            pline(P95, "#FFFFFF", 2, null, true); pline(P5, "#8E8E8E", 2, [5, 4], false); pline(P50, "#C6FF3A", 2.4, null, true);
            ctext(ctx, "P95", X(upto) + 6, Y(P95[upto]) + 3, "#FFFFFF");
            ctext(ctx, "P50", X(upto) + 6, Y(P50[upto]) + 3, "#C6FF3A");
            ctext(ctx, "P5", X(upto) + 6, Y(P5[upto]) + 3, "#8E8E8E");

            if (hist > 0) {
                var B = 22, cnt = new Array(B).fill(0), mxC = 1;
                term.forEach(function (v) { cnt[clamp(Math.floor((v - yLo) / (yHi - yLo) * B), 0, B - 1)]++; });
                cnt.forEach(function (c) { mxC = Math.max(mxC, c); });
                var x0 = w - M.r + 30, bh = ph / B;
                for (var b = 0; b < B; b++) {
                    var bw = cnt[b] / mxC * 38 * hist;
                    ctx.fillStyle = "rgba(198,255,58,0.55)";
                    ctx.fillRect(x0, M.t + ph - (b + 1) * bh + 1, bw, bh - 1.5);
                }
                ctext(ctx, "END", x0, hh - 6, "rgba(255,255,255,0.35)");
            }
            ctext(ctx, "126 TRADING DAYS ▸", M.l, hh - 6, "rgba(255,255,255,0.3)");
        } };
    }

    /* ---------- 05: VaR / CVaR on a fat-tailed distribution ---------- */
    function vizVar(host) {
        var dirty = true, born = performance.now(), conf = 95;
        var sh = vizShell(host, 260, function () { dirty = true; }), cv = sh.cv, ctx = cv.ctx;
        var rng = mulberry32(44), M2 = 8000, xs = [], i;
        for (i = 0; i < M2; i++) xs.push(rng() < 0.88 ? 0.8 + 4.2 * gauss(rng) : -1.5 + 10.5 * gauss(rng));
        var sorted = xs.slice().sort(function (a, b) { return a - b; });
        var mean = xs.reduce(function (a, b) { return a + b; }, 0) / M2;
        var sd = Math.sqrt(xs.reduce(function (a, b) { return a + (b - mean) * (b - mean); }, 0) / M2);
        var LO = -36, HI = 32, B = 58, counts = new Array(B).fill(0), mxC = 1, q = 0, cvar = 0, vr = 0;
        xs.forEach(function (v) { counts[clamp(Math.floor((v - LO) / (HI - LO) * B), 0, B - 1)]++; });
        counts.forEach(function (c) { mxC = Math.max(mxC, c); });

        function calc() {
            var idx = Math.max(1, Math.floor((1 - conf / 100) * M2)), s = 0;
            q = sorted[idx]; for (var k = 0; k <= idx; k++) s += sorted[k];
            vr = -q; cvar = -(s / (idx + 1));
            sh.readout.innerHTML = dotLabel("red", "VaR " + conf.toFixed(1) + "%: <b>−" + vr.toFixed(1) + "%</b>") + dotLabel("gold", "CVaR: <b>−" + cvar.toFixed(1) + "%</b>") +
                "<span>average crash is <b>" + (cvar / vr).toFixed(2) + "×</b> the VaR line</span>";
            dirty = true;
        }
        vizSlider(sh.controls, "CONFIDENCE LEVEL", 90, 99, 0.5, conf, function (v) { return v.toFixed(1) + "%"; }, function (v) { conf = v; calc(); });
        calc();

        return { frame: function (now) {
            var w = cv.w, hh = cv.h;
            if (!w) return;
            var prog = REDUCE ? 1 : smooth((now - born) / 1400);
            if (!dirty && prog >= 1) return;
            if (prog >= 1) dirty = false;
            var M = { l: 12, r: 12, t: 28, b: 28 }, pw = w - M.l - M.r, ph = hh - M.t - M.b, bw = pw / B;
            function X(v) { return M.l + (v - LO) / (HI - LO) * pw; }
            ctx.clearRect(0, 0, w, hh);
            ctx.font = MONO;
            for (var b = 0; b < B; b++) {
                var center = LO + (b + 0.5) / B * (HI - LO), bh = counts[b] / mxC * ph * 0.92 * prog;
                ctx.fillStyle = center <= q ? "rgba(142,142,142,0.8)" : "rgba(255,255,255,0.55)";
                ctx.fillRect(M.l + b * bw + 1, M.t + ph - bh, bw - 2, bh);
            }
            ctx.setLineDash([4, 4]); ctx.strokeStyle = "rgba(255,255,255,0.55)"; ctx.lineWidth = 1.4; ctx.beginPath();
            for (var x = 0; x <= pw; x += 3) {
                var v = LO + x / pw * (HI - LO), pdf = Math.exp(-0.5 * Math.pow((v - mean) / sd, 2)) / (sd * 2.5066) * M2 * ((HI - LO) / B);
                var yy = M.t + ph - pdf / mxC * ph * 0.92 * prog;
                if (x === 0) ctx.moveTo(M.l + x, yy); else ctx.lineTo(M.l + x, yy);
            }
            ctx.stroke(); ctx.setLineDash([]);
            ctext(ctx, "normal curve (thin tail)", w - M.r, M.t + 10, "rgba(255,255,255,0.5)", "right");

            ctx.save(); ctx.shadowColor = "#8E8E8E"; ctx.shadowBlur = 10; ctx.strokeStyle = "#8E8E8E"; ctx.lineWidth = 2;
            ctx.beginPath(); ctx.moveTo(X(q), M.t - 6); ctx.lineTo(X(q), M.t + ph); ctx.stroke(); ctx.restore();
            ctx.setLineDash([4, 3]); ctx.strokeStyle = "#C6FF3A"; ctx.lineWidth = 2;
            ctx.beginPath(); ctx.moveTo(X(-cvar), M.t + 6); ctx.lineTo(X(-cvar), M.t + ph); ctx.stroke(); ctx.setLineDash([]);
            ctext(ctx, "VaR −" + vr.toFixed(1) + "%", X(q) + 6, M.t + 2, "#BDBDBD");
            ctext(ctx, "CVaR −" + cvar.toFixed(1) + "%", X(-cvar) - 6, M.t + 18, "#C6FF3A", "right");
            ctx.strokeStyle = "rgba(235,255,176,0.7)"; ctx.lineWidth = 1;
            var ay = M.t + ph * 0.45;
            ctx.beginPath(); ctx.moveTo(X(q), ay); ctx.lineTo(X(-cvar) + 4, ay); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(X(-cvar) + 8, ay - 3); ctx.lineTo(X(-cvar) + 3, ay); ctx.lineTo(X(-cvar) + 8, ay + 3); ctx.stroke();
            ctext(ctx, "average crash inside the tail", (X(q) + X(-cvar)) / 2, ay - 6, "rgba(235,255,176,0.8)", "center");
            ctext(ctx, "30-day return ▸", M.l, hh - 8, "rgba(255,255,255,0.3)");
        } };
    }

    /* ---------- 06: Kelly growth curve + equity race ---------- */
    function vizKelly(host) {
        var dirty = true, born = performance.now(), mu = 0.09, sg = 0.3, bet = 0.5;
        var sh = vizShell(host, 340, function () { dirty = true; }), cv = sh.cv, ctx = cv.ctx;
        var rng = mulberry32(55), z = [], D = 252, dt = 1 / 252, i;
        for (i = 0; i < D; i++) z.push(gauss(rng));
        function race(mult) {
            var f = mult * mu / (sg * sg), out = [1], le = 0;
            for (var d = 0; d < D; d++) { le += (mu * f - 0.5 * sg * sg * f * f) * dt + f * sg * Math.sqrt(dt) * z[d]; out.push(Math.exp(le)); }
            return out;
        }
        function calc() {
            var fs = mu / (sg * sg), g = 2 * bet - bet * bet;
            sh.readout.innerHTML = '<span>full Kelly f* = <b>' + fs.toFixed(2) + "×</b> capital " + (fs > 1 ? "(app caps at 1.00×)" : "") + "</span>" +
                "<span>your bet: <b>" + (g * 100).toFixed(0) + "%</b> of max growth</span><span>risk taken: <b>" + (bet * 100).toFixed(0) + "%</b> of full-Kelly volatility</span>" +
                (bet > 2 ? '<span class="neg-text">growth is negative past 2× Kelly</span>' : "");
            dirty = true;
        }
        vizSlider(sh.controls, "EDGE μ (annual drift)", 0.04, 0.2, 0.01, mu, function (v) { return (v * 100).toFixed(0) + "%"; }, function (v) { mu = v; calc(); });
        vizSlider(sh.controls, "VOLATILITY σ", 0.15, 0.6, 0.01, sg, function (v) { return (v * 100).toFixed(0) + "%"; }, function (v) { sg = v; calc(); });
        vizSlider(sh.controls, "BET SIZE (× full Kelly)", 0, 2.4, 0.05, bet, function (v) { return v.toFixed(2) + "×"; }, function (v) { bet = v; calc(); });
        calc();

        return { frame: function (now) {
            var w = cv.w, hh = cv.h;
            if (!w) return;
            var prog = REDUCE ? 1 : smooth((now - born) / 1800);
            if (!dirty && prog >= 1) return;
            if (prog >= 1) dirty = false;
            var M = { l: 14, r: 14, t: 18, b: 12 }, pw = w - M.l - M.r, topH = hh * 0.55, raceT = hh * 0.62, raceH = hh - raceT - 22;
            function XC(x) { return M.l + x / 2.4 * pw; }
            function YC(g) { return M.t + (1.2 - g) / 2.3 * (topH - M.t); }
            ctx.clearRect(0, 0, w, hh);
            ctx.font = MONO;
            ctx.strokeStyle = "rgba(255,255,255,0.12)"; ctx.lineWidth = 1;
            ctx.beginPath(); ctx.moveTo(M.l, YC(0)); ctx.lineTo(w - M.r, YC(0)); ctx.stroke();
            var maxX = prog * 2.4;
            ctx.beginPath(); ctx.moveTo(XC(0), YC(0));
            for (var x = 0; x <= maxX; x += 0.02) ctx.lineTo(XC(x), YC(2 * x - x * x));
            ctx.lineTo(XC(maxX), YC(0)); ctx.closePath();
            var fillG = ctx.createLinearGradient(0, M.t, 0, YC(-1));
            fillG.addColorStop(0, "rgba(198,255,58,0.32)"); fillG.addColorStop(0.55, "rgba(198,255,58,0.02)"); fillG.addColorStop(0.6, "rgba(142,142,142,0.04)"); fillG.addColorStop(1, "rgba(142,142,142,0.35)");
            ctx.fillStyle = fillG; ctx.fill();
            ctx.save(); ctx.shadowColor = "rgba(255,255,255,0.7)"; ctx.shadowBlur = 8; ctx.strokeStyle = "#fff"; ctx.lineWidth = 2.2; ctx.beginPath();
            for (x = 0; x <= maxX; x += 0.02) { if (x === 0) ctx.moveTo(XC(x), YC(2 * x - x * x)); else ctx.lineTo(XC(x), YC(2 * x - x * x)); }
            ctx.stroke(); ctx.restore();

            function mark(xv, color, label, dy) {
                if (xv > maxX + 1e-6) return;
                var yv = YC(2 * xv - xv * xv);
                ctx.fillStyle = color; ctx.beginPath(); ctx.arc(XC(xv), yv, 5, 0, 6.283); ctx.fill();
                ctext(ctx, label, XC(xv), yv + dy, color, "center");
            }
            mark(1, "#C6FF3A", "FULL KELLY", -12); mark(0.5, "#FFFFFF", "HALF · 75% of growth", -12); mark(2, "#8E8E8E", "ZERO GROWTH", -12);
            ctx.setLineDash([3, 4]); ctx.strokeStyle = "rgba(255,255,255,0.5)"; ctx.beginPath(); ctx.moveTo(XC(bet), M.t); ctx.lineTo(XC(bet), YC(-1)); ctx.stroke(); ctx.setLineDash([]);
            ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(XC(bet), YC(2 * bet - bet * bet), 5.5, 0, 6.283); ctx.fill();
            ctext(ctx, "growth rate vs bet size (× f*)", M.l, topH + 12, "rgba(255,255,255,0.3)");
            ctext(ctx, "ruin zone", w - M.r, YC(-0.8), "rgba(142,142,142,0.85)", "right");

            var A = race(1), Bh = race(0.5), C = race(bet);
            var mn = Math.min(Math.min.apply(null, A), Math.min.apply(null, Bh), Math.min.apply(null, C)), mx = Math.max(Math.max.apply(null, A), Math.max.apply(null, Bh), Math.max.apply(null, C));
            var upto = Math.floor(prog * D);
            function RX(d) { return M.l + d / D * pw; }
            function RY(v) { return raceT + (1 - (v - mn) / (mx - mn || 1)) * raceH; }
            ctx.strokeStyle = "rgba(255,255,255,0.1)"; ctx.beginPath(); ctx.moveTo(M.l, RY(1)); ctx.lineTo(w - M.r, RY(1)); ctx.stroke();
            [[A, "#C6FF3A", 2], [Bh, "#FFFFFF", 2], [C, "rgba(255,255,255,0.42)", 1.4]].forEach(function (s) {
                ctx.strokeStyle = s[1]; ctx.lineWidth = s[2]; ctx.beginPath();
                for (var d = 0; d <= upto; d++) { if (d === 0) ctx.moveTo(RX(0), RY(s[0][0])); else ctx.lineTo(RX(d), RY(s[0][d])); }
                ctx.stroke();
            });
            ctext(ctx, "same 252 days, three bet sizes:", M.l, raceT - 4, "rgba(255,255,255,0.35)");
            ctext(ctx, "full", w - M.r, RY(A[upto]) - 4, "#C6FF3A", "right");
            ctext(ctx, "half", w - M.r, RY(Bh[upto]) + 10, "#FFFFFF", "right");
        } };
    }

    var VIZ_FACTORY = { split: vizSplit, perm: vizPerm, ewma: vizEwma, gbm: vizGbm, "var": vizVar, kelly: vizKelly };

    function initViz() {
        $$("[data-viz]").forEach(function (host) {
            var f = VIZ_FACTORY[host.getAttribute("data-viz")];
            if (!f || host.__viz) return;
            host.__viz = true;
            registerViz(host, f(host));
        });
    }

    /* ---------- hero line fields for the non-terminal tabs ---------- */
    function initHeroFx() {
        $$(".hero-fx").forEach(function (canvas) {
            if (!canvas.getContext || canvas.__fx) return;
            canvas.__fx = true;
            var kind = canvas.getAttribute("data-fx") || "corr", cv = bindCanvas(canvas), L = kind === "fan" ? 11 : 7;
            var palette = ["rgba(255,255,255,", "rgba(154,154,154,", "rgba(255,255,255,", "rgba(198,255,58,", "rgba(184,184,184,"];
            registerViz(canvas.parentElement, { frame: function (now) {
                var w = cv.w, hh = cv.h, ctx = cv.ctx;
                if (!w) return;
                var t = REDUCE ? 2 : now * 0.001, corr = 0.5 + 0.5 * Math.sin(t * 0.45);
                ctx.clearRect(0, 0, w, hh);
                ctx.globalCompositeOperation = "lighter"; ctx.lineWidth = 1.2;
                for (var k = 0; k < L; k++) {
                    ctx.strokeStyle = palette[k % palette.length] + (0.30 + (k % 3) * 0.1).toFixed(2) + ")";
                    ctx.beginPath();
                    for (var x = 0; x <= w + 8; x += 8) {
                        var u = x / w, y;
                        if (kind === "fan") {
                            var spread = (k / (L - 1) - 0.5) * 2;
                            y = hh * 0.62 - u * hh * 0.1 + spread * Math.pow(u, 0.85) * hh * (0.26 + 0.03 * Math.sin(t * 0.7)) + Math.sin(u * (7 + k * 0.9) + t * (0.6 + k * 0.05) + k) * hh * 0.02 * u;
                        } else {
                            var common = Math.sin(u * 4.2 + t * 0.55) + 0.5 * Math.sin(u * 9.5 - t * 0.8);
                            var idio = Math.sin(u * (3 + k * 0.8) + t * (0.35 + k * 0.06) + k * 1.7) + 0.5 * Math.sin(u * (8 + k) - t * (0.5 + k * 0.05) + k);
                            y = hh * 0.56 + (common * corr + idio * (1 - corr) * 1.2) * hh * 0.11;
                        }
                        if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
                    }
                    ctx.stroke();
                }
                ctx.globalCompositeOperation = "source-over";
            } });
        });
    }


    /* ---------------------------------------------------------------------
       Result sections: any [data-sections] box with [data-panel] children gets
       a switcher. To add a feature, add one more [data-panel="Name"] child.
       --------------------------------------------------------------------- */
    var sectionMemory = {};

    function initSections(root) {
        if (!root) return;
        $$("[data-sections]", root).forEach(function (box) {
            if (box.__sections) return;
            box.__sections = true;
            var key = box.getAttribute("data-sections");
            var panels = Array.prototype.filter.call(box.children, function (c) { return c.hasAttribute("data-panel"); });
            if (panels.length < 2) return;

            var bar = h("div", "seg");
            bar.setAttribute("role", "tablist");
            var glider = h("i", "seg-glider");
            bar.appendChild(glider);
            var tabs = panels.map(function (p, i) {
                var b = h("button", null, p.getAttribute("data-panel"));
                b.type = "button";
                b.id = "seg-" + key + "-" + i;
                p.id = "panel-" + key + "-" + i;
                b.setAttribute("role", "tab");
                b.setAttribute("aria-controls", p.id);
                p.setAttribute("role", "tabpanel");
                p.setAttribute("aria-labelledby", b.id);
                b.addEventListener("click", function () { show(i, true); });
                bar.appendChild(b);
                return b;
            });
            box.insertBefore(bar, box.firstChild);

            var current = 0;
            function place() {
                var b = tabs[current];
                if (!b.offsetWidth) return;
                glider.style.width = b.offsetWidth + "px";
                glider.style.transform = "translateX(" + b.offsetLeft + "px)";
            }
            function show(i, user) {
                var dir = i >= current ? 1 : -1;
                current = i;
                sectionMemory[key] = panels[i].getAttribute("data-panel");
                tabs.forEach(function (b, k) {
                    b.setAttribute("aria-selected", k === i ? "true" : "false");
                    b.tabIndex = k === i ? 0 : -1;
                });
                panels.forEach(function (p, k) { p.hidden = k !== i; p.classList.remove("seg-in"); });
                place();
                if (!user) return;
                panels[i].style.setProperty("--dir", dir);
                void panels[i].offsetWidth;
                panels[i].classList.add("seg-in");
                runOdometers(panels[i]);
                /* if the reader is deep inside a long section, bring the new one to its top */
                var top = box.getBoundingClientRect().top;
                if (top < 0) scrollToY(window.scrollY + top - 90);
            }
            bar.addEventListener("keydown", function (e) {
                var step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
                if (!step) return;
                e.preventDefault();
                var i = (current + step + tabs.length) % tabs.length;
                show(i, true);
                tabs[i].focus();
            });
            var start = 0;
            panels.forEach(function (p, i) { if (p.getAttribute("data-panel") === sectionMemory[key]) start = i; });
            show(start, false);
            if (window.ResizeObserver) new ResizeObserver(place).observe(bar);
        });
    }

    /* ---------------------------------------------------------------------
       Luck field: one dot per random re-timing. The lit dots are the ones that
       matched or beat the strategy, recovered exactly from p = (1 + k) / (1 + n).
       Ringed places show how many can light up before p reaches 0.05.
       --------------------------------------------------------------------- */
    function initLuck(root) {
        var host = root && $(".luck", root);
        if (!host || host.__luck) return;
        host.__luck = true;
        var p = parseFloat(host.getAttribute("data-p")), n = parseInt(host.getAttribute("data-n"), 10);
        if (!(n > 0 && n <= 5000) || !isFinite(p)) return;
        var k = clamp(Math.round(p * (n + 1) - 1), 0, n);
        var allowed = clamp(Math.ceil(0.05 * (n + 1)) - 2, 0, n);

        var canvas = document.createElement("canvas");
        canvas.setAttribute("role", "img");
        canvas.setAttribute("aria-label", k + " of " + n + " random re-timings matched or beat the strategy. p-value " + p.toFixed(4) + ".");
        var cap = h("p", "luck-cap");
        var count = h("b", null, "0");
        cap.appendChild(count);
        cap.appendChild(document.createTextNode(" of " + n + " random re-timings matched or beat you. Up to " + allowed + " (the ringed places) still passes."));
        host.appendChild(canvas);
        host.appendChild(cap);

        var ctx = canvas.getContext("2d");
        if (!ctx) return;
        var order = [], i, rng = mulberry32(n * 7 + k);
        for (i = 0; i < n; i++) order.push(rng());
        var W = 0, H = 0, cols = 0, cell = 0, start = 0, raf = 0, done = false;

        function size() {
            var w = host.clientWidth;
            if (!w || w === W) return;
            W = w;
            cols = clamp(Math.round(Math.sqrt(n * 3.2)), 10, 60);
            cell = W / cols;
            H = Math.ceil(n / cols) * cell;
            var dpr = Math.min(window.devicePixelRatio || 1, 2);
            canvas.width = Math.round(W * dpr);
            canvas.height = Math.round(H * dpr);
            canvas.style.height = H + "px";
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            if (done) draw(1e9);
        }
        function draw(t) {
            ctx.clearRect(0, 0, W, H);
            var r = Math.max(1.4, cell * 0.24);
            for (var d = 0; d < n; d++) {
                var x = (d % cols + 0.5) * cell, y = (Math.floor(d / cols) + 0.5) * cell;
                var a = clamp((t - order[d] * 1400) / 380, 0, 1);
                if (a <= 0) continue;
                var drop = (1 - a) * (1 - a) * 22;
                var lit = d >= n - k && t > 1800 + (d - (n - k)) * Math.min(14, 700 / Math.max(1, k));
                ctx.globalAlpha = a;
                ctx.fillStyle = lit ? "#FFFFFF" : "rgba(255,255,255,0.17)";
                ctx.beginPath(); ctx.arc(x, y - drop, lit ? r * 1.25 : r, 0, 6.283); ctx.fill();
                if (d >= n - allowed) {
                    ctx.strokeStyle = "#C6FF3A"; ctx.lineWidth = 1;
                    ctx.beginPath(); ctx.arc(x, y - drop, r + 2, 0, 6.283); ctx.stroke();
                }
            }
            ctx.globalAlpha = 1;
        }
        function frame(now) {
            if (!host.isConnected) return;
            if (!start) start = now;
            var t = now - start;
            draw(t);
            count.textContent = String(Math.round(k * clamp((t - 1800) / 700, 0, 1)));
            if (t < 2900) raf = requestAnimationFrame(frame);
            else { done = true; count.textContent = String(k); }
        }
        size();
        if (window.ResizeObserver) new ResizeObserver(size).observe(host);
        if (REDUCE) { done = true; count.textContent = String(k); draw(1e9); return; }
        if (window.IntersectionObserver) {
            var io = new IntersectionObserver(function (es) {
                if (es[0].isIntersecting) { io.disconnect(); size(); raf = requestAnimationFrame(frame); }
            }, { threshold: 0.4 });
            io.observe(canvas);
        } else raf = requestAnimationFrame(frame);
    }

    /* ---------------------------------------------------------------------
       Command palette (Ctrl/Cmd + K). Pages are read from the navigation, so a
       new page shows up here without extra work.
       --------------------------------------------------------------------- */
    var paletteOpen = false;

    function initPalette() {
        var wrap = $("#cmdk"), input = $("#cmdkInput"), list = $("#cmdkList");
        if (!wrap || !input || !list) return;
        var shown = [], sel = 0, before = null, closing = 0;
        var mac = /Mac|iPhone|iPad/.test(navigator.platform || "");
        var keyHint = $("#cmdkKey");
        if (keyHint && mac) keyHint.textContent = "\u2318 K";

        function go(tab) {
            var b = $('.dock-btn[data-tab="' + tab + '"]');
            if (b) b.click();
        }
        function audit(ticker) {
            var f = $("#ticker"), form = $("#backtestForm");
            if (!f || !form) return;
            f.value = ticker;
            f.dispatchEvent(new Event("input", { bubbles: true }));
            go("terminal");
            if (form.requestSubmit) form.requestSubmit();
        }
        function commands(q) {
            var all = $$(".dock-btn[data-tab]").map(function (b) {
                var tab = b.getAttribute("data-tab");
                return { group: "Page", text: b.textContent.trim(), run: function () { go(tab); } };
            });
            all.push({ group: "Action", text: "Run the audit with current settings", run: function () { audit($("#ticker").value.trim()); } });
            if ($("#equitySvg")) all.push({ group: "Action", text: "Export tearsheet (.csv)", run: exportCsv });
            if (coverApi) all.push({ group: "Action", text: "Replay the intro", run: function () {
                scrollToY(0, true);
                coverApi.replay();
            } });
            $$(".preset-row button[data-ticker]").forEach(function (b) {
                var t = b.getAttribute("data-ticker");
                all.push({ group: "Audit", text: t, run: function () { audit(t); } });
            });
            var lq = q.toLowerCase();
            var out = lq ? all.filter(function (c) { return (c.group + " " + c.text).toLowerCase().indexOf(lq) >= 0; }) : all.slice(0, 10);
            var t = q.toUpperCase();
            if (/^\^?[A-Z0-9][A-Z0-9.\-=&]{0,19}$/.test(t) && !out.some(function (c) { return c.text.toUpperCase() === t; }))
                out.push({ group: "Audit", text: t, run: function () { audit(t); } });
            return out;
        }
        function paint() {
            list.textContent = "";
            shown.forEach(function (c, i) {
                var li = h("li");
                li.id = "cmdk-" + i;
                li.setAttribute("role", "option");
                li.setAttribute("aria-selected", i === sel ? "true" : "false");
                li.style.setProperty("--i", i);
                li.appendChild(h("span", null, c.text));
                li.appendChild(h("small", null, c.group));
                li.addEventListener("pointermove", function () { if (sel !== i) select(i); });
                li.addEventListener("click", function () { run(i); });
                list.appendChild(li);
            });
            if (!shown.length) list.appendChild(h("li", "cmdk-none", "Nothing matches. Try a page name or a ticker such as TCS.NS."));
            select(sel);
        }
        function select(i) {
            sel = i;
            $$('li[role="option"]', list).forEach(function (li, k) {
                li.setAttribute("aria-selected", k === sel ? "true" : "false");
                if (k === sel) li.scrollIntoView({ block: "nearest" });
            });
            if (shown.length) input.setAttribute("aria-activedescendant", "cmdk-" + sel);
            else input.removeAttribute("aria-activedescendant");
        }
        function open() {
            if (introState.running || paletteOpen) return;
            clearTimeout(closing);
            paletteOpen = true;
            before = document.activeElement;
            wrap.hidden = false;
            void wrap.offsetWidth;
            wrap.classList.add("on");
            input.value = ""; sel = 0; shown = commands(""); paint();
            if (lenis) lenis.stop();
            document.documentElement.classList.add("cmdk-lock");
            input.focus();
        }
        function close() {
            if (!paletteOpen) return;
            paletteOpen = false;
            wrap.classList.remove("on");
            document.documentElement.classList.remove("cmdk-lock");
            if (lenis) lenis.start();
            closing = setTimeout(function () { wrap.hidden = true; }, REDUCE ? 0 : 220);
            if (before && before.focus) before.focus({ preventScroll: true });
        }
        function run(i) {
            var c = shown[i];
            if (!c) return;
            close();
            c.run();
        }

        input.addEventListener("input", function () { sel = 0; shown = commands(input.value.trim()); paint(); });
        wrap.addEventListener("keydown", function (e) {
            if (e.key === "Escape") { e.preventDefault(); close(); }
            else if (e.key === "Tab") { e.preventDefault(); }
            else if (e.key === "ArrowDown" && shown.length) { e.preventDefault(); select((sel + 1) % shown.length); }
            else if (e.key === "ArrowUp" && shown.length) { e.preventDefault(); select((sel + shown.length - 1) % shown.length); }
            else if (e.key === "Enter") { e.preventDefault(); run(sel); }
        });
        wrap.addEventListener("pointerdown", function (e) { if (e.target === wrap) { e.preventDefault(); close(); } });
        document.addEventListener("keydown", function (e) {
            if ((e.ctrlKey || e.metaKey) && !e.altKey && String(e.key).toLowerCase() === "k") {
                e.preventDefault();
                if (paletteOpen) close(); else open();
            }
        });
        ["#cmdkOpen", "#dockMore"].forEach(function (id) { var b = $(id); if (b) b.addEventListener("click", open); });
    }

    /* the pinned section switcher steps aside while reading down, returns on the way up */
    function initSegHide() {
        var last = window.scrollY;
        window.addEventListener("scroll", function () {
            var y = window.scrollY, d = y - last;
            if (Math.abs(d) < 6) return;
            last = y;
            $$(".seg").forEach(function (bar) {
                var box = bar.parentElement.getBoundingClientRect();
                /* "pinned" means the box has scrolled well past the bar's resting place */
                bar.classList.toggle("away", d > 0 && box.top < 0);
            });
        }, { passive: true });
    }

    /* cursor light on panels, and the shortcut past the intro */
    function initSpotlight() {
        var toApp = $("#toApp");
        if (toApp) toApp.addEventListener("click", function () { scrollToY(contentTop()); });
        if (!window.matchMedia || !window.matchMedia("(hover: hover)").matches) return;
        document.addEventListener("pointermove", function (e) {
            var card = e.target.closest ? e.target.closest(".glass") : null;
            if (!card) return;
            var r = card.getBoundingClientRect();
            card.style.setProperty("--mx", (e.clientX - r.left) + "px");
            card.style.setProperty("--my", (e.clientY - r.top) + "px");
        }, { passive: true });
    }

    /* ---------------------------------------------------------------------
       Boot
       --------------------------------------------------------------------- */
    function boot() {
        try { if ("scrollRestoration" in history) history.scrollRestoration = "manual"; } catch (e) { /* ignore */ }
        window.scrollTo(0, 0);
        /* keep the page pinned to the top while the intro is playing */
        window.addEventListener("scroll", function () {
            if (document.documentElement.classList.contains("has-intro") && window.scrollY > 0) window.scrollTo(0, 0);
        }, { passive: true });

        initSmoothScroll();
        initClock();
        initTabs();
        initPalette();
        initSpotlight();
        initSegHide();
        initHeroWave();
        initForm();
        initPortfolio();
        initLabPresets();
        initHedge();
        initPlan();
        initOutputDelegation();
        initFlourishes();
        $$(".hero h1").forEach(splitChars);
        initHeroReveal();
        initPointerFx();
        initHeroFx();
        initViz();
        initReveal();
        initMarquee();
        initStory();
        tabHooks.push(function (target, view) { playHero(view); kickViz(); });

        try { coverApi = initCover(); } catch (e) { coverApi = null; }
        if (coverApi) {
            try { coverApi.replay(); } catch (e2) { coverApi = null; finishIntro(); }
        } else {
            finishIntro();
        }
        afterIntro(initOutput);
    }

    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
    else boot();
})();