const mysql = require('mysql2/promise');
require('dotenv').config();

const pool = mysql.createPool({
  host: process.env.DB_HOST || 'localhost',
  user: process.env.DB_USER || 'dateuser',
  password: process.env.DB_PASSWORD || '1234',
  database: process.env.DB_NAME || 'subway_date_map',
  waitForConnections: true,
  connectionLimit: 10
});

module.exports = pool;
