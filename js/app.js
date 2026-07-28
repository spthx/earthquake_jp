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
    button.textContent = isLoading ? "更新中…" : "最新情報に更新";
    list.setAttribute("aria-busy", String(isLoading));
}

async function reloadEarthquake({ silent = false } = {}) {
    activeRequest?.abort();
    activeRequest = new AbortController();

    const currentRequest = ++requestSequence;
    setLoading(true);

    if (!silent) {
        updateStatusBar(null, null, { loading: true });
    }

    try {
        const [earthquakeResult, tsunamiResult] = await Promise.allSettled([
            fetchEarthquakeData(activeRequest.signal),
            fetchTsunamiData(activeRequest.signal)
        ]);

        if (currentRequest !== requestSequence || activeRequest.signal.aborted) return;

        const earthquakeSucceeded = earthquakeResult.status === "fulfilled";
        const tsunamiSucceeded = tsunamiResult.status === "fulfilled";
        const tsunamiReports = tsunamiSucceeded ? tsunamiResult.value : null;

        if (earthquakeSucceeded) {
            const data = deduplicateEarthquakes(earthquakeResult.value);
            const visibleData = data.slice(0, 20);

            updateStatusBar(data, tsunamiReports, {
                tsunamiError: !tsunamiSucceeded
            });
            renderEarthquakeList(visibleData);
            addMarkers(visibleData);

            lastSuccessfulUpdate = new Date();
            updateLastUpdateTime(lastSuccessfulUpdate);
            document.getElementById("data-summary").textContent =
                `最新の地震情報を${visibleData.length}件表示`;
        } else {
            updateStatusBar(null, tsunamiReports, {
                earthquakeError: true,
                tsunamiError: !tsunamiSucceeded
            });

            if (!lastSuccessfulUpdate) {
                showListMessage("地震情報を取得できませんでした");
                document.getElementById("data-summary").textContent =
                    "情報を取得できませんでした";
            } else {
                document.getElementById("data-summary").textContent =
                    "前回取得した情報を表示";
            }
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

updateClock();
updateStatusBar(null, null, { loading: true });
window.setInterval(updateClock, 1000);
window.setInterval(refreshWhenVisible, AUTO_REFRESH_INTERVAL);

document.addEventListener("visibilitychange", refreshWhenVisible);
window.addEventListener("online", () => reloadEarthquake());
document
    .getElementById("refresh-button")
    .addEventListener("click", () => reloadEarthquake());

reloadEarthquake({ silent: true });
