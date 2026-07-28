const AUTO_REFRESH_INTERVAL = 60_000;

let activeRequest;
let requestSequence = 0;
let lastSuccessfulUpdate;

function updateClock() {
    const current = formatDateTime(new Date());
    document.getElementById("current-date").textContent = current.date;
    document.getElementById("current-time").textContent = current.time;
}

function updateLastUpdateTime(date) {
    const updated = formatDateTime(date);
    document.getElementById("last-update-date").textContent = updated.date;
    document.getElementById("last-update-time").textContent = updated.time;
}

function setLoading(isLoading) {
    const button = document.getElementById("refresh-button");
    const list = document.getElementById("earthquake-list");

    button.disabled = isLoading;
    button.textContent = isLoading ? "更新中…" : "↻ 最新情報に更新";
    list.setAttribute("aria-busy", String(isLoading));
}

function setConnectionState(state) {
    const pill = document.getElementById("connection-status");
    const dot = document.createElement("span");
    const labels = {
        online: "オンライン",
        unstable: "接続不安定",
        offline: "オフライン"
    };

    pill.classList.toggle("is-offline", state !== "online");
    pill.replaceChildren(dot, document.createTextNode(labels[state] ?? labels.offline));
}

function cacheDisplayTime(cache) {
    return cache?.savedAt ? new Date(cache.savedAt) : null;
}

async function reloadEarthquake({ silent = false } = {}) {
    activeRequest?.abort();
    const controller = new AbortController();
    activeRequest = controller;

    const currentRequest = ++requestSequence;
    const cached = readHazardDataCache();
    setLoading(true);

    if (!silent) {
        updateStatusBar(null, null, { loading: true });
    }

    try {
        const [earthquakeResult, tsunamiResult] = await Promise.allSettled([
            fetchEarthquakeData(controller.signal),
            fetchTsunamiData(controller.signal)
        ]);

        if (currentRequest !== requestSequence || controller.signal.aborted) return;

        const earthquakeSucceeded = earthquakeResult.status === "fulfilled";
        const tsunamiSucceeded = tsunamiResult.status === "fulfilled";
        const freshEarthquakes = earthquakeSucceeded
            ? deduplicateEarthquakes(earthquakeResult.value)
            : null;
        const freshTsunami = tsunamiSucceeded ? tsunamiResult.value : null;
        const earthquakes = freshEarthquakes ?? cached?.earthquakes ?? null;
        const tsunamiReports = freshTsunami ?? cached?.tsunamiReports ?? null;
        const usingCachedEarthquakes = !earthquakeSucceeded && Array.isArray(earthquakes);

        if (earthquakeSucceeded || tsunamiSucceeded) {
            writeHazardDataCache(
                freshEarthquakes ?? cached?.earthquakes ?? [],
                freshTsunami ?? cached?.tsunamiReports ?? []
            );
        }

        updateStatusBar(earthquakes, tsunamiReports, {
            earthquakeError: !earthquakeSucceeded,
            tsunamiError: !tsunamiSucceeded,
            cachedAt: usingCachedEarthquakes ? cached.savedAt : undefined
        });

        if (Array.isArray(earthquakes)) {
            const visibleData = earthquakes.slice(0, DISPLAY_EARTHQUAKE_LIMIT);
            renderEarthquakeList(visibleData);
            addMarkers(visibleData);

            if (earthquakeSucceeded) {
                lastSuccessfulUpdate = new Date();
                updateLastUpdateTime(lastSuccessfulUpdate);
                document.getElementById("data-summary").textContent =
                    `最新の地震情報を${visibleData.length}件表示`;
                await notifyNewSignificantEarthquakes(earthquakes);
            } else {
                const savedAt = cacheDisplayTime(cached);
                if (savedAt) updateLastUpdateTime(savedAt);
                document.getElementById("data-summary").textContent =
                    `保存済みの地震情報を${visibleData.length}件表示`;
            }
        } else {
            showListMessage("地震情報を取得できませんでした");
            document.getElementById("data-summary").textContent =
                "情報を取得できませんでした";
        }

        if (earthquakeSucceeded && tsunamiSucceeded) {
            setConnectionState("online");
        } else {
            setConnectionState(navigator.onLine ? "unstable" : "offline");
        }
    } finally {
        if (currentRequest === requestSequence) {
            setLoading(false);
        }
    }
}

function refreshWhenVisible() {
    if (document.hidden) return;

    const elapsed = lastSuccessfulUpdate
        ? Date.now() - lastSuccessfulUpdate.getTime()
        : AUTO_REFRESH_INTERVAL;

    if (elapsed >= AUTO_REFRESH_INTERVAL) {
        reloadEarthquake({ silent: true });
    }
}

function handleOffline() {
    setConnectionState("offline");
    const cached = readHazardDataCache();

    if (cached) {
        updateStatusBar(cached.earthquakes, cached.tsunamiReports, {
            earthquakeError: true,
            tsunamiError: true,
            cachedAt: cached.savedAt
        });
    }
}

function registerOfflineSupport() {
    if ("serviceWorker" in navigator) {
        navigator.serviceWorker.register("sw.js").catch(() => {
            // 非対応環境でも通常のWebアプリとして動作を続ける。
        });
    }
}

updateClock();
setConnectionState(navigator.onLine ? "online" : "offline");
updateStatusBar(null, null, { loading: true });
window.setInterval(updateClock, 1000);
window.setInterval(refreshWhenVisible, AUTO_REFRESH_INTERVAL);

document.addEventListener("visibilitychange", refreshWhenVisible);
window.addEventListener("online", () => reloadEarthquake());
window.addEventListener("offline", handleOffline);
document
    .getElementById("refresh-button")
    .addEventListener("click", () => reloadEarthquake());

registerOfflineSupport();
reloadEarthquake({ silent: true });
