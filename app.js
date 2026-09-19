const express = require('express');
const axios = require('axios');
const db = require('./database/db');
const frames = require('./lib/frames');
const weather = require('./lib/weather');

const app = express();
const port = Number(process.env.PORT) || 3000;
const imagesPerPage = 24;
const HEATING_DATA_URL =
  process.env.HEATING_DATA_URL ||
  'https://weissenberge-data.srv-lino-02.surmatik.ch/heating-data/all_data.json';
const LOCATION = 'Weissenberge, GL';

app.use(express.static('public'));
app.set('view engine', 'ejs');

function parsePage(value) {
  const page = Number.parseInt(value, 10);
  if (!Number.isFinite(page) || page < 1) return 1;
  return page;
}

function parseDate(value) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  return value;
}

async function fetchTemperature() {
  try {
    const response = await axios.get(HEATING_DATA_URL, { timeout: 8000 });
    const value = response.data?.AUSSENTEMPERATUR;
    return value === undefined || value === null ? null : value;
  } catch (error) {
    console.error('Temperaturabruf fehlgeschlagen:', error.message);
    return null;
  }
}

async function fetchForecast() {
  try {
    return await weather.getForecast(6);
  } catch (error) {
    console.error('Wettervorhersage fehlgeschlagen:', error.message);
    return [];
  }
}

app.get('/', async (req, res) => {
  const [temperature, live, strip, forecast] = await Promise.all([
    fetchTemperature(),
    frames.getLiveMeta(),
    frames.getRollingFrames(),
    fetchForecast(),
  ]);

  res.render('index', {
    location: LOCATION,
    timezone: frames.TIMEZONE,
    temperature,
    live,
    strip,
    forecast,
    webcamBase: frames.WEBCAM_BASE,
    cacheBust: Date.now(),
  });
});

app.get('/api/status', async (req, res) => {
  const [temperature, live, strip] = await Promise.all([
    fetchTemperature(),
    frames.getLiveMeta(),
    frames.getRollingFrames(),
  ]);
  res.json({
    location: LOCATION,
    timezone: frames.TIMEZONE,
    temperature,
    live,
    strip,
    fetchedAt: new Date().toISOString(),
  });
});

app.get('/wetter', async (req, res) => {
  const [stationTemp, detail] = await Promise.all([
    fetchTemperature(),
    (async () => {
      try {
        return await weather.getDetailedWeather(7);
      } catch (error) {
        console.error('Wetterdetail fehlgeschlagen:', error.message);
        return null;
      }
    })(),
  ]);

  if (!detail) {
    return res.status(502).render('wetter', {
      location: LOCATION,
      stationTemp,
      current: null,
      today: null,
      days: [],
      error: 'Wetterdaten konnten gerade nicht geladen werden.',
    });
  }

  res.render('wetter', {
    location: LOCATION,
    stationTemp,
    current: detail.current,
    today: detail.days[0] || null,
    days: detail.days,
    error: null,
  });
});

app.get('/webcam', async (req, res) => {
  let page = parsePage(req.query.page);
  const selectedDate = parseDate(req.query.date);

  try {
    const availableDates = await db.getAvailableDates();
    const totalImages = await db.getTotalImagesCount(selectedDate);
    const totalPages = Math.max(1, Math.ceil(totalImages / imagesPerPage) || 1);

    if (page > totalPages) page = totalPages;

    const offset = (page - 1) * imagesPerPage;
    const images = selectedDate
      ? await db.getImagesByDate(selectedDate, imagesPerPage, offset)
      : await db.getImagesPerPage(imagesPerPage, offset);

    res.render('webcam', {
      images: images.map((image) => ({
        filename: image.filename,
        url: frames.imageUrl(image.filename),
        timestamp: image.timestamp,
        label: frames.formatInZurich(new Date(image.timestamp)),
      })),
      page,
      totalPages,
      totalImages,
      imagesPerPage,
      prevPage: page > 1 ? page - 1 : null,
      nextPage: page < totalPages ? page + 1 : null,
      selectedDate,
      availableDates,
      webcamBase: frames.WEBCAM_BASE,
    });
  } catch (error) {
    console.error('Galeriefehler:', error.message);
    res.status(500).render('webcam', {
      images: [],
      page: 1,
      totalPages: 1,
      totalImages: 0,
      imagesPerPage,
      prevPage: null,
      nextPage: null,
      selectedDate: null,
      availableDates: [],
      webcamBase: frames.WEBCAM_BASE,
      error: 'Die Galerie konnte gerade nicht geladen werden.',
    });
  }
});

app.use((req, res) => {
  res.status(404).send('Seite nicht gefunden.');
});

const server = app.listen(port, () => {
  console.log(`Server läuft auf Port ${port}`);
});

async function shutdown(signal) {
  console.log(`${signal} empfangen, Server wird beendet…`);
  server.close(async () => {
    try {
      await db.close();
    } catch (error) {
      console.error('Fehler beim Schliessen der Datenbank:', error.message);
    }
    process.exit(0);
  });
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
