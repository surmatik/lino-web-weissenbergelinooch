const axios = require('axios');

// Approximate coordinates for Weissenberge (Glarus)
const LAT = Number(process.env.WEATHER_LAT) || 46.983;
const LON = Number(process.env.WEATHER_LON) || 9.117;
const TIMEZONE = 'Europe/Zurich';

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
  }).format(new Date(iso));
}

/** Calendar date YYYY-MM-DD in Europe/Zurich. */
function calendarDate(iso) {
  if (!iso) return null;
  if (typeof iso === 'string' && /^\d{4}-\d{2}-\d{2}/.test(iso)) {
    return iso.slice(0, 10);
  }
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(iso));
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

async function getForecast(days = 6) {
  const url = 'https://api.open-meteo.com/v1/forecast';
  const response = await axios.get(url, {
    timeout: 8000,
    params: {
      latitude: LAT,
      longitude: LON,
      daily: 'weather_code,temperature_2m_max,temperature_2m_min',
      timezone: TIMEZONE,
      forecast_days: days,
    },
  });

  const daily = response.data?.daily;
  if (!daily?.time?.length) return [];

  return daily.time.map((day, index) => {
    const code = daily.weather_code[index];
    return {
      date: day,
      weekday: weekdayShort(day),
      code,
      label: WEATHER_LABELS[code] || 'Wetter',
      icon: iconForCode(code),
      high: Math.round(daily.temperature_2m_max[index]),
      low: Math.round(daily.temperature_2m_min[index]),
      isToday: index === 0,
    };
  });
}

async function getDetailedWeather(days = 7) {
  const url = 'https://api.open-meteo.com/v1/forecast';
  const response = await axios.get(url, {
    timeout: 8000,
    params: {
      latitude: LAT,
      longitude: LON,
      current:
        'temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,precipitation,wind_speed_10m,wind_direction_10m,wind_gusts_10m',
      hourly: 'temperature_2m,weather_code,precipitation_probability',
      daily:
        'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max,wind_direction_10m_dominant,sunrise,sunset,uv_index_max',
      timezone: TIMEZONE,
      forecast_days: days,
    },
  });

  const data = response.data || {};
  const currentRaw = data.current || {};
  const daily = data.daily || {};
  const hourly = data.hourly || {};
  const code = currentRaw.weather_code;
  const now = Date.now();

  const current = {
    temperature: roundOrNull(currentRaw.temperature_2m, 1),
    feelsLike: roundOrNull(currentRaw.apparent_temperature, 1),
    humidity: roundOrNull(currentRaw.relative_humidity_2m),
    precipitation: roundOrNull(currentRaw.precipitation, 1),
    windSpeed: roundOrNull(currentRaw.wind_speed_10m),
    windGusts: roundOrNull(currentRaw.wind_gusts_10m),
    windDirection: windDirectionLabel(currentRaw.wind_direction_10m),
    windDegrees: roundOrNull(currentRaw.wind_direction_10m),
    code,
    label: WEATHER_LABELS[code] || 'Wetter',
    icon: iconForCode(code),
    updatedAt: currentRaw.time ? formatClock(currentRaw.time) : null,
  };

  const hours = [];
  const hourlyByDay = new Map();
  const hourlyTimes = hourly.time || [];
  for (let index = 0; index < hourlyTimes.length; index += 1) {
    const iso = hourlyTimes[index];
    const stamp = new Date(iso).getTime();
    const dayKey = calendarDate(iso);
    const temperature = roundOrNull(hourly.temperature_2m[index]);
    if (dayKey) {
      if (!hourlyByDay.has(dayKey)) hourlyByDay.set(dayKey, []);
      hourlyByDay.get(dayKey).push({
        time: formatClock(iso),
        temperature,
      });
    }
    if (stamp < now - 60 * 60 * 1000) continue;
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

  const daysList = (daily.time || []).map((day, index) => {
    const dayCode = daily.weather_code[index];
    return {
      date: day,
      weekday: weekdayShort(day),
      weekdayLong: weekdayLong(day),
      code: dayCode,
      label: WEATHER_LABELS[dayCode] || 'Wetter',
      icon: iconForCode(dayCode),
      high: Math.round(daily.temperature_2m_max[index]),
      low: Math.round(daily.temperature_2m_min[index]),
      precipSum: roundOrNull(daily.precipitation_sum?.[index], 1),
      precipProb: roundOrNull(daily.precipitation_probability_max?.[index]),
      windMax: roundOrNull(daily.wind_speed_10m_max?.[index]),
      windDirection: windDirectionLabel(daily.wind_direction_10m_dominant?.[index]),
      sunrise: formatClock(daily.sunrise?.[index]),
      sunset: formatClock(daily.sunset?.[index]),
      uvIndex: roundOrNull(daily.uv_index_max?.[index], 1),
      isToday: index === 0,
      hourlyTemps: hourlyByDay.get(day) || [],
    };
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

module.exports = {
  getForecast,
  getDetailedWeather,
  TIMEZONE,
  LAT,
  LON,
};
