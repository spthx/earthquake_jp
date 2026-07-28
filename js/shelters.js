// 国土地理院の指定緊急避難場所GeoJSONはズーム10固定で配信される。
const SHELTER_TILE_ZOOM = 10;
const SHELTER_TILE_RADIUS = 1;
const SHELTER_TILE_SOURCES = [
    { id: "skhb04", label: "地震" },
    { id: "skhb05", label: "津波" }
];

let shelterLayer;
let userLocationMarker;

function longitudeToTileX(longitude, zoom) {
    const size = 2 ** zoom;
    return Math.floor(((longitude + 180) / 360) * size);
}

function latitudeToTileY(latitude, zoom) {
    const size = 2 ** zoom;
    const radians = (latitude * Math.PI) / 180;
    return Math.floor(
        ((1 - Math.asinh(Math.tan(radians)) / Math.PI) / 2) * size
    );
}

function distanceInKilometers(fromLatitude, fromLongitude, toLatitude, toLongitude) {
    const earthRadius = 6371;
    const toRadians = value => (value * Math.PI) / 180;
    const latitudeDelta = toRadians(toLatitude - fromLatitude);
    const longitudeDelta = toRadians(toLongitude - fromLongitude);
    const startLatitude = toRadians(fromLatitude);
    const endLatitude = toRadians(toLatitude);
    const a =
        Math.sin(latitudeDelta / 2) ** 2 +
        Math.cos(startLatitude) *
            Math.cos(endLatitude) *
            Math.sin(longitudeDelta / 2) ** 2;

    return earthRadius * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function shelterTileUrls(latitude, longitude) {
    const centerX = longitudeToTileX(longitude, SHELTER_TILE_ZOOM);
    const centerY = latitudeToTileY(latitude, SHELTER_TILE_ZOOM);
    const urls = [];

    SHELTER_TILE_SOURCES.forEach(source => {
        for (let x = centerX - SHELTER_TILE_RADIUS; x <= centerX + SHELTER_TILE_RADIUS; x += 1) {
            for (let y = centerY - SHELTER_TILE_RADIUS; y <= centerY + SHELTER_TILE_RADIUS; y += 1) {
                urls.push({
                    source,
                    url: `https://cyberjapandata.gsi.go.jp/xyz/${source.id}/${SHELTER_TILE_ZOOM}/${x}/${y}.geojson`
                });
            }
        }
    });

    return urls;
}

async function fetchShelterTile(tile) {
    try {
        const response = await fetch(tile.url);
        if (!response.ok) return [];

        const data = await response.json();
        if (!Array.isArray(data?.features)) return [];

        return data.features.map(feature => ({
            feature,
            hazard: tile.source.label
        }));
    } catch {
        return [];
    }
}

function normalizeShelters(tileResults, latitude, longitude) {
    const sheltersByKey = new Map();

    tileResults.flat().forEach(({ feature, hazard }) => {
        const coordinates = feature?.geometry?.coordinates;
        const shelterLongitude = Number(coordinates?.[0]);
        const shelterLatitude = Number(coordinates?.[1]);
        const properties = feature?.properties ?? {};
        const name = String(properties.name ?? "").trim();

        if (
            !name ||
            !Number.isFinite(shelterLatitude) ||
            !Number.isFinite(shelterLongitude)
        ) {
            return;
        }

        const key = `${name}|${shelterLatitude.toFixed(6)}|${shelterLongitude.toFixed(6)}`;
        const existing = sheltersByKey.get(key);

        if (existing) {
            existing.hazards.add(hazard);
            return;
        }

        sheltersByKey.set(key, {
            name,
            address: String(properties.address ?? "").trim(),
            remarks: String(properties.remarks ?? "").trim(),
            latitude: shelterLatitude,
            longitude: shelterLongitude,
            hazards: new Set([hazard]),
            distance: distanceInKilometers(
                latitude,
                longitude,
                shelterLatitude,
                shelterLongitude
            )
        });
    });

    return [...sheltersByKey.values()]
        .sort((left, right) => left.distance - right.distance)
        .slice(0, 8);
}

function formatShelterDistance(distance) {
    return distance < 1
        ? `${Math.max(10, Math.round(distance * 1000 / 10) * 10)} m`
        : `${distance.toFixed(1)} km`;
}

function createShelterPopup(shelter) {
    const wrapper = document.createElement("div");
    const title = document.createElement("strong");
    const address = document.createElement("span");
    const meta = document.createElement("span");

    wrapper.className = "popup-content shelter-popup";
    title.textContent = shelter.name;
    address.textContent = shelter.address || "住所情報なし";
    meta.textContent =
        `${[...shelter.hazards].join("・")}対応 / ${formatShelterDistance(shelter.distance)}`;
    wrapper.append(title, address, meta);
    return wrapper;
}

function renderShelters(shelters, latitude, longitude) {
    const results = document.getElementById("shelter-results");
    const list = document.getElementById("shelter-list");
    const count = document.getElementById("shelter-count");
    const fragment = document.createDocumentFragment();

    results.hidden = false;
    results.open = false;
    count.textContent = `${shelters.length}件`;

    if (shelters.length === 0) {
        list.replaceChildren(
            createTextElement(
                "p",
                "list-message",
                "周辺の指定緊急避難場所を取得できませんでした。自治体の案内も確認してください。"
            )
        );
        return;
    }

    shelters.forEach((shelter, index) => {
        const button = document.createElement("button");
        const number = createTextElement("span", "shelter-number", String(index + 1));
        const body = document.createElement("span");
        const title = createTextElement("strong", "", shelter.name);
        const address = createTextElement(
            "small",
            "",
            shelter.address || "住所情報なし"
        );
        const tags = document.createElement("span");

        button.type = "button";
        button.className = "shelter-item";
        body.className = "shelter-body";
        tags.className = "shelter-tags";

        [...shelter.hazards].forEach(hazard => {
            tags.append(createTextElement("span", "", `${hazard}対応`));
        });
        tags.append(createTextElement("span", "shelter-distance", formatShelterDistance(shelter.distance)));
        body.append(title, address, tags);
        button.append(number, body);
        button.addEventListener("click", () => {
            moveToLocation(shelter.latitude, shelter.longitude, 16);
        });
        fragment.append(button);
    });

    list.replaceChildren(fragment);

    if (!map || typeof L === "undefined") return;

    if (!shelterLayer) shelterLayer = L.layerGroup().addTo(map);
    shelterLayer.clearLayers();

    if (userLocationMarker) map.removeLayer(userLocationMarker);
    userLocationMarker = L.circleMarker([latitude, longitude], {
        radius: 8,
        color: "#ffffff",
        fillColor: "#1598ff",
        fillOpacity: 1,
        weight: 3
    }).addTo(map).bindPopup("現在地（端末の測位）");

    shelters.forEach(shelter => {
        L.marker([shelter.latitude, shelter.longitude], {
            icon: L.divIcon({
                className: "",
                html: '<span class="shelter-marker" aria-hidden="true">避</span>',
                iconSize: [30, 30],
                iconAnchor: [15, 15],
                popupAnchor: [0, -17]
            })
        })
            .addTo(shelterLayer)
            .bindPopup(createShelterPopup(shelter));
    });

    map.setView([latitude, longitude], 14);
}

function showLocationStatus(message, state = "") {
    const status = document.getElementById("location-status");

    status.hidden = false;
    status.textContent = message;
    status.classList.toggle("is-error", state === "error");
    status.classList.toggle("is-success", state === "success");
}

async function loadNearbyShelters(position) {
    const button = document.getElementById("locate-button");
    const latitude = Number(position.coords.latitude);
    const longitude = Number(position.coords.longitude);

    button.disabled = true;
    button.textContent = "避難場所を検索中…";
    showLocationStatus("国土地理院の指定緊急避難場所データを確認しています。");

    try {
        const tileResults = await Promise.all(
            shelterTileUrls(latitude, longitude).map(fetchShelterTile)
        );
        const shelters = normalizeShelters(tileResults, latitude, longitude);

        renderShelters(shelters, latitude, longitude);
        showLocationStatus(
            "現在地は保存していません。避難場所の一覧は下の見出しから開けます。",
            "success"
        );
    } finally {
        button.disabled = false;
        button.textContent = "現在地と避難場所";
    }
}

function handleGeolocationError(error) {
    const messages = {
        1: "位置情報の利用が許可されていません。端末の設定をご確認ください。",
        2: "現在地を取得できませんでした。電波状況を確認して再度お試しください。",
        3: "現在地の取得がタイムアウトしました。もう一度お試しください。"
    };

    showLocationStatus(
        messages[error?.code] ?? "現在地を取得できませんでした。",
        "error"
    );
}

function requestNearbyShelters() {
    if (!navigator.geolocation) {
        showLocationStatus(
            "このブラウザでは位置情報を利用できません。",
            "error"
        );
        return;
    }

    showLocationStatus("現在地を確認しています…");
    navigator.geolocation.getCurrentPosition(
        loadNearbyShelters,
        handleGeolocationError,
        {
            enableHighAccuracy: true,
            timeout: 10_000,
            maximumAge: 5 * 60_000
        }
    );
}

document
    .getElementById("locate-button")
    .addEventListener("click", requestNearbyShelters);
