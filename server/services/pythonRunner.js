/**
 * Python Runner Service
 *
 * Spawns the Playwright automation script as a child process and
 * collects its JSON output from stdout.
 *
 * Design decisions:
 * - Uses `spawn` (not `exec`) to avoid shell injection and buffer limits.
 * - The `-u` flag disables Python's output buffering so stdout data
 *   events fire immediately rather than being held until process exit.
 * - A 30-second timeout acts as a safety net above Playwright's own
 *   15-second page navigation timeout — if the Python process hangs
 *   for any reason, it gets killed and the promise rejects.
 * - The script path is resolved relative to __dirname so the server
 *   works regardless of the current working directory.
 */

const { spawn } = require('child_process');
const path = require('path');

// Path to the Python audit entry point, resolved from this file's location
const SCRIPT_PATH = path.join(__dirname, '..', '..', 'automation', 'run_audit.py');

// Maximum time (ms) to wait for the Python process before killing it
const TIMEOUT_MS = 30000;

/**
 * Runs the Playwright audit script against the given URL.
 *
 * @param {string} url - The target URL to audit
 * @returns {Promise<object>} Parsed JSON result from the Python script
 * @throws {Error} If Python is not found, the process crashes, output
 *                 cannot be parsed, or the timeout is exceeded
 */
function runAudit(url) {
  return new Promise((resolve, reject) => {
    // Spawn Python with unbuffered output (-u flag).
    // The URL is passed as a positional argument (not via shell),
    // which avoids command injection risks.
    const proc = spawn('python', ['-u', SCRIPT_PATH, url]);

    let stdout = '';
    let stderr = '';

    // Buffer all stdout data — the script prints a single JSON object
    proc.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });

    // Buffer stderr for error reporting if the process fails
    proc.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });

    // Safety timeout: kill the process if it runs too long
    const timer = setTimeout(() => {
      proc.kill();
      reject(new Error('Audit timed out. The target page may be unresponsive.'));
    }, TIMEOUT_MS);

    // Handle spawn errors (e.g., Python binary not found on PATH)
    proc.on('error', (err) => {
      clearTimeout(timer);
      if (err.code === 'ENOENT') {
        reject(new Error(
          'Python runtime not found. Ensure Python is installed and available on PATH.'
        ));
      } else {
        reject(new Error(`Failed to start audit process: ${err.message}`));
      }
    });

    // Process completed — parse the output
    proc.on('close', (code) => {
      clearTimeout(timer);

      // Non-zero exit code indicates an unexpected crash
      if (code !== 0) {
        const errorMsg = stderr.trim() || `Python process exited with code ${code}`;
        return reject(new Error(errorMsg));
      }

      // Parse the JSON output from stdout
      try {
        const result = JSON.parse(stdout);
        resolve(result);
      } catch {
        reject(new Error(
          'Failed to parse audit results. The automation script produced invalid output.'
        ));
      }
    });
  });
}

module.exports = { runAudit };
