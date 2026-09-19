require('dotenv').config();

const { Pool } = require('pg');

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

async function getTotalImagesCount(date = null) {
  if (date) {
    const result = await pool.query(
      `SELECT COUNT(*)::int AS count
       FROM webcam1
       WHERE timestamp::date = $1::date`,
      [date]
    );
    return result.rows[0].count;
  }
  const result = await pool.query('SELECT COUNT(*)::int AS count FROM webcam1');
  return result.rows[0].count;
}

async function getImagesByDate(date, perPage, offset) {
  const result = await pool.query(
    `SELECT filename, timestamp
     FROM webcam1
     WHERE timestamp::date = $1::date
     ORDER BY timestamp DESC
     LIMIT $2 OFFSET $3`,
    [date, perPage, offset]
  );
  return result.rows;
}

async function getAvailableDates(limit = 365) {
  const result = await pool.query(
    `SELECT to_char(timestamp::date, 'YYYY-MM-DD') AS day,
            COUNT(*)::int AS count
     FROM webcam1
     GROUP BY timestamp::date
     ORDER BY timestamp::date DESC
     LIMIT $1`,
    [limit]
  );
  return result.rows;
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
  getImagesByDate,
  getAvailableDates,
  getLatestArchive,
  close,
};
