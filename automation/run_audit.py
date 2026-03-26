"""
Audit Runner — CLI entry point for the Playwright automation engine.

This script is invoked by the Node.js backend via child_process.spawn:
    python -u automation/run_audit.py <url>

It launches a headless Chromium browser, performs a structural audit
on the given URL using the AuditPage page object, and prints the
results as a single JSON object to stdout.

Error handling strategy:
    All exceptions are caught at the top level and serialized as JSON
    with "success": false. The script always exits with code 0 so that
    the Node.js parent process treats the output as valid JSON rather
    than a crash. The success/failure distinction is communicated via
    the "success" field in the JSON payload.
"""

import sys
import os
import json
import uuid

# Add the automation directory to Python's module search path
# so that `from pages.audit_page import AuditPage` resolves correctly
# regardless of the working directory when the script is invoked.
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from playwright.sync_api import sync_playwright, TimeoutError as PlaywrightTimeout
from pages.audit_page import AuditPage


def main():
    """
    Main audit workflow:
    1. Parse the target URL from command-line arguments
    2. Compute a unique screenshot filename using a millisecond timestamp
    3. Launch headless Chromium and run the audit via AuditPage
    4. Print the JSON results to stdout
    """
    # Validate command-line arguments
    if len(sys.argv) < 2:
        print(json.dumps({
            "success": False,
            "error": "No URL provided. Usage: python run_audit.py <url>"
        }))
        return

    url = sys.argv[1]

    # Generate a unique screenshot filename using UUID to avoid collisions
    # when multiple audits run in parallel (comparison mode).
    screenshot_filename = f"{uuid.uuid4().hex}.png"

    # Resolve the screenshot save path relative to the project root.
    # __file__ is automation/run_audit.py, so two levels up is the project root.
    project_root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    screenshot_full_path = os.path.join(project_root, "public", "assets", screenshot_filename)

    with sync_playwright() as playwright:
        # Launch headless Chromium — no visible browser window
        browser = playwright.chromium.launch(headless=True)
        context = browser.new_context()
        page = context.new_page()

        # Create the AuditPage page object and run the full audit
        audit = AuditPage(page)
        result = audit.run_full_audit(url, screenshot_full_path)

        # Add the relative screenshot path for the frontend to use.
        # The frontend accesses this via Express static serving:
        # assets/1234567890.png -> public/assets/1234567890.png
        result["screenshotPath"] = f"assets/{screenshot_filename}"

        browser.close()

    # Print the result as JSON to stdout for the Node.js parent process
    print(json.dumps(result))


if __name__ == "__main__":
    try:
        main()
    except PlaywrightTimeout as e:
        # Specific handling for page navigation timeouts
        print(json.dumps({
            "success": False,
            "error": f"Page load timed out: {str(e)}"
        }))
    except Exception as e:
        # Catch-all for any unexpected errors (DNS failures, crashes, etc.)
        # Exit with code 0 so Node.js reads this as valid JSON output,
        # not as a process crash. The "success": false field communicates
        # the failure to the frontend.
        print(json.dumps({
            "success": False,
            "error": str(e)
        }))
    # Always exit cleanly so the Node parent process parses stdout as JSON
    sys.exit(0)
