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

async function getTotalImagesCount() {
  const result = await pool.query('SELECT COUNT(*)::int AS count FROM webcam1');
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
  getLatestArchive,
  close,
};
