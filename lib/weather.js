const axios = require('axios');
const { readFile } = require('node:fs/promises');

// Reference point near the Weissenberge cable car's upper station.
const LAT = Number(process.env.WEATHER_LAT) || 46.964;
const LON = Number(process.env.WEATHER_LON) || 9.185;
const ELEVATION = Number(process.env.WEATHER_ELEVATION) || 1266;
const TIMEZONE = 'Europe/Zurich';
const WEATHER_URL = 'https://api.open-meteo.com/v1/forecast';
const CACHE_TTL = 5 * 60 * 1000;
const SENSOR_EXPORT_MAX_AGE = 15 * 60;
const SENSOR_READING_MAX_AGE = 3 * 60 * 60;
let cache;
let pending;

const WEATHER_LABELS = {
  0: 'Klar',
  1: 'Überwiegend klar',
  2: 'Teilweise bewölkt',
  3: 'Bewölkt',
  45: 'Nebel',
  48: 'Nebel',
  51: 'Nieselregen',
  53: 'Nieselregen',
  55: 'Nieselregen',
  61: 'Regen',
  63: 'Regen',
  65: 'Starkregen',
  71: 'Schnee',
  73: 'Schnee',
  75: 'Starker Schnee',
  77: 'Schneegriesel',
  80: 'Regenschauer',
  81: 'Regenschauer',
  82: 'Regenschauer',
  85: 'Schneeschauer',
  86: 'Schneeschauer',
  95: 'Gewitter',
  96: 'Gewitter',
  99: 'Gewitter',
};

const WIND_DIRS = ['N', 'NO', 'O', 'SO', 'S', 'SW', 'W', 'NW'];

function iconForCode(code) {
  if (code === 0 || code === 1) return 'sun';
  if (code === 2) return 'partly';
  if (code === 3) return 'cloud';
  if (code === 45 || code === 48) return 'fog';
  if ([71, 73, 75, 77, 85, 86].includes(code)) return 'snow';
  if ([95, 96, 99].includes(code)) return 'storm';
  return 'rain';
}

function weekdayShort(isoDate) {
  const date = new Date(`${isoDate}T12:00:00`);
  return new Intl.DateTimeFormat('de-CH', {
    timeZone: TIMEZONE,
    weekday: 'short',
  }).format(date);
}

function weekdayLong(isoDate) {
  const date = new Date(`${isoDate}T12:00:00`);
  return new Intl.DateTimeFormat('de-CH', {
    timeZone: TIMEZONE,
    weekday: 'long',
  }).format(date);
}

function formatClock(iso) {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('de-CH', {
    timeZone: TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso * 1000));
}

function calendarDate(timestamp) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: TIMEZONE }).format(new Date(timestamp * 1000));
}

function windDirectionLabel(degrees) {
  if (degrees === null || degrees === undefined || Number.isNaN(Number(degrees))) {
    return '—';
  }
  const index = Math.round(((Number(degrees) % 360) / 45)) % 8;
  return WIND_DIRS[index];
}

function roundOrNull(value, digits = 0) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return null;
  const factor = 10 ** digits;
  return Math.round(Number(value) * factor) / factor;
}

async function getOutdoorReadings() {
  const file = process.env.WEATHER_SENSOR_FILE;
  if (!file) return {};
  try {
    const data = JSON.parse(await readFile(file, 'utf8'));
    const now = Date.now() / 1000;
    function fresh(value, stamp, maxAge = SENSOR_READING_MAX_AGE) {
      return Number.isFinite(value) && Number.isFinite(stamp) && stamp <= now + 60 && now - stamp <= maxAge;
    }
    if (!fresh(data.exportedAt, data.exportedAt, SENSOR_EXPORT_MAX_AGE)) return {};
    const readings = {};
    if (fresh(data.temperature, data.observedAt)) {
      const validHumidity = fresh(data.humidity, data.humidityAt) && data.humidity >= 0 && data.humidity <= 100;
      readings.shade = {
        humidity: validHumidity ? data.humidity : null,
        temperature: roundOrNull(data.temperature, 1),
        source: 'Aussensensor im Schatten',
        updatedAt: formatClock(data.observedAt),
      };
    }
    if (fresh(data.sunTemperature, data.sunAt)) {
      readings.sun = {
        temperature: roundOrNull(data.sunTemperature, 1),
        updatedAt: formatClock(data.sunAt),
      };
    }
    return readings;
  } catch (error) {
    if (error.code !== 'ENOENT') console.error('Aussensensor konnte nicht gelesen werden:', error.message);
    return {};
  }
}

async function getOutdoorTemperature() {
  return (await getOutdoorReadings()).shade ?? null;
}

function localConditions(current, outdoor) {
  if (!outdoor) return current;
  const humidity = outdoor.humidity ?? current.humidity;
  const temperature = outdoor.temperature;
  let feelsLike = null;
  if ([temperature, humidity, current.windKmh].every(Number.isFinite)) {
    // Steadman apparent temperature in shade. Vapour pressure in hPa, wind in m/s.
    const vapourPressure = (humidity / 100) * 6.105 * Math.exp(17.27 * temperature / (237.7 + temperature));
    const wind = current.windKmh / 3.6;
    feelsLike = roundOrNull(temperature + 0.33 * vapourPressure - 0.70 * wind - 4, 1);
  }
  return { ...current, humidity, feelsLike };
}

async function loadWeather(days) {
  const params = {
    latitude: LAT,
    longitude: LON,
    elevation: ELEVATION,
    current:
      'temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,precipitation,wind_speed_10m,wind_direction_10m,wind_gusts_10m',
    hourly: 'temperature_2m,weather_code,precipitation_probability',
    daily:
      'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max,wind_direction_10m_dominant,sunrise,sunset',
    timezone: TIMEZONE,
    timeformat: 'unixtime',
    wind_speed_unit: 'kmh',
    forecast_days: days,
  };
  const response = await axios.get(WEATHER_URL, {
    timeout: 5000,
    params: { ...params, models: 'meteoswiss_icon_seamless' },
  });
  const { current: currentRaw = {}, daily = {}, hourly = {} } = response.data || {};
  if (!Number.isFinite(currentRaw.temperature_2m)) {
    throw new Error('Kein aktueller Temperaturwert verfügbar.');
  }
  const code = currentRaw.weather_code;
  const now = Date.now();

  const current = {
    temperature: roundOrNull(currentRaw.temperature_2m, 1),
    feelsLike: roundOrNull(currentRaw.apparent_temperature, 1),
    humidity: roundOrNull(currentRaw.relative_humidity_2m),
    precipitation: roundOrNull(currentRaw.precipitation, 1),
    windKmh: currentRaw.wind_speed_10m,
    windSpeed: roundOrNull(currentRaw.wind_speed_10m),
    windGusts: roundOrNull(currentRaw.wind_gusts_10m),
    windDirection: windDirectionLabel(currentRaw.wind_direction_10m),
    windDegrees: roundOrNull(currentRaw.wind_direction_10m),
    code,
    label: WEATHER_LABELS[code] || 'Wetter',
    icon: iconForCode(code),
    updatedAt: currentRaw.time ? formatClock(currentRaw.time) : null,
    source: 'MeteoSchweiz ICON',
  };

  const hours = [];
  const hourlyByDay = new Map();
  const hourlyTimes = hourly.time || [];
  for (let index = 0; index < hourlyTimes.length; index += 1) {
    const iso = hourlyTimes[index];
    const stamp = iso * 1000;
    const dayKey = calendarDate(iso);
    const temperature = roundOrNull(hourly.temperature_2m[index]);
    if (dayKey) {
      if (!hourlyByDay.has(dayKey)) hourlyByDay.set(dayKey, []);
      hourlyByDay.get(dayKey).push({
        time: formatClock(iso),
        temperature,
      });
    }
    if (stamp < now - 60 * 60 * 1000 || temperature === null) continue;
    if (hours.length >= 24) continue;
    const hourCode = hourly.weather_code[index];
    hours.push({
      time: formatClock(iso),
      temperature,
      precipProb: roundOrNull(hourly.precipitation_probability?.[index]),
      code: hourCode,
      icon: iconForCode(hourCode),
      isNow: hours.length === 0,
    });
  }

  const daysList = (daily.time || []).flatMap((timestamp, index) => {
    const high = roundOrNull(daily.temperature_2m_max?.[index]);
    const low = roundOrNull(daily.temperature_2m_min?.[index]);
    if (high === null || low === null) return [];
    const day = calendarDate(timestamp);
    const dayCode = daily.weather_code[index];
    return [{
      date: day,
      weekday: weekdayShort(day),
      weekdayLong: weekdayLong(day),
      code: dayCode,
      label: WEATHER_LABELS[dayCode] || 'Wetter',
      icon: iconForCode(dayCode),
      high,
      low,
      precipSum: roundOrNull(daily.precipitation_sum?.[index], 1),
      precipProb: roundOrNull(daily.precipitation_probability_max?.[index]),
      windMax: roundOrNull(daily.wind_speed_10m_max?.[index]),
      windDirection: windDirectionLabel(daily.wind_direction_10m_dominant?.[index]),
      sunrise: formatClock(daily.sunrise?.[index]),
      sunset: formatClock(daily.sunset?.[index]),
      isToday: index === 0,
      hourlyTemps: hourlyByDay.get(day) || [],
    }];
  });

  return {
    latitude: LAT,
    longitude: LON,
    timezone: TIMEZONE,
    current,
    hours,
    days: daysList,
  };
}

async function getDetailedWeather(days = 5) {
  if (cache && cache.days === days && Date.now() - cache.at < CACHE_TTL) return cache.weather;
  if (pending?.days === days) return pending.request;

  const request = loadWeather(days).then((weather) => {
    cache = { days, at: Date.now(), weather };
    return weather;
  });
  pending = { days, request };
  try {
    return await request;
  } finally {
    if (pending?.request === request) pending = null;
  }
}

module.exports = { getDetailedWeather, getOutdoorTemperature, getOutdoorReadings, localConditions };
