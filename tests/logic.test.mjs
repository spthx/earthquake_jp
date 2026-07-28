import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

function apiTime(date) {
    const japan = new Date(date.getTime() + 9 * 60 * 60 * 1000);
    const parts = [
        japan.getUTCFullYear(),
        String(japan.getUTCMonth() + 1).padStart(2, "0"),
        String(japan.getUTCDate()).padStart(2, "0")
    ];
    const time = [
        String(japan.getUTCHours()).padStart(2, "0"),
        String(japan.getUTCMinutes()).padStart(2, "0"),
        String(japan.getUTCSeconds()).padStart(2, "0")
    ];
    return `${parts.join("/")} ${time.join(":")}`;
}

function quake(maxScale, ageMs, id) {
    return {
        id,
        earthquake: {
            time: apiTime(new Date(Date.now() - ageMs)),
            maxScale,
            hypocenter: {
                name: `テスト震源${id}`,
                magnitude: 6.1,
                depth: 10
            }
        },
        points: [{ pref: "テスト県", addr: "テスト市", scale: maxScale }]
    };
}

const store = new Map();
const uiContext = vm.createContext({
    console,
    localStorage: {
        getItem: key => store.get(key) ?? null,
        setItem: (key, value) => store.set(key, value)
    },
    document: {},
    window: {}
});

vm.runInContext(readFileSync("js/utils.js", "utf8"), uiContext);
vm.runInContext(readFileSync("js/api.js", "utf8"), uiContext);
vm.runInContext(readFileSync("js/ui.js", "utf8"), uiContext);
assert.equal(
    vm.runInContext("DISPLAY_EARTHQUAKE_LIMIT", uiContext),
    50,
    "直近の地震は最大50件表示する"
);

uiContext.cachedEarthquakes = [{ id: "cached-quake" }];
uiContext.cachedTsunami = [{ id: "cached-tsunami" }];
vm.runInContext(
    "writeHazardDataCache(cachedEarthquakes, cachedTsunami)",
    uiContext
);
let cachedResult = vm.runInContext("readHazardDataCache()", uiContext);
assert.equal(cachedResult.schemaVersion, 1, "オフラインキャッシュにschemaVersionを付ける");
assert.equal(cachedResult.earthquakes[0].id, "cached-quake");

store.set(
    "quakeWatch.hazardData",
    JSON.stringify({ schemaVersion: 999, earthquakes: [], tsunamiReports: [] })
);
cachedResult = vm.runInContext("readHazardDataCache()", uiContext);
assert.equal(cachedResult, null, "未知のキャッシュschemaVersionは安全に破棄する");

uiContext.input = [
    quake(45, 11 * 60 * 60 * 1000, "five-active"),
    quake(45, 13 * 60 * 60 * 1000, "five-expired"),
    quake(55, 23 * 60 * 60 * 1000, "six-active")
];
let result = vm.runInContext(
    "activeSignificantAlerts(input).map(alert => alert.place)",
    uiContext
);

assert.deepEqual(
    [...result],
    ["テスト震源six-active", "テスト震源five-active"],
    "震度5弱は12時間、震度6弱以上は24時間だけ継続する"
);

result = vm.runInContext(
    "activeSignificantAlerts([]).map(alert => alert.place)",
    uiContext
);
assert.deepEqual(
    [...result],
    ["テスト震源six-active", "テスト震源five-active"],
    "API履歴が空でも保存済みの有効な警告を復元する"
);

store.set(
    "quakeWatch.significantAlerts",
    JSON.stringify({ schemaVersion: 999, alerts: [{ key: "old" }] })
);
result = vm.runInContext("readSignificantAlerts()", uiContext);
assert.equal(result.length, 0, "未知のschemaVersionは安全に破棄する");

const shelterContext = vm.createContext({
    console,
    document: {
        getElementById: () => ({ addEventListener() {} })
    },
    navigator: {}
});
vm.runInContext(readFileSync("js/shelters.js", "utf8"), shelterContext);

shelterContext.latitude = 32.8031;
shelterContext.longitude = 130.7079;
const tileCount = vm.runInContext(
    "shelterTileUrls(latitude, longitude).length",
    shelterContext
);
assert.equal(tileCount, 18, "地震・津波それぞれ周辺3×3タイルを要求する");

const zeroDistance = vm.runInContext(
    "distanceInKilometers(latitude, longitude, latitude, longitude)",
    shelterContext
);
assert.equal(zeroDistance, 0, "距離計算の同一点は0km");

console.log("logic tests passed");
