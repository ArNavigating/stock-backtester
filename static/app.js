document.addEventListener("DOMContentLoaded", function () {
    const tickerInput = document.getElementById("ticker");

    document.querySelectorAll(".preset-row button[data-ticker]").forEach(function (btn) {
        if (tickerInput && btn.getAttribute("data-ticker") === tickerInput.value.trim().toUpperCase()) {
            btn.classList.add("active-chip");
        }
        btn.addEventListener("click", function () {
            document.querySelectorAll(".preset-row button[data-ticker]").forEach((b) => b.classList.remove("active-chip"));
            btn.classList.add("active-chip");
            tickerInput.value = btn.getAttribute("data-ticker");
        });
    });

    document.querySelectorAll(".cap-btn").forEach(function (btn) {
        btn.addEventListener("click", function () {
            document.getElementById("capital").value = btn.getAttribute("data-cap");
        });
    });

    const confSlider = document.getElementById("confidence");
    const confVal = document.getElementById("confVal");
    if (confSlider && confVal) {
        confSlider.addEventListener("input", function () {
            confVal.textContent = confSlider.value + "%";
        });
    }

    function bindSpotlights() {
        document.querySelectorAll(".panel, .kpi-card").forEach(function (el) {
            el.addEventListener("mousemove", function (e) {
                const rect = el.getBoundingClientRect();
                el.style.setProperty("--mouse-x", `${e.clientX - rect.left}px`);
                el.style.setProperty("--mouse-y", `${e.clientY - rect.top}px`);
            });
        });
    }
    bindSpotlights();

        // Top Pill Navigation Tab Switcher
    document.querySelectorAll("[data-tab]").forEach(function (btn) {
        btn.addEventListener("click", function () {
            const target = btn.getAttribute("data-tab");
            document.querySelectorAll(".nav-pill").forEach((p) => p.classList.remove("active"));
            const activePill = document.querySelector(`.nav-pill[data-tab="${target}"]`);
            if (activePill) activePill.classList.add("active");

            document.querySelectorAll(".tab-view").forEach((v) => v.classList.remove("active"));
            const targetView = document.getElementById(`view-${target}`);
            if (targetView) targetView.classList.add("active");
            bindSpotlights();
        });
    });

    // Vesper-style 60fps Interactive Particle Wave
    const waveCanvas = document.getElementById("heroWave");
    if (waveCanvas) {
        const ctx = waveCanvas.getContext("2d");
        let w, h, t = 0, mouseX = -999, mouseY = -999;

        function resizeWave() {
            w = waveCanvas.width = waveCanvas.offsetWidth;
            h = waveCanvas.height = waveCanvas.offsetHeight;
        }
        window.addEventListener("resize", resizeWave);
        resizeWave();

        waveCanvas.parentElement.addEventListener("mousemove", (e) => {
            const rect = waveCanvas.getBoundingClientRect();
            mouseX = e.clientX - rect.left;
            mouseY = e.clientY - rect.top;
        });

        function renderWave() {
            ctx.clearRect(0, 0, w, h);
            t += 0.016;
            const cols = 75, rows = 14;
            for (let i = 0; i < cols; i++) {
                const x = (i / (cols - 1)) * w;
                const normX = i / cols;
                for (let j = 0; j < rows; j++) {
                    const yOffset = (j - rows / 2) * 7;
                    const wave1 = Math.sin(normX * 5 + t) * 34;
                    const wave2 = Math.cos(normX * 3 - t * 0.7 + j * 0.25) * 18;
                    let y = h * 0.52 + wave1 + wave2 + yOffset;

                    const dx = x - mouseX, dy = y - mouseY;
                    const dist = Math.hypot(dx, dy);
                    if (dist < 130) y += (1 - dist / 130) * 22;

                    const alpha = (1 - Math.abs(j - rows / 2) / (rows / 2)) * 0.45;
                    ctx.fillStyle = `rgba(0, 229, 255, ${alpha.toFixed(2)})`;
                    ctx.fillRect(x, y, 1.8, 1.8);
                }
            }
            requestAnimationFrame(renderWave);
        }
        renderWave();
    }

    // Portfolio Lab Presets & AJAX Execution
    document.querySelectorAll(".port-preset").forEach((btn) => {
        btn.addEventListener("click", () => {
            document.getElementById("portTickers").value = btn.getAttribute("data-tickers");
        });
    });

    const portForm = document.getElementById("portfolioForm");
    if (portForm) {
        portForm.addEventListener("submit", async function (e) {
            e.preventDefault();
            const btn = document.getElementById("portSubmitBtn");
            const out = document.getElementById("portfolioResults");
            const orig = btn.innerHTML;
            btn.innerHTML = "<span>COMPUTING CHOLESKY CORRELATION &amp; PORTFOLIO VaR...</span><span>⏳</span>";
            btn.disabled = true;

            try {
                const res = await fetch("/api/portfolio", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        tickers: document.getElementById("portTickers").value,
                        capital: document.getElementById("portCapital").value,
                        period: document.getElementById("period") ? document.getElementById("period").value : "2y",
                        forecast_days: document.getElementById("portDays").value,
                    }),
                });
                const d = await res.json();
                if (!res.ok) throw new Error(d.error || "Portfolio calculation failed");

                const corrHeaders = d.tickers.map((t) => `<th>${t}</th>`).join("");
                const corrRows = d.corr_matrix.map((row, rIdx) => {
                    const cells = row.map((val) => {
                        const bg = val >= 0.7 ? "rgba(255,59,92,0.22)" : val <= 0.25 ? "rgba(0,230,118,0.18)" : "rgba(0,229,255,0.08)";
                        return `<td class="corr-cell" style="background:${bg}">${val.toFixed(2)}</td>`;
                    }).join("");
                    return `<tr><td><strong>${d.tickers[rIdx]}</strong></td>${cells}</tr>`;
                }).join("");

                const weightRows = d.weights_table.map((w) => `
                    <tr>
                        <td><strong>${w.ticker}</strong></td>
                        <td>${w.vol_pct}%</td>
                        <td>${w.eq_weight_pct}%</td>
                        <td class="acid"><strong>${w.mv_weight_pct}%</strong></td>
                    </tr>`).join("");

                out.innerHTML = `
                    <section class="panel">
                        <div class="panel-header">
                            <span>// PORTFOLIO DIVERSIFICATION &amp; TAIL RISK (${d.tickers.length} ASSETS)</span>
                            <span class="verdict ${d.diversification_ratio >= 1.15 ? "win" : "loss"}">DIVERSIFICATION RATIO: ${d.diversification_ratio}x</span>
                        </div>
                        <div class="kpi-grid">
                            <div class="kpi-card highlight">
                                <span class="kpi-label">MIN-VARIANCE vs. EQUAL VOL</span>
                                <span class="kpi-val acid">${d.min_var_vol_pct}% <span class="muted">/ ${d.equal_vol_pct}%</span></span>
                                <span class="kpi-delta pos">ANNUALIZED PORTFOLIO VOLATILITY</span>
                            </div>
                            <div class="kpi-card">
                                <span class="kpi-label">PORTFOLIO 95% VaR</span>
                                <span class="kpi-val neg-text">-${d.currency}${d.var_95_amount.toLocaleString()}</span>
                                <span class="kpi-delta muted">-${d.var_95_pct}% TAIL LOSS THRESHOLD</span>
                            </div>
                            <div class="kpi-card">
                                <span class="kpi-label">PORTFOLIO 95% CVaR</span>
                                <span class="kpi-val neg-text">-${d.currency}${d.cvar_95_amount.toLocaleString()}</span>
                                <span class="kpi-delta muted">-${d.cvar_95_pct}% WORST-5% CRASH AVG</span>
                            </div>
                        </div>
                        <div class="panel-header sub-header"><span>// PAIRWISE CORRELATION MATRIX (RED ≥ 0.70 HIGH CONCENTRATION)</span></div>
                        <div class="table-scroll" style="margin-bottom:24px;">
                            <table class="trade-table"><thead><tr><th>ASSET</th>${corrHeaders}</tr></thead><tbody>${corrRows}</tbody></table>
                        </div>
                        <div class="panel-header sub-header"><span>// OPTIMAL MINIMUM-VARIANCE ALLOCATION</span></div>
                        <div class="table-scroll">
                            <table class="trade-table"><thead><tr><th>ASSET</th><th>ANNUAL VOL</th><th>EQUAL WEIGHT</th><th>MIN-VARIANCE WEIGHT</th></tr></thead><tbody>${weightRows}</tbody></table>
                        </div>
                    </section>`;
                bindSpotlights();
            } catch (err) {
                out.innerHTML = `<section class="panel error-box">[!] ${err.message}</section>`;
            } finally {
                btn.innerHTML = orig;
                btn.disabled = false;
            }
        });
    }

    const ns = "http" + "://www.w3.org/2000/svg";
    const W = 800;
    const H = 260;
    const padY = 18;

    function addGridLines(svgEl) {
        const defs = document.createElementNS(ns, "defs");
        const gradient = document.createElementNS(ns, "linearGradient");
        gradient.setAttribute("id", `area-${svgEl.id}`);
        gradient.setAttribute("x1", "0"); gradient.setAttribute("x2", "0");
        gradient.setAttribute("y1", "0"); gradient.setAttribute("y2", "1");
        const tint = svgEl.id === "mcSvg" ? "0,229,255" : "0,230,118";
        [["0%", `rgba(${tint},.22)`], ["100%", `rgba(${tint},0)`]].forEach(([offset, color]) => {
            const stop = document.createElementNS(ns, "stop");
            stop.setAttribute("offset", offset); stop.setAttribute("stop-color", color); gradient.appendChild(stop);
        });
        defs.appendChild(gradient);
        svgEl.appendChild(defs);
        for (let i = 1; i <= 3; i++) {
            const yPos = (H / 4) * i;
            const gridLine = document.createElementNS(ns, "line");
            gridLine.setAttribute("x1", 0);
            gridLine.setAttribute("x2", W);
            gridLine.setAttribute("y1", yPos);
            gridLine.setAttribute("y2", yPos);
            gridLine.setAttribute("stroke", "rgba(255,255,255,0.06)");
            gridLine.setAttribute("stroke-width", "1");
            svgEl.appendChild(gridLine);
        }
    }

    function mapCoords(arr, minVal, range) {
        return arr.map(function (val, idx) {
            const x = (idx / Math.max(arr.length - 1, 1)) * W;
            const y = H - padY - ((val - minVal) / range) * (H - padY * 2);
            return { x: x.toFixed(1), y: y.toFixed(1) };
        });
    }

    function coordsToPoints(coords) {
        return coords.map((c) => `${c.x},${c.y}`).join(" ");
    }

    function createCrosshair(svgEl, dotColor) {
        const line = document.createElementNS(ns, "line");
        line.setAttribute("y1", 0);
        line.setAttribute("y2", H);
        line.setAttribute("stroke", "rgba(0, 229, 255, 0.45)");
        line.setAttribute("stroke-width", "1.2");
        line.setAttribute("stroke-dasharray", "3,3");
        line.style.display = "none";

        const dot = document.createElementNS(ns, "circle");
        dot.setAttribute("r", "4.5");
        dot.setAttribute("fill", dotColor);
        dot.setAttribute("stroke", "#070A0F");
        dot.setAttribute("stroke-width", "1.8");
        dot.style.display = "none";

        svgEl.appendChild(line);
        svgEl.appendChild(dot);
        return { line, dot };
    }
    function initDynamicUI() {
        const eqSvg = document.getElementById("equitySvg");
        if (eqSvg) {
            eqSvg.innerHTML = "";
            const ticker = eqSvg.getAttribute("data-ticker") || "ASSET";
            const mlData = JSON.parse(eqSvg.getAttribute("data-ml"));
            const bhData = JSON.parse(eqSvg.getAttribute("data-bh"));
            const dates = JSON.parse(eqSvg.getAttribute("data-dates"));
            const markers = JSON.parse(eqSvg.getAttribute("data-markers") || "[]");
            const currency = eqSvg.getAttribute("data-currency");
            const tooltip = document.getElementById("chartTooltip");

            const allVals = mlData.concat(bhData);
            const minVal = Math.min.apply(null, allVals);
            const maxVal = Math.max.apply(null, allVals);
            const range = maxVal - minVal || 1;

            addGridLines(eqSvg);

            const mlCoords = mapCoords(mlData, minVal, range);
            const bhCoords = mapCoords(bhData, minVal, range);

            const area = document.createElementNS(ns, "polygon");
            area.setAttribute("points", `${mlCoords[0].x},${H} ${coordsToPoints(mlCoords)} ${mlCoords[mlCoords.length - 1].x},${H}`);
            area.setAttribute("fill", `url(#area-${eqSvg.id})`);
            eqSvg.appendChild(area);

            const bhLine = document.createElementNS(ns, "polyline");
            bhLine.setAttribute("fill", "none");
            bhLine.setAttribute("stroke", "#FF3B5C");
            bhLine.setAttribute("stroke-width", "2.2");
            bhLine.setAttribute("stroke-dasharray", "6,5");
            bhLine.setAttribute("points", coordsToPoints(bhCoords));
            eqSvg.appendChild(bhLine);

            const mlLine = document.createElementNS(ns, "polyline");
            mlLine.setAttribute("fill", "none");
            mlLine.setAttribute("stroke", "#00E676");
            mlLine.setAttribute("stroke-width", "2.8");
            mlLine.setAttribute("class", "animate-draw");
            mlLine.setAttribute("points", coordsToPoints(mlCoords));
            eqSvg.appendChild(mlLine);

            const markerByIdx = {};
            markers.forEach(function (m) {
                markerByIdx[m.idx] = m;
                const pt = mlCoords[m.idx];
                if (!pt) return;
                const cx = parseFloat(pt.x);
                const cy = parseFloat(pt.y);
                const tri = document.createElementNS(ns, "polygon");
                if (m.side === "BUY") {
                    tri.setAttribute("points", `${cx},${cy - 8} ${cx - 5},${cy + 2} ${cx + 5},${cy + 2}`);
                    tri.setAttribute("fill", "#00E676");
                } else {
                    tri.setAttribute("points", `${cx},${cy + 8} ${cx - 5},${cy - 2} ${cx + 5},${cy - 2}`);
                    tri.setAttribute("fill", "#FF3B5C");
                }
                tri.setAttribute("stroke", "#070A0F");
                tri.setAttribute("stroke-width", "1");
                eqSvg.appendChild(tri);
            });

            const crosshair = createCrosshair(eqSvg, "#00E676");

            eqSvg.addEventListener("mousemove", function (e) {
                const rect = eqSvg.getBoundingClientRect();
                const ratio = Math.min(Math.max((e.clientX - rect.left) / rect.width, 0), 1);
                const idx = Math.round(ratio * (mlData.length - 1));
                const pt = mlCoords[idx];
                const sig = markerByIdx[idx] ? `  |  [${markerByIdx[idx].side} @ ${currency}${markerByIdx[idx].price}]` : "";

                crosshair.line.style.display = "block";
                crosshair.line.setAttribute("x1", pt.x);
                crosshair.line.setAttribute("x2", pt.x);
                crosshair.dot.style.display = "block";
                crosshair.dot.setAttribute("cx", pt.x);
                crosshair.dot.setAttribute("cy", pt.y);

                tooltip.style.display = "block";
                tooltip.textContent =
                    `${dates[idx]}  |  Strat: ${currency}${mlData[idx].toLocaleString()}  |  B&H: ${currency}${bhData[idx].toLocaleString()}${sig}`;
            });

            eqSvg.addEventListener("mouseleave", function () {
                tooltip.style.display = "none";
                crosshair.line.style.display = "none";
                crosshair.dot.style.display = "none";
            });

            const exportBtn = document.getElementById("exportCsvBtn");
            if (exportBtn) {
                exportBtn.addEventListener("click", function () {
                    const rows = [["Date", "Strategy_Equity", "Buy_Hold_Equity", "Signal", "Exec_Price"]];
                    for (let i = 0; i < dates.length; i++) {
                        const m = markerByIdx[i];
                        rows.push([dates[i], mlData[i], bhData[i], m ? m.side : "", m ? m.price : ""]);
                    }
                    const mcEl = document.getElementById("mcSvg");
                    if (mcEl) {
                        const fDates = JSON.parse(mcEl.getAttribute("data-dates"));
                        const fBull = JSON.parse(mcEl.getAttribute("data-bull"));
                        const fMed = JSON.parse(mcEl.getAttribute("data-median"));
                        const fBear = JSON.parse(mcEl.getAttribute("data-bear"));
                        rows.push([]);
                        rows.push(["Forecast_Date", "MC_Bull_95", "MC_Median_50", "MC_Bear_5"]);
                        for (let j = 0; j < fDates.length; j++) {
                            rows.push([fDates[j], fBull[j], fMed[j], fBear[j]]);
                        }
                    }
                    const csv = "data:text/csv;charset=utf-8," + rows.map((r) => r.join(",")).join("\n");
                    const a = document.createElement("a");
                    a.setAttribute("href", encodeURI(csv));
                    a.setAttribute("download", `${ticker}_hindsight_v4_tearsheet.csv`);
                    document.body.appendChild(a);
                    a.click();
                    document.body.removeChild(a);
                });
            }
        }

        const mcSvg = document.getElementById("mcSvg");
        if (mcSvg) {
            mcSvg.innerHTML = "";
            const medData = JSON.parse(mcSvg.getAttribute("data-median"));
            const bullData = JSON.parse(mcSvg.getAttribute("data-bull"));
            const bearData = JSON.parse(mcSvg.getAttribute("data-bear"));
            const dates = JSON.parse(mcSvg.getAttribute("data-dates"));
            const currency = mcSvg.getAttribute("data-currency");
            const tooltip = document.getElementById("mcTooltip");

            const allVals = bullData.concat(bearData, medData);
            const minVal = Math.min.apply(null, allVals);
            const maxVal = Math.max.apply(null, allVals);
            const range = maxVal - minVal || 1;

            addGridLines(mcSvg);

            const bullCoords = mapCoords(bullData, minVal, range);
            const bearCoords = mapCoords(bearData, minVal, range);
            const medCoords = mapCoords(medData, minVal, range);

            const conePolygon = document.createElementNS(ns, "polygon");
            const polyPoints = bullCoords.concat(bearCoords.slice().reverse()).map((c) => `${c.x},${c.y}`).join(" ");
            conePolygon.setAttribute("points", polyPoints);
            conePolygon.setAttribute("fill", "url(#area-mcSvg)");
            mcSvg.appendChild(conePolygon);

            const bearLine = document.createElementNS(ns, "polyline");
            bearLine.setAttribute("fill", "none");
            bearLine.setAttribute("stroke", "#FF3B5C");
            bearLine.setAttribute("stroke-width", "1.8");
            bearLine.setAttribute("stroke-dasharray", "5,4");
            bearLine.setAttribute("points", coordsToPoints(bearCoords));
            mcSvg.appendChild(bearLine);

            const bullLine = document.createElementNS(ns, "polyline");
            bullLine.setAttribute("fill", "none");
            bullLine.setAttribute("stroke", "#00E5FF");
            bullLine.setAttribute("stroke-width", "1.8");
            bullLine.setAttribute("points", coordsToPoints(bullCoords));
            mcSvg.appendChild(bullLine);

            const medLine = document.createElementNS(ns, "polyline");
            medLine.setAttribute("fill", "none");
            medLine.setAttribute("stroke", "#F4F6F8");
            medLine.setAttribute("stroke-width", "2.6");
            medLine.setAttribute("class", "animate-draw");
            medLine.setAttribute("points", coordsToPoints(medCoords));
            mcSvg.appendChild(medLine);

            const crosshair = createCrosshair(mcSvg, "#00E5FF");

            mcSvg.addEventListener("mousemove", function (e) {
                const rect = mcSvg.getBoundingClientRect();
                const ratio = Math.min(Math.max((e.clientX - rect.left) / rect.width, 0), 1);
                const idx = Math.round(ratio * (medData.length - 1));
                const pt = medCoords[idx];

                crosshair.line.style.display = "block";
                crosshair.line.setAttribute("x1", pt.x);
                crosshair.line.setAttribute("x2", pt.x);
                crosshair.dot.style.display = "block";
                crosshair.dot.setAttribute("cx", pt.x);
                crosshair.dot.setAttribute("cy", pt.y);

                tooltip.style.display = "block";
                tooltip.textContent =
                    `${dates[idx]}  |  P95: ${currency}${bullData[idx].toLocaleString()}  |  P50: ${currency}${medData[idx].toLocaleString()}  |  P5: ${currency}${bearData[idx].toLocaleString()}`;
            });

            mcSvg.addEventListener("mouseleave", function () {
                tooltip.style.display = "none";
                crosshair.line.style.display = "none";
                crosshair.dot.style.display = "none";
            });
        }

        document.querySelectorAll("[data-switch-strategy]").forEach(function (row) {
            row.addEventListener("click", function () {
                const stratSelect = document.getElementById("strategy");
                if (stratSelect) {                    stratSelect.value = row.getAttribute("data-switch-strategy");
                    document.getElementById("backtestForm").dispatchEvent(new Event("submit", { cancelable: true }));
                }
            });
        });
    }

    initDynamicUI();

    const form = document.getElementById("backtestForm");
    if (form) {
        form.addEventListener("submit", async function (e) {
            e.preventDefault();

            const btn = document.getElementById("submitBtn");
            const originalHTML = btn.innerHTML;
            btn.innerHTML = "<span>RUNNING 4-STRATEGY BENCHMARK &amp; PERMUTATION AUDIT...</span><span>⏳</span>";
            btn.disabled = true;

            const payload = new URLSearchParams({
                ticker: document.getElementById("ticker").value.trim(),
                strategy: document.getElementById("strategy").value,
                period: document.getElementById("period").value,
                capital: document.getElementById("capital").value,
                n_estimators: document.getElementById("n_estimators").value,
                confidence: document.getElementById("confidence").value,
                fee_pct: document.getElementById("fee_pct").value,
                forecast_days: document.getElementById("forecast_days").value,
                n_sims: document.getElementById("n_sims").value,
            });

            try {
                const res = await fetch("/", {
                    method: "POST",
                    headers: { "Content-Type": "application/x-www-form-urlencoded" },
                    body: payload.toString(),
                });
                const html = await res.text();
                const doc = new DOMParser().parseFromString(html, "text/html");

                const currentTerminal = document.getElementById("view-terminal");
                const newTerminal = doc.getElementById("view-terminal");

                if (currentTerminal && newTerminal) {
                    Array.from(currentTerminal.children).slice(2).forEach((el) => el.remove());
                    Array.from(newTerminal.children).slice(2).forEach((el) => currentTerminal.appendChild(el));
                    initDynamicUI();
                    bindSpotlights();
                } else {
                    alert("Server error occurred. Check Vercel logs or try a different ticker.");
                }
            } catch (err) {
                alert("Simulation request failed: " + err.message);
            } finally {
                btn.innerHTML = originalHTML;
                btn.disabled = false;
            }
        });
    }
});


