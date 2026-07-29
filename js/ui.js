let selectedCard;
let latestEarthquakes = [];
let latestTsunamiReports = [];
const earthquakeCards = new Map();
const SIGNIFICANT_ALERTS_KEY = "quakeWatch.significantAlerts";
const SIGNIFICANT_ALERTS_SCHEMA_VERSION = 1;
const HALF_DAY_MS = 12 * 60 * 60 * 1000;
const FULL_DAY_MS = 24 * 60 * 60 * 1000;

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

function significantAlertRetention(maxScale) {
    return Number(maxScale) >= 55 ? FULL_DAY_MS : HALF_DAY_MS;
}

function toSignificantAlert(item) {
    const quake = item?.earthquake;
    const hypocenter = quake?.hypocenter ?? {};
    const maxScale = Number(quake?.maxScale ?? 0);
    const occurredAt = parseApiDateTime(quake?.time);

    if (maxScale < 45 || !occurredAt) return null;

    const strongestPoints = Array.isArray(item.points)
        ? item.points
            .filter(point => Number(point?.scale ?? 0) >= 45)
            .slice(0, 8)
            .map(point => [point?.pref, point?.addr].filter(Boolean).join(" "))
            .filter(Boolean)
        : [];

    return {
        key: earthquakeEventKey(item),
        occurredAt: quake.time,
        occurredAtMs: occurredAt.getTime(),
        maxScale,
        place: String(hypocenter.name || "震源地不明"),
        magnitude: Number(hypocenter.magnitude) >= 0
            ? String(hypocenter.magnitude)
            : "不明",
        depth: Number(hypocenter.depth) > 0
            ? `${hypocenter.depth} km`
            : "不明",
        areas: [...new Set(strongestPoints)]
    };
}

function validStoredAlert(alert) {
    return Boolean(
        alert &&
        typeof alert.key === "string" &&
        typeof alert.occurredAt === "string" &&
        Number.isFinite(alert.occurredAtMs) &&
        Number.isFinite(alert.maxScale) &&
        alert.maxScale >= 45 &&
        typeof alert.place === "string" &&
        Array.isArray(alert.areas)
    );
}

function readSignificantAlerts() {
    try {
        const stored = JSON.parse(localStorage.getItem(SIGNIFICANT_ALERTS_KEY));
        if (
            stored?.schemaVersion !== SIGNIFICANT_ALERTS_SCHEMA_VERSION ||
            !Array.isArray(stored.alerts)
        ) {
            return [];
        }
        return stored.alerts.filter(validStoredAlert);
    } catch {
        return [];
    }
}

function writeSignificantAlerts(alerts) {
    try {
        localStorage.setItem(
            SIGNIFICANT_ALERTS_KEY,
            JSON.stringify({
                schemaVersion: SIGNIFICANT_ALERTS_SCHEMA_VERSION,
                alerts: alerts.slice(0, 20)
            })
        );
    } catch {
        // ストレージ制限時も現在取得した警告は表示する。
    }
}

function activeSignificantAlerts(data) {
    const now = Date.now();
    const alertsByKey = new Map(
        readSignificantAlerts().map(alert => [alert.key, alert])
    );

    if (Array.isArray(data)) {
        deduplicateEarthquakes(data).forEach(item => {
            const alert = toSignificantAlert(item);
            if (alert) alertsByKey.set(alert.key, alert);
        });
    }

    const active = [...alertsByKey.values()]
        .filter(alert => {
            const age = now - alert.occurredAtMs;
            return age >= -10 * 60_000 &&
                age <= significantAlertRetention(alert.maxScale);
        })
        .sort((left, right) =>
            right.maxScale - left.maxScale ||
            right.occurredAtMs - left.occurredAtMs
        );

    writeSignificantAlerts(active);
    return active;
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

function retentionText(alert) {
    const expiresAt =
        alert.occurredAtMs + significantAlertRetention(alert.maxScale);
    const remainingMinutes = Math.max(
        0,
        Math.ceil((expiresAt - Date.now()) / 60_000)
    );
    const hours = Math.floor(remainingMinutes / 60);
    const minutes = remainingMinutes % 60;
    const duration = alert.maxScale >= 55 ? "24時間" : "12時間";
    const remaining = hours > 0 ? `残り約${hours}時間` : `残り約${minutes}分`;

    return `${duration}継続表示・${remaining}`;
}

function officialLink(text, href) {
    const link = createTextElement("a", "status-link", text);
    link.href = href;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    return link;
}

function appendEarthquakeAlert(container, alert) {
    const article = document.createElement("article");
    const overview = document.createElement("div");
    const details = document.createElement("details");
    const detailsSummary = createTextElement(
        "summary",
        "",
        "観測地点・安全行動を見る"
    );
    const detailsBody = document.createElement("div");
    const title = createTextElement(
        "h2",
        "",
        `強い揺れに警戒｜最大震度${scaleToString(alert.maxScale)}`
    );
    const place = createTextElement("p", "alert-place", alert.place);
    const meta = createTextElement(
        "p",
        "alert-meta",
        `${formatTimeNoSeconds(alert.occurredAt)} / M${alert.magnitude} / 深さ ${alert.depth}`
    );
    const retention = createTextElement(
        "p",
        "alert-retention",
        retentionText(alert)
    );
    const action = createTextElement(
        "p",
        "alert-action",
        alert.maxScale >= 55
            ? "倒壊物・火災・土砂災害に警戒し、安全な場所を確保してください。海岸付近では津波情報も確認してください。"
            : "落下物や家具の転倒、余震に注意してください。避難が必要な場合は自治体の案内に従ってください。"
    );
    const links = document.createElement("div");

    article.className =
        `status-alert earthquake-alert scale-${alert.maxScale}`;
    overview.className = "alert-overview";
    details.className = "alert-details";
    detailsBody.className = "alert-details-body";
    links.className = "status-links";
    links.append(
        officialLink(
            "気象庁で詳細を確認",
            "https://www.jma.go.jp/bosai/map.html#contents=earthquake_map"
        )
    );
    overview.append(title, place, meta, retention);

    if (alert.areas.length > 0) {
        detailsBody.append(
            createTextElement(
                "p",
                "alert-areas",
                `震度5弱以上の観測地点：${alert.areas.join("、")}`
            )
        );
    }

    detailsBody.append(action, links);
    details.append(detailsSummary, detailsBody);
    article.append(overview, details);
    container.append(article);
}

function appendTsunamiAlert(container, report) {
    const grade = highestTsunamiGrade(report.areas);
    const article = document.createElement("article");
    const title = createTextElement(
        "h2",
        "",
        `${tsunamiGradeToString(grade)}が発表されています`
    );
    const affectedAreas = report.areas
        .filter(area => area?.name)
        .slice(0, 8)
        .map(area => area.name);
    const place = createTextElement(
        "p",
        "alert-place",
        affectedAreas.join("・") || "対象沿岸を確認してください"
    );
    const meta = createTextElement(
        "p",
        "alert-meta",
        `発表 ${formatTimeNoSeconds(report?.issue?.time ?? report?.time)}`
    );
    const action = createTextElement(
        "p",
        "alert-action",
        grade === "Watch"
            ? "海の中や海岸から離れてください。津波は繰り返し到達することがあります。"
            : "ただちに海岸や川沿いから離れ、より高い安全な場所へ避難してください。"
    );
    const links = document.createElement("div");

    article.className = `status-alert tsunami-${grade.toLowerCase()}`;
    links.className = "status-links";
    links.append(
        officialLink(
            "気象庁の津波情報",
            "https://www.jma.go.jp/bosai/map.html#contents=tsunami"
        )
    );
    article.append(title, place, meta, action, links);
    container.append(article);
}

function appendRelatedAlerts(container, alerts) {
    const details = document.createElement("details");
    const summary = createTextElement(
        "summary",
        "",
        `ほかの継続中の強い地震 ${alerts.length}件`
    );
    const list = document.createElement("div");

    details.className = "related-alerts";
    list.className = "related-alert-list";

    alerts.forEach(alert => {
        const row = document.createElement("div");
        const scale = createTextElement(
            "span",
            "compact-scale",
            `震度${scaleToString(alert.maxScale)}`
        );
        const copy = document.createElement("span");
        const place = createTextElement("strong", "", alert.place);
        const time = createTextElement(
            "span",
            "",
            formatTimeNoSeconds(alert.occurredAt)
        );
        const remaining = createTextElement(
            "span",
            "compact-remaining",
            retentionText(alert).split("・")[1]
        );

        row.className = "compact-alert";
        copy.className = "compact-copy";
        copy.append(place, time);
        row.append(scale, copy, remaining);
        list.append(row);
    });

    details.append(summary, list);
    container.append(details);
}

function updateStatusBar(data = null, tsunamiReports = null, options = {}) {
    if (Array.isArray(data)) latestEarthquakes = data;
    if (Array.isArray(tsunamiReports)) latestTsunamiReports = tsunamiReports;

    const statusBar = document.getElementById("status-bar");
    const fragment = document.createDocumentFragment();
    const tsunami = activeTsunamiReport(latestTsunamiReports);
    const alerts = activeSignificantAlerts(
        Array.isArray(data) ? data : undefined
    );

    if (tsunami) appendTsunamiAlert(fragment, tsunami);
    if (alerts.length > 0) {
        appendEarthquakeAlert(fragment, alerts[0]);
        if (alerts.length > 1) appendRelatedAlerts(fragment, alerts.slice(1));
    }

    if (!tsunami && alerts.length === 0) {
        const summary = createTextElement(
            "p",
            "status-summary",
            options.loading
                ? "最新の警報・強い地震を確認しています…"
                : "現在、継続表示中の震度5弱以上・津波警報はありません"
        );
        const safe = document.createElement("div");
        safe.className = "status--success";
        safe.append(summary);
        fragment.append(safe);
    }

    if (options.cachedAt) {
        fragment.append(
            createTextElement(
                "p",
                "status-note status-error",
                `通信できないため保存済み情報を表示中（保存 ${formatDateTime(new Date(options.cachedAt)).date} ${formatDateTime(new Date(options.cachedAt)).time}）`
            )
        );
    } else if (options.earthquakeError || options.tsunamiError) {
        fragment.append(
            createTextElement(
                "p",
                "status-note status-error",
                "一部の最新情報を取得できませんでした。表示時刻と公的情報を確認してください。"
            )
        );
    }

    statusBar.replaceChildren(fragment);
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

function createEarthquakeCard(item, displayNumber) {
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
    const titleGroup = document.createElement("span");
    const cardNumber = createTextElement(
        "span",
        "card-number",
        String(displayNumber).padStart(2, "0")
    );
    const scaleBox = document.createElement("span");
    const row = document.createElement("span");
    const footer = document.createElement("span");

    card.type = "button";
    card.className = `earthquake-card ${severityClass(quake.maxScale)}`;
    card.dataset.mapNumber = String(displayNumber);
    card.setAttribute(
        "aria-label",
        `地図番号${displayNumber}、${hypocenter.name || "震源地不明"}、最大震度${scale}、マグニチュード${magnitude}`
    );

    header.className = "card-header";
    titleGroup.className = "card-title-group";
    titleGroup.append(
        cardNumber,
        createTextElement("span", "card-title", hypocenter.name || "震源地不明")
    );
    header.append(titleGroup);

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
            focusEarthquakeOnMap(item.id, latitude, longitude);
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
    const visibleData = Array.isArray(data)
        ? data.slice(0, DISPLAY_EARTHQUAKE_LIMIT)
        : [];

    earthquakeCards.clear();
    selectedCard = undefined;

    if (visibleData.length === 0) {
        showListMessage("表示できる地震情報はありません");
        return;
    }

    visibleData.forEach((item, index) => {
        fragment.append(createEarthquakeCard(item, index + 1));
    });

    list.replaceChildren(fragment);
    document.getElementById("result-count").textContent = `${visibleData.length}件`;
}

function scrollToCard(id) {
    const card = earthquakeCards.get(String(id));
    if (!card) return;

    const list = document.getElementById("feed-scroll");
    const earthquakeList = document.getElementById("earthquake-list");
    const listRect = list.getBoundingClientRect();
    const cardRect = card.getBoundingClientRect();
    const centeredTop =
        list.scrollTop +
        cardRect.top -
        listRect.top -
        (list.clientHeight - cardRect.height) / 2;
    const earthquakeListBottom =
        list.scrollTop +
        earthquakeList.getBoundingClientRect().bottom -
        listRect.top;
    const maxCardScroll = Math.max(
        0,
        earthquakeListBottom - list.clientHeight
    );

    list.scrollTo({
        top: Math.min(Math.max(0, centeredTop), maxCardScroll),
        behavior: preferredScrollBehavior(),
    });
    selectCard(card);
}
