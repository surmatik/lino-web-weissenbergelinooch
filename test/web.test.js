const {test, before, after} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {once} = require('node:events');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'weissenberge-'));
Object.assign(process.env, {
  HIDE_LIVE_WEATHER: '1', SKY_DATA_DIR: tmp, WEATHER_SENSOR_FILE: path.join(tmp, 'sensor.json'),
  WEBCAM_GALLERY_INDEX: '', WEBCAM_BASE_URL: '/webcam-bilder'
});
const app = require('../app');
const db = require('../database/db');
const weather = require('../lib/weather');
const frames = require('../lib/frames');
let server;
const get = route => fetch('http://127.0.0.1:' + server.address().port + route);

before(async () => {
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
});

after(async () => {
  server.close();
  await db.close();
  fs.rmSync(tmp, {recursive: true, force: true});
});

test('Webcam und Status nutzen pro Aufruf dieselben Bildmetadaten', async t => {
  const meta = t.mock.method(frames, 'getLiveMeta', async () => ({
    url: '/webcam-bilder/webcam.jpg', ...frames.formatInZurich(new Date())
  }));
  t.mock.method(db, 'getImagesPerPage', async () => []);
  t.mock.method(weather, 'getDetailedWeather', async () => null);
  const home = await get('/');
  assert.equal(home.status, 200);
  assert.match(await home.text(), /webcam-bilder\/webcam.jpg/);
  const status = await (await get('/api/status')).json();
  assert.equal(status.timezone, 'Europe/Zurich');
  assert.equal(status.strip[0].isLive, true);
  assert.equal(meta.mock.callCount(), 2);
});

test('Galerie verwendet den Thumbnail-Pfad', async t => {
  t.mock.method(db, 'getTotalImagesCount', async () => 1);
  t.mock.method(db, 'getGalleryImages', async () => [
    {filename: 'raw/2026/05/02/120000.jpg', timestamp: new Date('2026-05-02T10:00:00Z')}
  ]);
  const r = await get('/webcam?page=50');
  assert.equal(r.status, 200);
  assert.match(await r.text(), /thumbs\/2026\/05\/02\/120000.jpg/);
});

test('3D-Ansicht, Relief und ungültiger Kalendertag', async () => {
  const page = await get('/himmel');
  assert.match(page.headers.get('x-robots-tag'), /noindex/);
  assert.match(await page.text(), /Tagesbahnen/);
  const relief = await get('/himmel/relief.bin');
  assert.equal(relief.headers.get('content-encoding'), 'gzip');
  assert.ok((await relief.arrayBuffer()).byteLength >= 641*4 + 641*641*3);
  assert.equal((await get('/api/himmel/2026-02-29')).status, 400);
});

test('Fehlende Tagesdateien liefern 503, gültige Dateien JSON', async () => {
  const day = new Intl.DateTimeFormat('sv-SE', {timeZone:'Europe/Zurich'}).format(new Date());
  for (const [route, name] of [['/api/himmel', day], ['/api/schnee', 'snow']]) {
    assert.equal((await get(route)).status, 503);
    fs.writeFileSync(path.join(tmp,name+'.json'), JSON.stringify({name}));
    assert.deepEqual(await (await get(route)).json(), {name});
  }
});

test('Frische Sensoren überschreiben die Wetterdaten, abgelaufene Exporte entfallen', async () => {
  const now = Date.now()/1000;
  const write = exportedAt => fs.writeFileSync(process.env.WEATHER_SENSOR_FILE,
    JSON.stringify({temperature: 3, observedAt: now, humidity: 80, humidityAt: now, exportedAt}));
  write(now);
  const shade = await weather.getOutdoorTemperature();
  assert.equal(shade.temperature, 3);
  assert.ok(Number.isFinite(weather.localConditions({windKmh: 10},shade).feelsLike));
  write(now-960);
  assert.equal(await weather.getOutdoorTemperature(), null);
});
