const express = require('express');
const axios = require('axios');
const db = require('./database/db');

const app = express();
const port = Number(process.env.PORT) || 3000;
const imagesPerPage = 9;
const HEATING_DATA_URL =
  process.env.HEATING_DATA_URL ||
  'https://weissenberge-data.srv-lino-02.surmatik.ch/heating-data/all_data.json';

app.use(express.static('public'));
app.set('view engine', 'ejs');

function parsePage(value) {
  const page = Number.parseInt(value, 10);
  if (!Number.isFinite(page) || page < 1) {
    return 1;
  }
  return page;
}

app.get('/', async (req, res) => {
  try {
    const response = await axios.get(HEATING_DATA_URL, { timeout: 8000 });
    const aussentemperatur = response.data?.AUSSENTEMPERATUR ?? '-';
    res.render('index', {
      aussentemperatur,
      cacheBust: Date.now(),
    });
  } catch (error) {
    console.error('Fehler beim Abrufen der Temperaturdaten:', error.message);
    res.render('index', {
      aussentemperatur: '-',
      cacheBust: Date.now(),
    });
  }
});

app.get('/webcam', async (req, res) => {
  let page = parsePage(req.query.page);

  try {
    const totalImages = await db.getTotalImagesCount();
    const totalPages = Math.max(1, Math.ceil(totalImages / imagesPerPage));

    if (page > totalPages) {
      page = totalPages;
    }

    const offset = (page - 1) * imagesPerPage;
    const images = await db.getImagesPerPage(imagesPerPage, offset);
    const hasPrevPage = page > 1;
    const hasNextPage = page < totalPages;

    res.render('webcam', {
      images,
      page,
      totalPages,
      totalImages,
      imagesPerPage,
      prevPage: hasPrevPage ? page - 1 : null,
      nextPage: hasNextPage ? page + 1 : null,
    });
  } catch (error) {
    console.error('Fehler beim Abrufen der Webcam-Bilder:', error.message);
    res.status(500).render('webcam', {
      images: [],
      page: 1,
      totalPages: 1,
      totalImages: 0,
      imagesPerPage,
      prevPage: null,
      nextPage: null,
      error: 'Die Webcam-Galerie konnte gerade nicht geladen werden.',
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
