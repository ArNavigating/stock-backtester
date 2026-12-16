/* =========================================================================
   HINDSIGHT CAPITAL // terminal front-end
   Vanilla JS only: canvas hero, cursor spotlights, odometers, self-drawing
   SVG charts, zero-reload AJAX and the Portfolio Lab renderer.
   ========================================================================= */
(function () {
    "use strict";

    var SVG_NS = "http://" + "www.w3.org/2000/svg";
    var REDUCE = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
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
       Cursor-tracking spotlight borders (single delegated, rAF-throttled)
       --------------------------------------------------------------------- */
    function initSpotlight() {
        var raf = 0, px = -9999, py = -9999;

        function flush() {
            raf = 0;
            var cards = $$(".glass");
            var rects = cards.map(function (c) { return c.getBoundingClientRect(); });
            for (var i = 0; i < cards.length; i++) {
                var r = rects[i];
                if (!r.width || r.bottom < -200 || r.top > window.innerHeight + 200) continue;
                cards[i].style.setProperty("--mx", (px - r.left).toFixed(1) + "px");
                cards[i].style.setProperty("--my", (py - r.top).toFixed(1) + "px");
            }
        }

        document.addEventListener("pointermove", function (e) {
            px = e.clientX; py = e.clientY;
            if (!raf) raf = requestAnimationFrame(flush);
        }, { passive: true });

        document.documentElement.addEventListener("mouseleave", function () {
            px = py = -9999;
            if (!raf) raf = requestAnimationFrame(flush);
        });
    }

    /* ---------------------------------------------------------------------
       Tabs with sliding glider
       --------------------------------------------------------------------- */
    function initTabs() {
        var nav = $("#topNav");
        if (!nav) return;
        var glider = $(".nav-glider", nav);
        var pills = $$(".nav-pill", nav);

        function moveGlider(instant) {
            var a = $(".nav-pill.active", nav);
            if (!a || !glider || !a.offsetWidth) return;
            if (instant) glider.style.transition = "none";
            glider.style.width = a.offsetWidth + "px";
            glider.style.transform = "translateX(" + a.offsetLeft + "px)";
            if (instant) {
                void glider.offsetWidth;
                glider.style.transition = "";
            }
        }

        function activate(target, user) {
            var view = document.getElementById("view-" + target);
            if (!view) return;
            pills.forEach(function (p) {
                var on = p.getAttribute("data-tab") === target;
                p.classList.toggle("active", on);
                p.setAttribute("aria-selected", on ? "true" : "false");
            });
            $$(".tab-view").forEach(function (v) { v.classList.toggle("active", v === view); });
            moveGlider(false);
            if (user) {
                try { history.replaceState(null, "", "#" + target); } catch (e) { /* ignore */ }
                window.scrollTo({ top: 0, behavior: REDUCE ? "auto" : "smooth" });
            }
        }

        $$("[data-tab]").forEach(function (btn) {
            btn.addEventListener("click", function () { activate(btn.getAttribute("data-tab"), true); });
        });

        var initial = (location.hash || "").replace("#", "");
        if (initial && document.getElementById("view-" + initial)) activate(initial, false);

        moveGlider(true);
        window.addEventListener("resize", function () { moveGlider(true); });
        if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { moveGlider(true); });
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
            gradLine.addColorStop(0, "rgba(0,229,255,0)");
            gradLine.addColorStop(0.2, "rgba(0,229,255,1)");
            gradLine.addColorStop(0.62, "rgba(245,197,66,1)");
            gradLine.addColorStop(1, "rgba(245,197,66,0)");

            gradFill = ctx.createLinearGradient(0, hgt * 0.35, 0, hgt);
            gradFill.addColorStop(0, "rgba(0,229,255,0.12)");
            gradFill.addColorStop(1, "rgba(0,229,255,0)");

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
                ctx.fillStyle = p.gold ? "#F5C542" : "#00E5FF";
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
            if (el.__odo) return;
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

        var clipRect = chartDefs(svgEl, "eq", "#00E676", 3.4);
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
        s("path", { d: pathOf(bh, X, Y), fill: "none", stroke: "#F5C542", "stroke-width": 1.6, "stroke-dasharray": "5 5", "stroke-linejoin": "round", opacity: 0.92 }, gClip);
        s("path", { d: mlPath, fill: "none", stroke: "#00E676", "stroke-width": 2.4, "stroke-linejoin": "round", "stroke-linecap": "round", filter: "url(#eqGlow)" }, gClip);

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
                fill: up ? "#00E676" : "#FF3B5C", stroke: "#05070A", "stroke-width": 1.2
            }, gMark);
        });

        var head = s("circle", { r: 4.5, fill: "#E9FFF3", stroke: "#00E676", "stroke-width": 2, opacity: 0 }, svgEl);

        var xh = s("line", { "class": "xhair", y1: m.t, y2: m.t + ph, style: "display:none" }, svgEl);
        var dotA = s("circle", { r: 4.5, fill: "#00E676", stroke: "#05070A", "stroke-width": 2, style: "display:none" }, svgEl);
        var dotB = s("circle", { r: 4, fill: "#F5C542", stroke: "#05070A", "stroke-width": 2, style: "display:none" }, svgEl);

        var tip = $("#chartTooltip"), wrap = svgEl.parentElement;
        var tDate, r1, r2, r3, tSig;
        if (tip) {
            tip.textContent = "";
            tDate = h("div", "tt-date");
            r1 = ttRow("#00E676", "STRATEGY");
            r2 = ttRow("#F5C542", "BUY & HOLD");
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

        var clipRect = chartDefs(svgEl, "mc", "#00E5FF", 3.2);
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
        s("path", { d: pathOf(bear, X, Y), fill: "none", stroke: "#FF3B5C", "stroke-width": 1.6, "stroke-dasharray": "5 5", "stroke-linejoin": "round" }, gClip);
        s("path", { d: pathOf(bull, X, Y), fill: "none", stroke: "#00E5FF", "stroke-width": 1.8, "stroke-linejoin": "round" }, gClip);
        s("path", { d: pathOf(med, X, Y), fill: "none", stroke: "#FFE7A3", "stroke-width": 2.5, "stroke-linejoin": "round", "stroke-linecap": "round", filter: "url(#mcGlow)" }, gClip);

        var head = s("circle", { r: 4.5, fill: "#FFF8E0", stroke: "#F5C542", "stroke-width": 2, opacity: 0 }, svgEl);
        var xh = s("line", { "class": "xhair", y1: m.t, y2: m.t + ph, style: "display:none" }, svgEl);
        var dots = [["#00E5FF", bull], ["#FFE7A3", med], ["#FF3B5C", bear]].map(function (c) {
            return { arr: c[1], el: s("circle", { r: 4, fill: c[0], stroke: "#05070A", "stroke-width": 2, style: "display:none" }, svgEl) };
        });

        var tip = $("#mcTooltip"), wrap = svgEl.parentElement;
        var tDate, rows;
        if (tip) {
            tip.textContent = "";
            tDate = h("div", "tt-date");
            rows = [ttRow("#00E5FF", "P95 BULL"), ttRow("#FFE7A3", "P50 MEDIAN"), ttRow("#FF3B5C", "P5 BEAR")];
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
        s("stop", { offset: "0%", "stop-color": "#00E676", "stop-opacity": 0.3 }, g);
        s("stop", { offset: "100%", "stop-color": "#00E676", "stop-opacity": 0 }, g);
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

        runOdometers($("#terminalOutput"));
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
        btn.innerHTML = "<span>RUNNING 4-STRATEGY BENCHMARK &amp; PERMUTATION AUDIT...</span><span>⏳</span>";
        btn.disabled = true;
        out.classList.add("is-loading");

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
                window.scrollTo({ top: window.scrollY + top - 90, behavior: REDUCE ? "auto" : "smooth" });
            }
        } catch (err) {
            toast("Simulation request failed: " + (err && err.message ? err.message : err));
        } finally {
            btn.innerHTML = originalHTML;
            btn.disabled = false;
            out.classList.remove("is-loading");
            busy = false;
        }
    }

    /* ---------------------------------------------------------------------
       Portfolio Lab
       --------------------------------------------------------------------- */
    function corrColor(v) {
        if (v >= 0.7) return "rgba(255,59,92," + (0.16 + clamp((v - 0.7) / 0.3, 0, 1) * 0.32).toFixed(2) + ")";
        if (v <= 0.25) return "rgba(0,230,118," + (0.12 + clamp(0.25 - v, 0, 1) * 0.3).toFixed(2) + ")";
        return "rgba(0,229,255,0.08)";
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
                '<h2>// PORTFOLIO DIVERSIFICATION &amp; TAIL RISK (' + tickers.length + ' ASSETS)</h2>' +
                '<div class="header-actions"><span class="verdict ' + (good ? "win" : "loss") + '">DIVERSIFICATION RATIO: ' + esc(d.diversification_ratio) + 'x</span></div>' +
            '</div>' +
            '<div class="bento">' +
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
                '<section class="glass cell c-7">' +
                    '<div class="panel-header"><span>// PAIRWISE CORRELATION MATRIX (RED ≥ 0.70 HIGH CONCENTRATION)</span></div>' +
                    '<div class="table-scroll"><table class="trade-table corr-table"><thead><tr><th>ASSET</th>' + corrHead + '</tr></thead><tbody>' + corrRows + '</tbody></table></div>' +
                    '<div class="corr-legend"><span><i style="background:rgba(255,59,92,0.45)"></i>0.70 and above</span><span><i style="background:rgba(0,229,255,0.2)"></i>moderate</span><span><i style="background:rgba(0,230,118,0.4)"></i>0.25 and below</span></div>' +
                '</section>' +
                '<section class="glass cell c-5">' +
                    '<div class="panel-header"><span>// OPTIMAL MINIMUM-VARIANCE ALLOCATION</span></div>' +
                    '<div class="table-scroll"><table class="trade-table"><thead><tr><th>ASSET</th><th>ANNUAL VOL</th><th>EQUAL WEIGHT</th><th>MIN-VARIANCE WEIGHT</th></tr></thead><tbody>' + weightRows + '</tbody></table></div>' +
                '</section>' +
            '</div>';
    }

    function initPortfolio() {
        var portForm = $("#portfolioForm");
        if (!portForm) return;

        portForm.addEventListener("submit", async function (e) {
            e.preventDefault();
            var btn = document.getElementById("portSubmitBtn");
            var out = document.getElementById("portfolioResults");
            var orig = btn.innerHTML;
            btn.innerHTML = "<span>COMPUTING CHOLESKY CORRELATION &amp; PORTFOLIO VaR...</span><span>⏳</span>";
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

    /* ---------------------------------------------------------------------
       Boot
       --------------------------------------------------------------------- */
    function boot() {
        initClock();
        initSpotlight();
        initTabs();
        initHeroWave();
        initForm();
        initPortfolio();
        initOutputDelegation();
        initOutput();
    }

    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
    else boot();
})();