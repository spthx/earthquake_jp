let map;
let markerLayer;
let highlightCircle;
let highlightAnimationFrame;
const earthquakeMarkers = new Map();

function initMap() {
    const mapElement = document.getElementById("map");

    if (typeof L === "undefined") {
        mapElement.classList.add("map-unavailable");
        mapElement.textContent =
            "地図を読み込めませんでした。下の地震一覧をご確認ください。";
        return;
    }

    map = L.map("map", { zoomControl: true }).setView([36.2, 138], 5);

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "&copy; OpenStreetMap contributors",
        maxZoom: 18
    }).addTo(map);

    markerLayer = L.layerGroup().addTo(map);
}

function markerColorClass(magnitude) {
    const value = Number(magnitude);

    if (!Number.isFinite(value) || value < 0) return "gray";
    if (value >= 7) return "purple";
    if (value >= 6) return "red";
    if (value >= 5) return "orange";
    if (value >= 4) return "yellow";
    return "green";
}

function createMarkerIcon(magnitude, displayNumber) {
    const color = markerColorClass(magnitude);
    const markerElement = document.createElement("span");

    markerElement.className = `quake-marker quake-marker--${color}`;
    markerElement.setAttribute("aria-hidden", "true");
    markerElement.textContent = String(displayNumber);

    return L.divIcon({
        className: "",
        html: markerElement,
        iconSize: [28, 28],
        iconAnchor: [14, 14],
        popupAnchor: [0, -16]
    });
}

function createPopupContent(earthquake, displayNumber) {
    const quake = earthquake.earthquake ?? {};
    const hypocenter = quake.hypocenter ?? {};
    const wrapper = document.createElement("div");
    const index = document.createElement("span");
    const title = document.createElement("strong");
    const magnitude = document.createElement("span");
    const scale = document.createElement("span");
    const depth = document.createElement("span");
    const time = document.createElement("span");

    wrapper.className = "popup-content";
    index.className = "popup-index";
    index.textContent = `地震カード #${String(displayNumber).padStart(2, "0")}`;
    title.textContent = hypocenter.name || "震源地不明";
    magnitude.textContent =
        `マグニチュード ${Number(hypocenter.magnitude) >= 0 ? hypocenter.magnitude : "不明"}`;
    scale.textContent = `最大震度 ${scaleToString(quake.maxScale)}`;
    depth.textContent =
        Number(hypocenter.depth) > 0
            ? `深さ ${hypocenter.depth} km`
            : "深さ 不明";
    time.textContent = formatTimeNoSeconds(quake.time);

    wrapper.append(index, title, magnitude, scale, depth, time);
    return wrapper;
}

function addMarkers(earthquakes) {
    if (!markerLayer || !Array.isArray(earthquakes)) return;

    markerLayer.clearLayers();
    earthquakeMarkers.clear();

    earthquakes.forEach((earthquake, index) => {
        const hypocenter = earthquake.earthquake?.hypocenter;
        const latitude = Number(hypocenter?.latitude);
        const longitude = Number(hypocenter?.longitude);
        const displayNumber = index + 1;

        if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return;

        const markerLabel =
            `地図番号${displayNumber} ${hypocenter?.name || "震源地不明"}`;
        const marker = L.marker([latitude, longitude], {
            icon: createMarkerIcon(hypocenter.magnitude, displayNumber),
            title: markerLabel,
            alt: markerLabel
        })
            .addTo(markerLayer)
            .bindPopup(createPopupContent(earthquake, displayNumber));

        if (earthquake.id != null) {
            earthquakeMarkers.set(String(earthquake.id), marker);
        }

        marker.on("click", () => {
            highlightLocation(latitude, longitude);
            scrollToCard(earthquake.id);
        });
    });
}

function preferredScrollBehavior() {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth";
}

function scrollToMapPanel() {
    const panel = document.querySelector(".map-panel");
    if (!panel) return;

    panel.scrollIntoView({
        behavior: preferredScrollBehavior(),
        block: "start",
        inline: "nearest"
    });

    window.setTimeout(() => map?.invalidateSize(), 350);
}

function focusEarthquakeOnMap(id, latitude, longitude) {
    moveToLocation(latitude, longitude);
    highlightLocation(latitude, longitude);
    earthquakeMarkers.get(String(id))?.openPopup();
    scrollToMapPanel();
}

function moveToLocation(latitude, longitude, zoom = 7) {
    if (!map) return;
    map.setView([latitude, longitude], zoom);
}

function clearHighlight() {
    if (highlightAnimationFrame) {
        cancelAnimationFrame(highlightAnimationFrame);
        highlightAnimationFrame = undefined;
    }

    if (highlightCircle && map) {
        map.removeLayer(highlightCircle);
        highlightCircle = undefined;
    }
}

function highlightLocation(latitude, longitude) {
    if (!map || typeof L === "undefined") return;

    clearHighlight();

    highlightCircle = L.circle([latitude, longitude], {
        radius: 5000,
        color: "#dc2626",
        fillColor: "#dc2626",
        fillOpacity: 0.3,
        opacity: 0.55,
        weight: 2
    }).addTo(map);

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        window.setTimeout(clearHighlight, 800);
        return;
    }

    const startedAt = performance.now();
    const duration = 950;

    function animate(now) {
        const progress = Math.min((now - startedAt) / duration, 1);
        const opacity = 1 - progress;

        if (!highlightCircle) return;

        highlightCircle.setRadius(5000 + 42000 * progress);
        highlightCircle.setStyle({
            fillOpacity: 0.3 * opacity,
            opacity: 0.55 * opacity
        });

        if (progress < 1) {
            highlightAnimationFrame = requestAnimationFrame(animate);
        } else {
            clearHighlight();
        }
    }

    highlightAnimationFrame = requestAnimationFrame(animate);
}

initMap();
