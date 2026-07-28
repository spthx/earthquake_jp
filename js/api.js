const EARTHQUAKE_API_URL =
    "https://api.p2pquake.net/v2/history?codes=551&limit=100";
const TSUNAMI_API_URL =
    "https://api.p2pquake.net/v2/history?codes=552&limit=20";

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
