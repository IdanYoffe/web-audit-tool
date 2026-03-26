/**
 * Express Server Entry Point
 *
 * Sets up the Express application with:
 * - JSON body parsing for incoming POST requests
 * - Static file serving from /public (serves the frontend UI and screenshot assets)
 * - API route mounting for the audit endpoint
 *
 * The server listens on port 3000 by default (configurable via PORT env var).
 */

const express = require('express');
const path = require('path');
const auditRouter = require('./routes/audit');

const app = express();
const PORT = process.env.PORT || 3000;

// Parse JSON request bodies (needed for the POST /api/run-audit endpoint)
app.use(express.json());

// Serve static files from /public — this makes index.html, CSS, JS, and
// screenshot assets accessible to the browser without explicit routes.
// A screenshot saved at public/assets/123.png is served at /assets/123.png.
app.use(express.static(path.join(__dirname, '..', 'public')));

// Mount the audit API routes under /api
app.use('/api', auditRouter);

app.listen(PORT, () => {
  console.log(`Audit server running at http://localhost:${PORT}`);
});
