require('dotenv').config();

const { readFileSync } = require('node:fs');
const { Pool } = require('pg');

const legacyGalleryFiles = process.env.WEBCAM_GALLERY_INDEX
  ? JSON.parse(readFileSync(process.env.WEBCAM_GALLERY_INDEX, 'utf8'))
  : null;
const galleryFilter = "(filename LIKE 'raw/%' OR $1::text[] IS NULL OR filename = ANY($1))";

const dailyGallery = `
  WITH available AS (
    SELECT id, filename, timestamp,
      CASE
        WHEN filename LIKE 'raw/%'
          THEN (timestamp AT TIME ZONE 'UTC') AT TIME ZONE 'Europe/Zurich'
        ELSE timestamp
      END AS local_time
    FROM webcam1
    WHERE ${galleryFilter} AND timestamp IS NOT NULL
  ),
  daily AS (
    SELECT DISTINCT ON (local_time::date) filename, timestamp, local_time
    FROM available
    ORDER BY local_time::date DESC,
      abs(extract(epoch FROM local_time::time - time '12:00')),
      local_time, id
  )
`;

const pool = new Pool({
  user: process.env.DB_USER,
  host: process.env.DB_HOST,
  database: process.env.DB_NAME,
  password: process.env.DB_PASSWORD,
  port: Number(process.env.DB_PORT) || 5432,
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
});

pool.on('error', (error) => {
  console.error('Unerwarteter PostgreSQL-Pool-Fehler:', error.message);
});

async function getImagesPerPage(perPage, offset) {
  const result = await pool.query(
    `SELECT filename, timestamp
     FROM webcam1
     ORDER BY timestamp DESC
     LIMIT $1 OFFSET $2`,
    [perPage, offset]
  );
  return result.rows;
}

async function getGalleryImages(perPage, offset) {
  const result = await pool.query(
    `${dailyGallery}
     SELECT filename, timestamp FROM daily
     ORDER BY local_time DESC
     LIMIT $2 OFFSET $3`,
    [legacyGalleryFiles, perPage, offset]
  );
  return result.rows;
}

async function getTotalImagesCount() {
  const result = await pool.query(
    `${dailyGallery} SELECT COUNT(*)::int AS count FROM daily`,
    [legacyGalleryFiles]
  );
  return result.rows[0].count;
}

async function getLatestArchive() {
  const result = await pool.query(
    `SELECT filename, timestamp
     FROM webcam1
     ORDER BY timestamp DESC
     LIMIT 1`
  );
  return result.rows[0] || null;
}

async function close() {
  await pool.end();
}

module.exports = {
  getImagesPerPage,
  getTotalImagesCount,
  getGalleryImages,
  getLatestArchive,
  close,
};
