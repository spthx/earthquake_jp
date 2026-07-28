const NOTIFICATION_STORE_KEY = "quakeWatch.notifiedEvents";
const NOTIFICATION_STORE_SCHEMA_VERSION = 1;

function readNotificationState() {
    try {
        const stored = JSON.parse(localStorage.getItem(NOTIFICATION_STORE_KEY));
        if (
            stored?.schemaVersion !== NOTIFICATION_STORE_SCHEMA_VERSION ||
            !Array.isArray(stored.eventKeys)
        ) {
            return null;
        }
        return stored;
    } catch {
        return null;
    }
}

function writeNotificationState(eventKeys) {
    try {
        localStorage.setItem(
            NOTIFICATION_STORE_KEY,
            JSON.stringify({
                schemaVersion: NOTIFICATION_STORE_SCHEMA_VERSION,
                eventKeys: [...new Set(eventKeys)].slice(-100)
            })
        );
    } catch {
        // ストレージ制限時は通知機能だけを縮退させる。
    }
}

function updateNotificationControl() {
    const button = document.getElementById("notification-button");
    const status = document.getElementById("notification-status");

    if (!("Notification" in window)) {
        button.disabled = true;
        status.textContent = "このブラウザでは利用できません";
        return;
    }

    if (Notification.permission === "granted") {
        button.classList.add("is-enabled");
        status.textContent = "アプリを開いている間は有効";
    } else if (Notification.permission === "denied") {
        button.classList.remove("is-enabled");
        status.textContent = "端末の設定で通知を許可してください";
    } else {
        button.classList.remove("is-enabled");
        status.textContent = "タップして有効化";
    }
}

async function showAppNotification(title, options) {
    if (!("Notification" in window) || Notification.permission !== "granted") return;

    try {
        const registration = await navigator.serviceWorker?.ready;
        if (registration) {
            await registration.showNotification(title, options);
            return;
        }
    } catch {
        // Service Workerが使えない場合は通常通知へフォールバックする。
    }

    new Notification(title, options);
}

async function enableNotifications() {
    if (!("Notification" in window)) return;

    const permission = await Notification.requestPermission();
    updateNotificationControl();

    if (permission === "granted") {
        await showAppNotification("QUAKE WATCH", {
            body: "震度5弱以上の新しい地震をお知らせします。",
            icon: "assets/quake-mark.svg",
            tag: "quake-watch-enabled"
        });
    }
}

function significantNotificationItems(data) {
    const now = Date.now();
    return deduplicateEarthquakes(data).filter(item => {
        const occurredAt = parseApiDateTime(item?.earthquake?.time);
        const age = occurredAt ? now - occurredAt.getTime() : Infinity;
        return Number(item?.earthquake?.maxScale ?? 0) >= 45 &&
            age >= -10 * 60_000 &&
            age <= 24 * 60 * 60_000;
    });
}

async function notifyNewSignificantEarthquakes(data) {
    if (!Array.isArray(data)) return;

    const significant = significantNotificationItems(data);
    const currentKeys = significant.map(earthquakeEventKey);
    const stored = readNotificationState();

    if (!stored) {
        writeNotificationState(currentKeys);
        return;
    }

    const seen = new Set(stored.eventKeys);
    const unseen = significant.filter(item => !seen.has(earthquakeEventKey(item)));
    writeNotificationState([...stored.eventKeys, ...currentKeys]);

    if (!("Notification" in window) || Notification.permission !== "granted") return;

    for (const item of unseen.slice(0, 3)) {
        const quake = item.earthquake ?? {};
        const hypocenter = quake.hypocenter ?? {};
        await showAppNotification(
            `最大震度${scaleToString(quake.maxScale)} ${hypocenter.name || "震源地不明"}`,
            {
                body: `${formatTimeNoSeconds(quake.time)} / M${hypocenter.magnitude ?? "不明"}`,
                icon: "assets/quake-mark.svg",
                tag: `quake-${earthquakeEventKey(item)}`
            }
        );
    }
}

document
    .getElementById("notification-button")
    .addEventListener("click", enableNotifications);
updateNotificationControl();
