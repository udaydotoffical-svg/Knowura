const { guard, json, readJson } = require('./_lib/_util');
const { requestLimit } = require('./_lib/_limits');

async function get(url) {
    const res = await fetch(url, { signal: AbortSignal.timeout(3500) });
    if (!res.ok) throw new Error();
    return res.json();
}

exports.handler = async event => {
    const early = guard(event);
    if (early) return early;
    const { body, error } = readJson(event, 1024);
    if (error) return error;
    if (typeof body.city !== 'string' || !body.city.trim() || body.city.length > 80) return json(400, {});
    try {
        const limited = await requestLimit(event, 'weather', 40, 600000, 'Try again later');
        if (limited) return limited;
        const data = await get('https://geocoding-api.open-meteo.com/v1/search?count=1&name=' + encodeURIComponent(body.city));
        const place = data.results?.[0];
        if (!place) return json(404, {});
        const params = new URLSearchParams({ latitude: place.latitude, longitude: place.longitude, current: 'weather_code,is_day' });
        const { current } = await get('https://api.open-meteo.com/v1/forecast?' + params);
        const code = current.weather_code;
        let sky = current.is_day ? 'sun' : 'night';
        if (code >= 51) sky = (code >= 71 && code <= 77) || code === 85 || code === 86 ? 'snow' : 'rain';
        else if (code >= 2) sky = 'cloud';
        return json(200, { sky, place: [place.name, place.country].filter(Boolean).join(', ') });
    } catch { return json(503, {}); }
};
