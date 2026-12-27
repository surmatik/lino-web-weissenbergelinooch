const http = require('http');
const https = require('https');
const db = require('../database/db');

const WEBCAM_BASE =
  process.env.WEBCAM_BASE_URL ||
  'https://weissenberge-data.srv-lino-02.surmatik.ch/webcam';

const WEBCAM_METADATA_BASE = process.env.WEBCAM_METADATA_BASE_URL || WEBCAM_BASE;

const TIMEZONE = 'Europe/Zurich';
const ROLLING_MAX = 48;
const CACHE_TTL_MS = 60_000;

let framesCache = { at: 0, frames: null, liveModified: null };

function clearFramesCache() {
  framesCache = { at: 0, frames: null, liveModified: null };
}

clearFramesCache();

function requestHead(url) {
  return new Promise((resolve) => {
    const client = url.startsWith('https') ? https : http;
    const req = client.request(url, { method: 'HEAD', timeout: 4000 }, (res) => {
      resolve({
        ok: res.statusCode >= 200 && res.statusCode < 400,
        lastModified: res.headers['last-modified'] || null,
      });
      res.resume();
    });
    req.on('timeout', () => {
      req.destroy();
      resolve({ ok: false, lastModified: null });
    });
    req.on('error', () => resolve({ ok: false, lastModified: null }));
    req.end();
  });
}

function parseModified(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function stripSeconds(value) {
  if (value == null || value === '') return '—';
  const match = String(value).match(/^(\d{1,2}):(\d{2})(?::\d{2})?/);
  if (!match) return String(value);
  return `${match[1].padStart(2, '0')}:${match[2]}`;
}

function formatInZurich(date) {
  if (!date) return { dateLabel: '—', timeLabel: '—', iso: null, hour: null, isNight: false };
  const dateLabel = new Intl.DateTimeFormat('de-CH', {
    timeZone: TIMEZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date);
  const parts = new Intl.DateTimeFormat('de-CH', {
    timeZone: TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    second: undefined,
    hourCycle: 'h23',
  }).formatToParts(date);
  const hourPart = parts.find((part) => part.type === 'hour')?.value || '00';
  const minutePart = parts.find((part) => part.type === 'minute')?.value || '00';
  const timeLabel = stripSeconds(`${hourPart}:${minutePart}`);

  const hour = Number(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: TIMEZONE,
      hour: '2-digit',
      hour12: false,
    }).format(date)
  );
  const isNight = Number.isFinite(hour) && (hour < 6 || hour >= 20);
  return { dateLabel, timeLabel, iso: date.toISOString(), hour, isNight };
}

function minutesAgo(date) {
  if (!date) return null;
  return Math.max(0, Math.round((Date.now() - date.getTime()) / 60000));
}

async function getLiveMeta() {
  const url = `${WEBCAM_BASE}/webcam.jpg`;
  const head = await requestHead(`${WEBCAM_METADATA_BASE}/webcam.jpg`);
  const modified = parseModified(head.lastModified);
  return {
    url,
    modified,
    ...formatInZurich(modified),
    minutesAgo: minutesAgo(modified),
  };
}

async function getRollingFrames() {
  const now = Date.now();
  if (framesCache.frames && now - framesCache.at < CACHE_TTL_MS) {
    return framesCache.frames;
  }

  const live = await getLiveMeta();
  const recent = await db.getImagesPerPage(ROLLING_MAX, 0).catch((error) => {
    console.error('Webcam-Bildreihe fehlgeschlagen:', error.message);
    return [];
  });

  const frames = [
    {
      id: 'live',
      label: 'Live',
      filename: 'webcam.jpg',
      url: `${live.url}?t=${now}`,
      rawUrl: live.url,
      timestamp: live.iso,
      dateLabel: live.dateLabel,
      timeLabel: live.timeLabel,
      minutesAgo: live.minutesAgo,
      isLive: true,
      isNight: Boolean(live.isNight),
    },
  ];

  for (const item of recent) {
    if (!item.filename?.startsWith('raw/')) continue;
    const modified = new Date(item.timestamp);
    const fmt = formatInZurich(modified);
    if (fmt.dateLabel !== live.dateLabel || fmt.timeLabel === live.timeLabel) continue;

    frames.push({
      id: item.filename,
      label: fmt.timeLabel,
      filename: item.filename,
      url: imageUrl(item.filename, modified.getTime()),
      rawUrl: imageUrl(item.filename),
      timestamp: fmt.iso,
      dateLabel: fmt.dateLabel,
      timeLabel: fmt.timeLabel,
      minutesAgo: minutesAgo(modified),
      isLive: false,
      isNight: fmt.isNight,
      order: frames.length,
    });
  }

  framesCache = { at: now, frames, liveModified: live.modified };
  return frames;
}

function imageUrl(filename, cacheBust) {
  const base = `${WEBCAM_BASE}/${filename.split('/').map(encodeURIComponent).join('/')}`;
  return cacheBust ? `${base}?t=${cacheBust}` : base;
}

module.exports = {
  WEBCAM_BASE,
  TIMEZONE,
  getLiveMeta,
  getRollingFrames,
  imageUrl,
  formatInZurich,
  stripSeconds,
  minutesAgo,
};
