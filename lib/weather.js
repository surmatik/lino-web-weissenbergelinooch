const axios = require('axios');

// Approximate coordinates for Weissenberge / Wölflihoschet (Glarus)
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

module.exports = {
  getForecast,
};
