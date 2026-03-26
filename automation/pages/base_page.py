"""
BasePage — Page Object Model base class.

Provides reusable browser interaction methods that any page object
can inherit. This keeps Playwright API calls centralized so that
if the Playwright API changes, only this file needs updating.

Methods:
    navigate(url)        — Navigate to a URL and return the HTTP response
    get_title()          — Return the current page title
    take_screenshot(path) — Capture a full-page screenshot
    element_exists(sel)  — Check if at least one element matches a selector
    get_element_text(sel) — Get the text content of the first matching element
    enable_network_tracking() — Start capturing network request/response timing
    get_network_metrics()     — Return collected network performance data
"""

import time


class BasePage:
    """Base class for all page objects. Wraps a Playwright page instance."""

    def __init__(self, page):
        """
        Initialize with a Playwright page object.

        Args:
            page: A Playwright Page instance from browser.new_page()
        """
        self._page = page
        # Stores network request data: { url: { start, end, size, status, resourceType } }
        self._network_requests = {}

    def enable_network_tracking(self):
        """
        Attach event listeners to capture network request/response timing.

        Must be called BEFORE navigate() so that all requests triggered
        by the page load are captured. Uses Playwright's 'request' and
        'response' events to record start time, end time, response size,
        HTTP status, and inferred resource type for each request.
        """
        def on_request(request):
            self._network_requests[request.url] = {
                "start": time.time() * 1000,
                "end": None,
                "size": 0,
                "status": None,
                "resourceType": request.resource_type
            }

        def on_response(response):
            url = response.url
            if url in self._network_requests:
                self._network_requests[url]["end"] = time.time() * 1000
                self._network_requests[url]["status"] = response.status
                # Content-Length header gives us the transfer size without
                # downloading the full body (which would slow the audit).
                content_length = response.headers.get("content-length")
                if content_length:
                    try:
                        self._network_requests[url]["size"] = int(content_length)
                    except ValueError:
                        pass

        self._page.on("request", on_request)
        self._page.on("response", on_response)

    def get_network_metrics(self):
        """
        Compute summary metrics and a per-resource breakdown from captured data.

        Returns:
            dict: {
                "totalRequests": int,
                "totalSizeBytes": int,
                "totalLoadTimeMs": float,
                "byType": { "document": { count, sizeBytes, avgTimeMs }, ... },
                "slowestResources": [ { url, timeMs, sizeBytes, type, status }, ... ]
            }
        """
        resources = []
        by_type = {}

        for url, data in self._network_requests.items():
            # Calculate duration; if response never arrived, mark as timed out
            if data["end"] is not None:
                duration = round(data["end"] - data["start"], 1)
            else:
                duration = None

            resource = {
                "url": url,
                "timeMs": duration,
                "sizeBytes": data["size"],
                "type": data["resourceType"],
                "status": data["status"]
            }
            resources.append(resource)

            # Aggregate by resource type
            rtype = data["resourceType"] or "other"
            if rtype not in by_type:
                by_type[rtype] = {"count": 0, "sizeBytes": 0, "totalTimeMs": 0}
            by_type[rtype]["count"] += 1
            by_type[rtype]["sizeBytes"] += data["size"]
            if duration is not None:
                by_type[rtype]["totalTimeMs"] += duration

        # Compute average time per type
        for rtype, info in by_type.items():
            if info["count"] > 0:
                info["avgTimeMs"] = round(info["totalTimeMs"] / info["count"], 1)
            else:
                info["avgTimeMs"] = 0
            del info["totalTimeMs"]

        # Sort resources by load time descending, pick top 10 slowest
        resources_with_time = [r for r in resources if r["timeMs"] is not None]
        resources_with_time.sort(key=lambda r: r["timeMs"], reverse=True)
        slowest = resources_with_time[:10]

        # Shorten URLs for readability — keep only the path + query
        for r in slowest:
            try:
                from urllib.parse import urlparse
                parsed = urlparse(r["url"])
                short = parsed.path
                if parsed.query:
                    short += "?" + parsed.query[:30]
                # Keep at least something meaningful
                r["shortUrl"] = short if short and short != "/" else r["url"][:80]
            except Exception:
                r["shortUrl"] = r["url"][:80]

        total_size = sum(d["size"] for d in self._network_requests.values())
        total_time = max(
            (d["end"] for d in self._network_requests.values() if d["end"] is not None),
            default=0
        ) - min(
            (d["start"] for d in self._network_requests.values()),
            default=0
        ) if self._network_requests else 0

        return {
            "totalRequests": len(self._network_requests),
            "totalSizeBytes": total_size,
            "totalLoadTimeMs": round(total_time, 1),
            "byType": by_type,
            "slowestResources": slowest
        }

    def navigate(self, url, timeout=15000):
        """
        Navigate to the given URL and wait for DOM content to load.

        Stores the navigation response so audit methods can inspect
        response headers later (e.g., for security header checks).

        Args:
            url: The target URL to navigate to
            timeout: Maximum wait time in milliseconds (default: 15s)

        Returns:
            The Playwright Response object (contains HTTP status, headers, etc.)
        """
        self._response = self._page.goto(url, wait_until="domcontentloaded", timeout=timeout)
        return self._response

    def get_response_headers(self):
        """Return the HTTP response headers from the last navigation, or {}."""
        if self._response:
            return self._response.headers
        return {}

    def get_title(self):
        """Return the current page's <title> content."""
        return self._page.title()

    def take_screenshot(self, path):
        """
        Capture a full-page screenshot and save it to the given path.

        Args:
            path: Absolute file path where the PNG will be saved
        """
        self._page.screenshot(path=path, full_page=True)

    def element_exists(self, selector):
        """
        Check whether at least one element matching the selector exists.

        Args:
            selector: CSS selector string (e.g., 'h1', 'nav', '.header')

        Returns:
            True if one or more matching elements are found, False otherwise
        """
        return self._page.locator(selector).count() > 0

    def element_count(self, selector):
        """Return the number of elements matching the selector."""
        return self._page.locator(selector).count()

    def get_element_text(self, selector):
        """
        Get the trimmed text content of the first element matching the selector.

        Args:
            selector: CSS selector string

        Returns:
            The text content as a string, or None if no element matches.
            Text is truncated to 200 characters to keep JSON output manageable.
        """
        locator = self._page.locator(selector).first
        try:
            text = locator.text_content(timeout=2000)
            if text:
                text = text.strip()
                return text[:200] if len(text) > 200 else text
            return None
        except Exception:
            return None

    def get_element_attribute(self, selector, attribute):
        """
        Get an attribute value from the first element matching the selector.

        Args:
            selector: CSS selector string
            attribute: The HTML attribute name (e.g., 'href', 'alt', 'content')

        Returns:
            The attribute value as a string, or None if not found.
        """
        try:
            locator = self._page.locator(selector).first
            return locator.get_attribute(attribute, timeout=2000)
        except Exception:
            return None

    def evaluate_js(self, expression):
        """
        Run a JavaScript expression in the page context and return the result.

        Args:
            expression: JavaScript code to evaluate

        Returns:
            The evaluated result, or None on error.
        """
        try:
            return self._page.evaluate(expression)
        except Exception:
            return None
