const express = require('express');
const path = require('node:path');
const db = require('./database/db');
const frames = require('./lib/frames');
const weather = require('./lib/weather');

const app = express();
const port = Number(process.env.PORT) || 3000;
const host = process.env.HOST || "::";
const imagesPerPage = 24;
const LOCATION = 'Weissenberge, GL';
const showLiveWeather = process.env.HIDE_LIVE_WEATHER !== '1';

app.use('/himmel', (req, res, next) => {
  res.set('X-Robots-Tag', 'noindex, nofollow');
  next();
});
app.get('/himmel', (req, res) => res.render('himmel'));
app.get('/himmel/relief.bin', (req, res) => {
  res.set({'Content-Encoding': 'gzip', 'Cache-Control': 'public, max-age=86400'});
  res.sendFile(path.join(__dirname, 'public/himmel/relief.bin'));
});

const calendarRequests = new Map();
app.get('/api/himmel/:day', async (req, res) => {
  const {day} = req.params;
  if (!/^20[0-9]{2}-[0-9]{2}-[0-9]{2}$/.test(day) || !Number.isFinite(Date.parse(day)) ||
      new Date(day).toISOString().slice(0, 10) !== day) return res.sendStatus(400);
  if (!calendarRequests.has(day)) {
    if (calendarRequests.size >= 6) return res.sendStatus(429);
    const request = fetch('http://127.0.0.1:13006/' + day, {signal: AbortSignal.timeout(18000)})
      .then(response => {
        if (!response.ok) throw Error('Calendar unavailable');
        return response.json();
      }).finally(() => calendarRequests.delete(day));
    calendarRequests.set(day, request);
  }
  try {
    const result = await calendarRequests.get(day);
    res.set('Cache-Control', 'public, max-age=3600').json(result);
  } catch {
    res.sendStatus(503);
  }
});

app.use(express.static('public'));
app.set('view engine', 'ejs');

function parsePage(value) {
  const page = Number.parseInt(value, 10);
  if (!Number.isFinite(page) || page < 1) return 1;
  return page;
}

function galleryLabel(image) {
  const legacy = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})\d{2}\.jpg$/i.exec(image.filename);
  if (legacy) {
    const [, year, month, day, hour, minute] = legacy;
    return { dateLabel: `${day}.${month}.${year}`, timeLabel: `${hour}:${minute}` };
  }
  return frames.formatInZurich(new Date(image.timestamp));
}

async function fetchWeather() {
  try {
    return await weather.getDetailedWeather();
  } catch (error) {
    console.error('Wetterabruf fehlgeschlagen:', error.message);
    return null;
  }
}

app.get('/', async (req, res) => {
  const liveMeta = frames.getLiveMeta();
  const [detail, outdoor, live, strip] = await Promise.all([
    showLiveWeather ? fetchWeather() : null,
    showLiveWeather ? weather.getOutdoorTemperature() : null,
    liveMeta,
    liveMeta.then(frames.getRollingFrames),
  ]);

  res.render('index', {
    location: LOCATION,
    timezone: frames.TIMEZONE,
    showLiveWeather,
    temperature: outdoor?.temperature ?? detail?.current.temperature ?? null,
    live,
    strip,
    forecast: detail?.days ?? [],
    cacheBust: Date.now(),
  });
});

app.get('/api/status', async (req, res) => {
  const liveMeta = frames.getLiveMeta();
  const [detail, outdoor, live, strip] = await Promise.all([
    fetchWeather(),
    weather.getOutdoorTemperature(),
    liveMeta,
    liveMeta.then(frames.getRollingFrames),
  ]);
  res.json({
    location: LOCATION,
    timezone: frames.TIMEZONE,
    temperature: outdoor?.temperature ?? detail?.current.temperature ?? null,
    temperatureSource: outdoor?.source ?? detail?.current.source ?? null,
    live,
    strip,
    fetchedAt: new Date().toISOString(),
  });
});

const atmosphere=require('./lib/atmosphere');
app.get('/api/atmosphaere', async (req,res)=>{
  const data=await atmosphere();
  res.set('Cache-Control','public, max-age=300');
  if(data)return res.json(data);
  res.status(503).json({error:'Wetterdaten fehlen'});
});

app.get('/api/schnee', (req, res) => {
  const directory = process.env.SKY_DATA_DIR || path.join(__dirname, 'sky-data');
  res.set('Cache-Control', 'public, max-age=300');
  res.sendFile(path.resolve(directory, 'snow.json'), error => {
    if (error && !res.headersSent) res.status(503).json({error:'Schneedaten fehlen'});
  });
});

app.get('/api/himmel', (req, res) => {
  const date = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Zurich' }).format(new Date());
  const directory = process.env.SKY_DATA_DIR || path.join(__dirname, 'sky-data');
  res.set('Cache-Control', 'no-cache');
  res.sendFile(path.resolve(directory, `${date}.json`), (error) => {
    if (error && !res.headersSent) res.status(503).json({ error: 'Tagesdaten fehlen' });
  });
});

app.get('/wetter', async (req, res) => {
  const [detail, { shade: outdoor, sun }] = await Promise.all([fetchWeather(), weather.getOutdoorReadings()]);

  if (!detail) {
    return res.status(502).render('wetter', {
      location: LOCATION,
      outdoor,
      sun,
      current: null,
      today: null,
      hours: [],
      days: [],
      error: 'Wetterdaten konnten gerade nicht geladen werden.',
    });
  }

  res.render('wetter', {
    location: LOCATION,
    outdoor,
    sun,
    current: weather.localConditions(detail.current, outdoor),
    today: detail.days[0] || null,
    hours: detail.hours,
    days: detail.days,
    error: null,
  });
});

app.get('/webcam', async (req, res) => {
  let page = parsePage(req.query.page);

  try {
    const totalImages = await db.getTotalImagesCount();
    const totalPages = Math.max(1, Math.ceil(totalImages / imagesPerPage) || 1);

    if (page > totalPages) page = totalPages;

    const offset = (page - 1) * imagesPerPage;
    const images = await db.getGalleryImages(imagesPerPage, offset);

    res.render('webcam', {
      images: images.map((image) => ({
        filename: image.filename,
        url: frames.imageUrl(image.filename),
        thumbnailUrl: frames.imageUrl(image.filename.startsWith('raw/')
          ? image.filename.replace(/^raw\//, 'thumbs/')
          : `thumbs/legacy/${image.filename}`),
        timestamp: image.timestamp,
        label: galleryLabel(image),
      })),
      page,
      totalPages,
      totalImages,
      imagesPerPage,
      prevPage: page > 1 ? page - 1 : null,
      nextPage: page < totalPages ? page + 1 : null,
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
      error: 'Die Galerie konnte gerade nicht geladen werden.',
    });
  }
});

app.use((req, res) => {
  res.status(404).send('Seite nicht gefunden.');
});

module.exports = app;

if (require.main === module) {
  const server = app.listen(port, host, () => {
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
}
