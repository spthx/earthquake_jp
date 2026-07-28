const EARTHQUAKE_API_URL =
    "https://api.p2pquake.net/v2/history?codes=551&limit=100";
const TSUNAMI_API_URL =
    "https://api.p2pquake.net/v2/history?codes=552&limit=20";
const HAZARD_CACHE_KEY = "quakeWatch.hazardData";
const HAZARD_CACHE_SCHEMA_VERSION = 1;

async function fetchJsonArray(url, signal) {
    const response = await fetch(url, {
        signal,
        cache: "no-store"
    });

    if (!response.ok) {
        throw new Error(`情報APIがHTTP ${response.status}を返しました`);
    }

    const data = await response.json();

    if (!Array.isArray(data)) {
        throw new TypeError("情報APIの応答形式が不正です");
    }

    return data.filter((item) => item && typeof item === "object");
}

async function fetchEarthquakeData(signal) {
    return fetchJsonArray(EARTHQUAKE_API_URL, signal);
}

async function fetchTsunamiData(signal) {
    return fetchJsonArray(TSUNAMI_API_URL, signal);
}

function readHazardDataCache() {
    try {
        const stored = JSON.parse(localStorage.getItem(HAZARD_CACHE_KEY));

        if (
            stored?.schemaVersion !== HAZARD_CACHE_SCHEMA_VERSION ||
            !Array.isArray(stored.earthquakes) ||
            !Array.isArray(stored.tsunamiReports) ||
            !Number.isFinite(stored.savedAt)
        ) {
            return null;
        }

        return stored;
    } catch {
        return null;
    }
}

function writeHazardDataCache(earthquakes, tsunamiReports) {
    if (!Array.isArray(earthquakes) || !Array.isArray(tsunamiReports)) return;

    const cache = {
        schemaVersion: HAZARD_CACHE_SCHEMA_VERSION,
        savedAt: Date.now(),
        earthquakes: earthquakes.slice(0, 100),
        tsunamiReports: tsunamiReports.slice(0, 20)
    };

    try {
        localStorage.setItem(HAZARD_CACHE_KEY, JSON.stringify(cache));
    } catch {
        // ストレージ制限時もオンライン表示は継続する。
    }
}
