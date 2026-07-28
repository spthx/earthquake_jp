const DISPLAY_EARTHQUAKE_LIMIT = 50;

function formatDateTime(date) {
    const yyyy = date.getFullYear();
    const mm = String(date.getMonth() + 1).padStart(2, "0");
    const dd = String(date.getDate()).padStart(2, "0");
    const hh = String(date.getHours()).padStart(2, "0");
    const mi = String(date.getMinutes()).padStart(2, "0");
    const ss = String(date.getSeconds()).padStart(2, "0");

    return {
        date: `${yyyy}/${mm}/${dd}`,
        time: `${hh}:${mi}:${ss}`
    };
}

function formatTimeNoSeconds(value) {
    if (typeof value !== "string") return "";

    const match = value.trim().match(
        /^(\d{4})\/(\d{1,2})\/(\d{1,2})[ T](\d{1,2}):(\d{2})/
    );

    if (!match) return value;

    const [, year, month, day, hour, minute] = match;
    return `${year}年${Number(month)}月${Number(day)}日 ${hour.padStart(2, "0")}:${minute}`;
}

// P2P地震情報の時刻は日本時間。閲覧端末のタイムゾーンに左右されず解析する。
function parseApiDateTime(value) {
    if (typeof value !== "string") return null;

    const match = value.trim().match(
        /^(\d{4})\/(\d{1,2})\/(\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/
    );

    if (!match) return null;

    const [, year, month, day, hour, minute, second = "0", millis = "0"] = match;

    return new Date(Date.UTC(
        Number(year),
        Number(month) - 1,
        Number(day),
        Number(hour) - 9,
        Number(minute),
        Number(second),
        Number(millis.padEnd(3, "0"))
    ));
}

function scaleToString(scale) {
    const labels = {
        10: "1",
        20: "2",
        30: "3",
        40: "4",
        45: "5弱",
        50: "5強",
        55: "6弱",
        60: "6強",
        70: "7"
    };

    return labels[scale] ?? "不明";
}

function tsunamiGradeToString(grade) {
    const labels = {
        MajorWarning: "大津波警報",
        Warning: "津波警報",
        Watch: "津波注意報",
        Unknown: "津波情報"
    };

    return labels[grade] ?? "津波情報";
}
