let selectedCard;
let latestEarthquakes = [];
let latestTsunamiReports = [];
const earthquakeCards = new Map();

function createTextElement(tagName, className, text) {
    const element = document.createElement(tagName);
    if (className) element.className = className;
    element.textContent = text;
    return element;
}

function earthquakeEventKey(item) {
    return item?.earthquake?.time
        ? `time:${item.earthquake.time}`
        : `id:${item?.id ?? ""}`;
}

function earthquakeDetailScore(item) {
    const quake = item?.earthquake;
    const hypocenter = quake?.hypocenter;
    let score = Number(quake?.maxScale ?? 0);

    if (item?.issue?.type === "DetailScale") score += 100;
    if (hypocenter?.name) score += 30;
    if (Number(hypocenter?.magnitude) >= 0) score += 20;
    if (Array.isArray(item?.points)) score += Math.min(item.points.length, 20);

    return score;
}

// 同じ地震の震度速報と詳細情報を1件にまとめる。
function deduplicateEarthquakes(data) {
    if (!Array.isArray(data)) return [];

    const itemsByKey = new Map();
    const keys = [];

    data.forEach(item => {
        if (!item?.earthquake) return;

        const key = earthquakeEventKey(item);
        if (!itemsByKey.has(key)) {
            itemsByKey.set(key, item);
            keys.push(key);
            return;
        }

        if (earthquakeDetailScore(item) > earthquakeDetailScore(itemsByKey.get(key))) {
            itemsByKey.set(key, item);
        }
    });

    return keys.map(key => itemsByKey.get(key));
}

function activeTsunamiReport(reports) {
    if (!Array.isArray(reports) || reports.length === 0) return null;

    const latest = reports[0];
    if (latest?.cancelled || !Array.isArray(latest?.areas) || latest.areas.length === 0) {
        return null;
    }

    const issuedAt = parseApiDateTime(latest?.issue?.time ?? latest?.time);
    if (!issuedAt) return null;

    // 履歴上の古い未取消情報を現行警報として表示しない。
    const age = Date.now() - issuedAt.getTime();
    if (age < -10 * 60 * 1000 || age > 48 * 60 * 60 * 1000) return null;

    return latest;
}

function highestTsunamiGrade(areas) {
    const ranks = {
        Unknown: 0,
        Watch: 1,
        Warning: 2,
        MajorWarning: 3
    };

    return areas.reduce((highest, area) => {
        const grade = area?.grade ?? "Unknown";
        return (ranks[grade] ?? 0) > (ranks[highest] ?? 0) ? grade : highest;
    }, "Unknown");
}

function tsunamiStatusFromEarthquake(item) {
    const labels = {
        None: "心配なし",
        Checking: "調査中",
        NonEffective: "若干の海面変動",
        Watch: "津波注意報",
        Warning: "津波警報",
        Unknown: "不明"
    };

    return labels[item?.earthquake?.domesticTsunami] ?? "情報なし";
}

function createStatusMetric(label, value, modifier = "") {
    const metric = document.createElement("div");
    metric.className = `status-metric${modifier ? ` ${modifier}` : ""}`;
    metric.append(
        createTextElement("span", "status-metric-label", label),
        createTextElement("strong", "status-metric-value", value)
    );
    return metric;
}

function updateStatusBar(data = null, tsunamiReports = null, options = {}) {
    if (Array.isArray(data)) latestEarthquakes = data;
    if (Array.isArray(tsunamiReports)) latestTsunamiReports = tsunamiReports;

    const statusBar = document.getElementById("status-bar");
    const tsunami = activeTsunamiReport(latestTsunamiReports);
    const latestItem = latestEarthquakes[0];
    const latestQuake = latestItem?.earthquake;
    const tsunamiGrade = tsunami ? highestTsunamiGrade(tsunami.areas) : null;
    let tsunamiValue = tsunamiGrade
        ? tsunamiGradeToString(tsunamiGrade)
        : tsunamiStatusFromEarthquake(latestItem);
    let maxScaleValue = latestQuake
        ? scaleToString(latestQuake.maxScale)
        : "情報なし";
    let tsunamiModifier = "";
    let scaleModifier = "";

    if (options.loading && !latestQuake) {
        tsunamiValue = "確認中";
        maxScaleValue = "確認中";
    }

    if (options.earthquakeError && !latestQuake) {
        maxScaleValue = "取得できません";
    }

    if (options.tsunamiError && !tsunami && !latestQuake) {
        tsunamiValue = "取得できません";
    }

    if (tsunamiGrade === "Watch") {
        tsunamiModifier = "status-metric--warning";
    } else if (tsunamiGrade === "Warning" || tsunamiGrade === "MajorWarning") {
        tsunamiModifier = "status-metric--danger";
    }

    const maxScale = Number(latestQuake?.maxScale ?? 0);
    if (maxScale >= 45) {
        scaleModifier = "status-metric--danger";
    } else if (maxScale >= 30) {
        scaleModifier = "status-metric--warning";
    }

    statusBar.replaceChildren(
        createStatusMetric("津波", tsunamiValue, tsunamiModifier),
        createStatusMetric("最大震度", maxScaleValue, scaleModifier)
    );
    statusBar.className = `status${options.loading ? " status--loading" : ""}`;
    statusBar.setAttribute("aria-busy", String(Boolean(options.loading)));
}

function severityClass(scale) {
    if (scale >= 55) return "critical";
    if (scale >= 45) return "high";
    if (scale >= 40) return "mid";
    if (scale >= 30) return "warn";
    return "low";
}

function observedLocation(item) {
    if (!Array.isArray(item.points) || item.points.length === 0) {
        return "観測地点なし";
    }

    const point = item.points[0];
    return [point.pref, point.addr].filter(Boolean).join(" ") || "観測地点なし";
}

function selectCard(card) {
    selectedCard?.classList.remove("active");
    card.classList.add("active");
    selectedCard = card;
}

function createEarthquakeCard(item) {
    const quake = item.earthquake ?? {};
    const hypocenter = quake.hypocenter ?? {};
    const magnitude = Number(hypocenter.magnitude) >= 0
        ? hypocenter.magnitude
        : "不明";
    const depth = Number(hypocenter.depth) > 0
        ? `${hypocenter.depth} km`
        : "不明";
    const scale = scaleToString(quake.maxScale);
    const card = document.createElement("button");
    const header = document.createElement("span");
    const scaleBox = document.createElement("span");
    const row = document.createElement("span");
    const footer = document.createElement("span");

    card.type = "button";
    card.className = `earthquake-card ${severityClass(quake.maxScale)}`;
    card.setAttribute(
        "aria-label",
        `${hypocenter.name || "震源地不明"}、最大震度${scale}、マグニチュード${magnitude}`
    );

    header.className = "card-header";
    header.append(
        createTextElement("span", "card-title", hypocenter.name || "震源地不明")
    );

    scaleBox.className = "card-scale-box";
    scaleBox.append(
        createTextElement("span", "scale-label", "最大震度"),
        createTextElement("span", "scale-value", scale)
    );
    header.append(scaleBox);

    row.className = "card-row";
    row.append(
        createTextElement("span", "card-location", observedLocation(item)),
        createTextElement("span", "card-depth", `深さ ${depth}`)
    );

    footer.className = "card-footer";
    footer.append(
        createTextElement(
            "span",
            "card-time",
            formatTimeNoSeconds(quake.time ?? item.time)
        ),
        createTextElement("span", "card-mag", `M${magnitude}`)
    );

    card.append(header, row, footer);
    card.addEventListener("click", () => {
        const latitude = Number(hypocenter.latitude);
        const longitude = Number(hypocenter.longitude);

        if (Number.isFinite(latitude) && Number.isFinite(longitude)) {
            moveToLocation(latitude, longitude);
            highlightLocation(latitude, longitude);
        }

        selectCard(card);
    });

    if (item.id != null) {
        earthquakeCards.set(String(item.id), card);
    }
    return card;
}

function showListMessage(message) {
    const list = document.getElementById("earthquake-list");
    const paragraph = createTextElement("p", "list-message", message);
    list.replaceChildren(paragraph);
    document.getElementById("result-count").textContent = "0件";
}

function renderEarthquakeList(data) {
    const list = document.getElementById("earthquake-list");
    const fragment = document.createDocumentFragment();
    const visibleData = Array.isArray(data) ? data.slice(0, 20) : [];

    earthquakeCards.clear();
    selectedCard = undefined;

    if (visibleData.length === 0) {
        showListMessage("表示できる地震情報はありません");
        return;
    }

    visibleData.forEach(item => {
        fragment.append(createEarthquakeCard(item));
    });

    list.replaceChildren(fragment);
    document.getElementById("result-count").textContent = `${visibleData.length}件`;
}

function scrollToCard(id) {
    const card = earthquakeCards.get(String(id));
    if (!card) return;

    card.scrollIntoView({
        behavior: "smooth",
        block: "center",
        inline: "nearest"
    });
    selectCard(card);
}
