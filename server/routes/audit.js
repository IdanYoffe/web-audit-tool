/**
 * Audit API Routes
 *
 * POST /api/run-audit
 *   Accepts: { "url": "https://example.com" }
 *   Returns: Single audit result JSON
 *
 * POST /api/run-audit-multi
 *   Accepts: { "urls": ["https://a.com", "https://b.com"] }
 *   Returns: Array of audit results (one per URL, run in parallel)
 *
 * Validation:
 * - Each URL must be present, non-empty, and have http/https protocol
 * - Multi endpoint accepts 2-5 URLs
 */

const express = require('express');
const router = express.Router();
const { runAudit } = require('../services/pythonRunner');

/**
 * Validate a single URL string. Returns null if valid, or an error message.
 */
function validateUrl(url) {
  if (!url || typeof url !== 'string' || url.trim() === '') {
    return 'URL is required. Please provide a valid URL.';
  }
  try {
    const parsed = new URL(url.trim());
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      return 'Invalid protocol. Only HTTP and HTTPS URLs are supported.';
    }
  } catch {
    return 'Invalid URL format. Please include the protocol (e.g., https://example.com).';
  }
  return null;
}

// --- Single URL audit ---
router.post('/run-audit', async (req, res) => {
  const { url } = req.body;

  const validationError = validateUrl(url);
  if (validationError) {
    return res.status(400).json({ success: false, error: validationError });
  }

  try {
    const result = await runAudit(url.trim());
    return res.json(result);
  } catch (err) {
    return res.status(500).json({
      success: false,
      error: err.message || 'An unexpected error occurred while running the audit.'
    });
  }
});

// --- Multi URL audit (parallel) ---
router.post('/run-audit-multi', async (req, res) => {
  const { urls } = req.body;

  // Validate the urls array
  if (!Array.isArray(urls) || urls.length < 2) {
    return res.status(400).json({
      success: false,
      error: 'Please provide at least 2 URLs for comparison.'
    });
  }

  if (urls.length > 5) {
    return res.status(400).json({
      success: false,
      error: 'Maximum 5 URLs can be compared at once.'
    });
  }

  // Validate each URL individually
  for (let i = 0; i < urls.length; i++) {
    const err = validateUrl(urls[i]);
    if (err) {
      return res.status(400).json({
        success: false,
        error: `URL #${i + 1}: ${err}`
      });
    }
  }

  // Run all audits in parallel using Promise.allSettled so that
  // one failing audit doesn't block the others from returning.
  const promises = urls.map(url => runAudit(url.trim()));
  const settled = await Promise.allSettled(promises);

  const results = settled.map((outcome, i) => {
    if (outcome.status === 'fulfilled') {
      return outcome.value;
    }
    // If a single audit failed, return an error result for that URL
    return {
      success: false,
      url: urls[i].trim(),
      error: outcome.reason?.message || 'Audit failed for this URL.'
    };
  });

  return res.json({ success: true, results });
});

module.exports = router;
