document.addEventListener("DOMContentLoaded", function () {
    // Preset ticker buttons
    document.querySelectorAll(".preset-row button").forEach(function (btn) {
        btn.addEventListener("click", function () {
            document.getElementById("ticker").value = btn.getAttribute("data-ticker");
        });
    });

    // Confidence slider live label
    const confSlider = document.getElementById("confidence");
    const confVal = document.getElementById("confVal");
    if (confSlider && confVal) {
        confSlider.addEventListener("input", function () {
            confVal.textContent = confSlider.value + "%";
        });
    }

    // Loading state on form submit
    const form = document.getElementById("backtestForm");
    if (form) {
        form.addEventListener("submit", function () {
            const btn = document.getElementById("submitBtn");
            btn.textContent = "COMPUTING TELEMETRY & TRAINING FOREST...";
            btn.disabled = true;
        });
    }

    // Render crisp SVG Equity Curve if results exist
    const svg = document.getElementById("equitySvg");
    if (svg) {
        const mlData = JSON.parse(svg.getAttribute("data-ml"));
        const bhData = JSON.parse(svg.getAttribute("data-bh"));
        const dates = JSON.parse(svg.getAttribute("data-dates"));
        const currency = svg.getAttribute("data-currency");
        const tooltip = document.getElementById("chartTooltip");

        const allVals = mlData.concat(bhData);
        const minVal = Math.min.apply(null, allVals);
        const maxVal = Math.max.apply(null, allVals);
        const range = maxVal - minVal || 1;

        const W = 800;
        const H = 260;
        const padY = 18;

        function buildPoints(arr) {
            return arr.map(function (val, idx) {
                const x = (idx / Math.max(arr.length - 1, 1)) * W;
                const y = H - padY - ((val - minVal) / range) * (H - padY * 2);
                return x.toFixed(1) + "," + y.toFixed(1);
            }).join(" ");
        }

        const ns = "http://w3.org";

        // Horizontal grid lines
        for (let i = 1; i <= 3; i++) {
            const yPos = (H / 4) * i;
            const gridLine = document.createElementNS(ns, "line");
            gridLine.setAttribute("x1", 0);
            gridLine.setAttribute("x2", W);
            gridLine.setAttribute("y1", yPos);
            gridLine.setAttribute("y2", yPos);
            gridLine.setAttribute("stroke", "rgba(255,255,255,0.06)");
            gridLine.setAttribute("stroke-width", "1");
            svg.appendChild(gridLine);
        }

        // Buy & Hold dashed line
        const bhLine = document.createElementNS(ns, "polyline");
        bhLine.setAttribute("fill", "none");
        bhLine.setAttribute("stroke", "#64748B");
        bhLine.setAttribute("stroke-width", "2");
        bhLine.setAttribute("stroke-dasharray", "6,5");
        bhLine.setAttribute("points", buildPoints(bhData));
        svg.appendChild(bhLine);

        // Hindsight ML neon lime line
        const mlLine = document.createElementNS(ns, "polyline");
        mlLine.setAttribute("fill", "none");
        mlLine.setAttribute("stroke", "#D2FF00");
        mlLine.setAttribute("stroke-width", "2.8");
        mlLine.setAttribute("points", buildPoints(mlData));
        svg.appendChild(mlLine);

        // Hover readout
        svg.addEventListener("mousemove", function (e) {
            const rect = svg.getBoundingClientRect();
            const ratio = Math.min(Math.max((e.clientX - rect.left) / rect.width, 0), 1);
            const idx = Math.round(ratio * (mlData.length - 1));
            tooltip.style.display = "block";
            tooltip.textContent =
                dates[idx] +
                "  |  ML: " + currency + mlData[idx].toLocaleString() +
                "  |  B&H: " + currency + bhData[idx].toLocaleString();
        });

        svg.addEventListener("mouseleave", function () {
            tooltip.style.display = "none";
        });
    }
});
