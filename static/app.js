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

    const ns = "http" + "://www.w3.org/2000/svg";
    const W = 800;
    const H = 260;
    const padY = 18;

    function addGridLines(svgEl) {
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

    function initCharts() {
        const eqSvg = document.getElementById("equitySvg");
        if (eqSvg) {
            eqSvg.innerHTML = "";
            const mlData = JSON.parse(eqSvg.getAttribute("data-ml"));
            const bhData = JSON.parse(eqSvg.getAttribute("data-bh"));
            const dates = JSON.parse(eqSvg.getAttribute("data-dates"));
            const currency = eqSvg.getAttribute("data-currency");
            const tooltip = document.getElementById("chartTooltip");

            const allVals = mlData.concat(bhData);
            const minVal = Math.min.apply(null, allVals);
            const maxVal = Math.max.apply(null, allVals);
            const range = maxVal - minVal || 1;

            addGridLines(eqSvg);

            const bhLine = document.createElementNS(ns, "polyline");
            bhLine.setAttribute("fill", "none");
            bhLine.setAttribute("stroke", "#FF3B5C");
            bhLine.setAttribute("stroke-width", "2.2");
            bhLine.setAttribute("stroke-dasharray", "6,5");
            bhLine.setAttribute("points", coordsToPoints(mapCoords(bhData, minVal, range)));
            eqSvg.appendChild(bhLine);

            const mlLine = document.createElementNS(ns, "polyline");
            mlLine.setAttribute("fill", "none");
            mlLine.setAttribute("stroke", "#00E676");
            mlLine.setAttribute("stroke-width", "2.8");
            mlLine.setAttribute("points", coordsToPoints(mapCoords(mlData, minVal, range)));
            eqSvg.appendChild(mlLine);

            eqSvg.addEventListener("mousemove", function (e) {
                const rect = eqSvg.getBoundingClientRect();
                const ratio = Math.min(Math.max((e.clientX - rect.left) / rect.width, 0), 1);
                const idx = Math.round(ratio * (mlData.length - 1));
                tooltip.style.display = "block";
                tooltip.textContent =
                    `${dates[idx]}  |  ML: ${currency}${mlData[idx].toLocaleString()}  |  B&H: ${currency}${bhData[idx].toLocaleString()}`;
            });

            eqSvg.addEventListener("mouseleave", function () {
                tooltip.style.display = "none";
            });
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
            conePolygon.setAttribute("fill", "rgba(0, 229, 255, 0.11)");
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
            medLine.setAttribute("points", coordsToPoints(medCoords));
            mcSvg.appendChild(medLine);

            mcSvg.addEventListener("mousemove", function (e) {
                const rect = mcSvg.getBoundingClientRect();
                const ratio = Math.min(Math.max((e.clientX - rect.left) / rect.width, 0), 1);
                const idx = Math.round(ratio * (medData.length - 1));
                tooltip.style.display = "block";
                tooltip.textContent =
                    `${dates[idx]}  |  P95: ${currency}${bullData[idx].toLocaleString()}  |  P50: ${currency}${medData[idx].toLocaleString()}  |  P5: ${currency}${bearData[idx].toLocaleString()}`;
            });

            mcSvg.addEventListener("mouseleave", function () {
                tooltip.style.display = "none";
            });
        }
    }

    initCharts();

    const form = document.getElementById("backtestForm");
    if (form) {
        form.addEventListener("submit", async function (e) {
            e.preventDefault();

            const btn = document.getElementById("submitBtn");
            const originalHTML = btn.innerHTML;
            btn.innerHTML = "<span>COMPUTING ENSEMBLE &amp; MONTE CARLO PATHS...</span><span>⏳</span>";
            btn.disabled = true;

            const payload = new URLSearchParams({
                ticker: document.getElementById("ticker").value.trim(),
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

                const currentWrapper = document.querySelector(".wrapper");
                const newWrapper = doc.querySelector(".wrapper");

                if (currentWrapper && newWrapper) {
                    Array.from(currentWrapper.children).slice(3).forEach((el) => el.remove());
                    Array.from(newWrapper.children).slice(3).forEach((el) => currentWrapper.appendChild(el));
                    initCharts();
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
