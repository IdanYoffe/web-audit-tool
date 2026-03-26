"""
AuditPage — Page Object for site audit operations.

Extends BasePage with three specialized audit methods:
    - Accessibility audit: checks alt text, labels, headings, ARIA, lang
    - SEO audit: meta tags, OG tags, canonical, heading structure, JSON-LD
    - Security audit: HTTP response headers (CSP, HSTS, X-Frame-Options, etc.)

Each audit returns a list of check results with pass/warn/fail status
and descriptive messages, making it easy to render on the frontend.
"""

from pages.base_page import BasePage


class AuditPage(BasePage):
    """
    Page object that performs accessibility, SEO, and security audits
    on a web page. Each audit method returns a standardized list of
    check results: [{ "check", "status", "message" }, ...]
    """

    # --- Security headers to check and their descriptions ---
    SECURITY_HEADERS = [
        {
            "header": "content-security-policy",
            "name": "Content-Security-Policy",
            "description": "Controls which resources the browser is allowed to load, mitigating XSS and injection attacks."
        },
        {
            "header": "strict-transport-security",
            "name": "Strict-Transport-Security",
            "description": "Forces browsers to use HTTPS for all future requests to this domain."
        },
        {
            "header": "x-frame-options",
            "name": "X-Frame-Options",
            "description": "Prevents the page from being embedded in iframes, blocking clickjacking attacks."
        },
        {
            "header": "x-content-type-options",
            "name": "X-Content-Type-Options",
            "description": "Prevents browsers from MIME-sniffing the content type, reducing drive-by download attacks."
        },
        {
            "header": "referrer-policy",
            "name": "Referrer-Policy",
            "description": "Controls how much referrer information is shared when navigating away from the page."
        },
        {
            "header": "permissions-policy",
            "name": "Permissions-Policy",
            "description": "Controls which browser features (camera, microphone, geolocation) the page can use."
        },
    ]

    def run_full_audit(self, url, screenshot_path):
        """
        Execute a complete audit on the target URL.

        Steps:
        1. Enable network tracking before navigation
        2. Navigate to the URL and capture HTTP response status
        3. Wait for network idle to capture async resources
        4. Read the page title
        5. Run accessibility, SEO, and security audits
        6. Capture a full-page screenshot
        7. Collect network performance metrics

        Args:
            url: The target URL to audit
            screenshot_path: Absolute path for the screenshot PNG

        Returns:
            dict: Full audit results with all three audit sections
        """
        result = {
            "success": True,
            "url": url,
            "httpStatus": None,
            "pageTitle": None,
            "accessibility": [],
            "seo": [],
            "security": [],
            "network": {}
        }

        # Step 1: Enable network tracking BEFORE navigation
        self.enable_network_tracking()

        # Step 2: Navigate and capture HTTP status
        response = self.navigate(url)
        result["httpStatus"] = response.status if response else None

        # Step 3: Wait for async resources to settle
        try:
            self._page.wait_for_load_state("networkidle", timeout=5000)
        except Exception:
            pass

        # Step 4: Capture the page title
        result["pageTitle"] = self.get_title()

        # Step 5: Run all three audits
        result["accessibility"] = self._run_accessibility_audit()
        result["seo"] = self._run_seo_audit()
        result["security"] = self._run_security_audit()

        # Step 6: Take a full-page screenshot
        self.take_screenshot(screenshot_path)

        # Step 7: Collect network performance metrics
        result["network"] = self.get_network_metrics()

        return result

    # ----------------------------------------------------------------
    # Accessibility Audit
    # ----------------------------------------------------------------

    def _run_accessibility_audit(self):
        """
        Check common accessibility issues on the page.

        Checks performed:
        - html[lang] attribute present
        - Images with missing alt text
        - Form inputs with missing associated labels
        - Heading hierarchy (single h1, no skipped levels)
        - ARIA landmark regions (main, nav, banner, contentinfo)
        - Empty interactive elements (links/buttons with no text)
        - Skip-to-content link present

        Returns:
            list: Check results with status pass/warn/fail
        """
        checks = []

        # 1. html lang attribute
        lang = self.get_element_attribute("html", "lang")
        if lang and lang.strip():
            checks.append(self._check("pass", "Language Attribute",
                f'html lang="{lang}" is set. Screen readers use this to select the correct pronunciation.'))
        else:
            checks.append(self._check("fail", "Language Attribute",
                "Missing lang attribute on <html>. Screen readers cannot determine the page language."))

        # 2. Images missing alt text
        img_data = self.evaluate_js("""
            (() => {
                const imgs = document.querySelectorAll('img');
                const total = imgs.length;
                const missing = [...imgs].filter(img => !img.hasAttribute('alt'));
                const missingUrls = missing.slice(0, 5).map(img => {
                    const src = img.src || img.getAttribute('data-src') || '';
                    return src.split('/').pop().substring(0, 50);
                });
                return { total, missingCount: missing.length, samples: missingUrls };
            })()
        """)
        if img_data:
            if img_data["total"] == 0:
                checks.append(self._check("pass", "Image Alt Text",
                    "No images found on the page."))
            elif img_data["missingCount"] == 0:
                checks.append(self._check("pass", "Image Alt Text",
                    f'All {img_data["total"]} images have alt attributes.'))
            else:
                samples = ", ".join(img_data["samples"]) if img_data["samples"] else ""
                detail = f' Examples: {samples}' if samples else ""
                checks.append(self._check("fail", "Image Alt Text",
                    f'{img_data["missingCount"]} of {img_data["total"]} images missing alt text.{detail}'))
        else:
            checks.append(self._check("warn", "Image Alt Text",
                "Could not evaluate image alt attributes."))

        # 3. Form inputs missing labels
        label_data = self.evaluate_js("""
            (() => {
                const inputs = document.querySelectorAll('input:not([type="hidden"]):not([type="submit"]):not([type="button"]), select, textarea');
                const total = inputs.length;
                let unlabeled = 0;
                inputs.forEach(input => {
                    const hasLabel = input.labels && input.labels.length > 0;
                    const hasAriaLabel = input.hasAttribute('aria-label') || input.hasAttribute('aria-labelledby');
                    const hasTitle = input.hasAttribute('title');
                    const hasPlaceholder = input.hasAttribute('placeholder');
                    if (!hasLabel && !hasAriaLabel && !hasTitle && !hasPlaceholder) unlabeled++;
                });
                return { total, unlabeled };
            })()
        """)
        if label_data:
            if label_data["total"] == 0:
                checks.append(self._check("pass", "Form Labels",
                    "No form inputs found on the page."))
            elif label_data["unlabeled"] == 0:
                checks.append(self._check("pass", "Form Labels",
                    f'All {label_data["total"]} form inputs have associated labels or ARIA attributes.'))
            else:
                checks.append(self._check("fail", "Form Labels",
                    f'{label_data["unlabeled"]} of {label_data["total"]} inputs have no label, aria-label, or title.'))
        else:
            checks.append(self._check("warn", "Form Labels",
                "Could not evaluate form labels."))

        # 4. Heading hierarchy
        heading_data = self.evaluate_js("""
            (() => {
                const headings = [...document.querySelectorAll('h1, h2, h3, h4, h5, h6')];
                const levels = headings.map(h => parseInt(h.tagName[1]));
                const h1Count = levels.filter(l => l === 1).length;
                const structure = headings.slice(0, 10).map(h => ({
                    tag: h.tagName.toLowerCase(),
                    text: h.textContent.trim().substring(0, 60)
                }));
                // Check for skipped levels (e.g., h1 -> h3 with no h2)
                let skipped = [];
                for (let i = 1; i < levels.length; i++) {
                    if (levels[i] > levels[i-1] + 1) {
                        skipped.push(headings[i-1].tagName + ' -> ' + headings[i].tagName);
                    }
                }
                return { h1Count, total: headings.length, skipped, structure };
            })()
        """)
        if heading_data:
            # h1 count
            if heading_data["h1Count"] == 1:
                checks.append(self._check("pass", "Single H1",
                    "Page has exactly one <h1> element."))
            elif heading_data["h1Count"] == 0:
                checks.append(self._check("fail", "Single H1",
                    "No <h1> element found. Every page should have exactly one H1."))
            else:
                checks.append(self._check("warn", "Single H1",
                    f'Page has {heading_data["h1Count"]} <h1> elements. Best practice is exactly one.'))

            # Skipped levels
            if heading_data["skipped"]:
                skips = ", ".join(heading_data["skipped"][:3])
                checks.append(self._check("warn", "Heading Hierarchy",
                    f'Heading levels are skipped: {skips}. This can confuse screen reader navigation.'))
            elif heading_data["total"] > 0:
                checks.append(self._check("pass", "Heading Hierarchy",
                    f'{heading_data["total"]} headings with no skipped levels.'))
        else:
            checks.append(self._check("warn", "Heading Structure",
                "Could not evaluate heading hierarchy."))

        # 5. ARIA landmarks
        landmark_data = self.evaluate_js("""
            (() => {
                const has = (sel) => document.querySelector(sel) !== null;
                return {
                    main: has('main, [role="main"]'),
                    nav: has('nav, [role="navigation"]'),
                    banner: has('header, [role="banner"]'),
                    contentinfo: has('footer, [role="contentinfo"]')
                };
            })()
        """)
        if landmark_data:
            present = [k for k, v in landmark_data.items() if v]
            missing = [k for k, v in landmark_data.items() if not v]
            if not missing:
                checks.append(self._check("pass", "ARIA Landmarks",
                    f'All landmark regions present: {", ".join(present)}.'))
            elif len(missing) <= 2:
                checks.append(self._check("warn", "ARIA Landmarks",
                    f'Missing landmark regions: {", ".join(missing)}. Present: {", ".join(present)}.'))
            else:
                checks.append(self._check("fail", "ARIA Landmarks",
                    f'Most landmark regions missing: {", ".join(missing)}. Landmarks help screen readers navigate.'))

        # 6. Empty interactive elements (links/buttons with no accessible text)
        empty_data = self.evaluate_js("""
            (() => {
                const els = [...document.querySelectorAll('a, button')];
                const empty = els.filter(el => {
                    const text = (el.textContent || '').trim();
                    const ariaLabel = el.getAttribute('aria-label') || '';
                    const title = el.getAttribute('title') || '';
                    const imgAlt = el.querySelector('img[alt]');
                    return !text && !ariaLabel && !title && !imgAlt;
                });
                return { total: els.length, emptyCount: empty.length };
            })()
        """)
        if empty_data and empty_data["total"] > 0:
            if empty_data["emptyCount"] == 0:
                checks.append(self._check("pass", "Interactive Elements",
                    f'All {empty_data["total"]} links/buttons have accessible text.'))
            else:
                checks.append(self._check("fail", "Interactive Elements",
                    f'{empty_data["emptyCount"]} links or buttons have no accessible text (no text, aria-label, or title).'))

        # 7. Skip-to-content link
        skip_link = self.evaluate_js("""
            (() => {
                const links = document.querySelectorAll('a[href^="#"]');
                for (const link of links) {
                    const text = (link.textContent || '').toLowerCase();
                    if (text.includes('skip') || text.includes('jump to') || text.includes('main content')) {
                        return true;
                    }
                }
                return false;
            })()
        """)
        if skip_link:
            checks.append(self._check("pass", "Skip Navigation",
                "Skip-to-content link found. Keyboard users can bypass navigation."))
        else:
            checks.append(self._check("warn", "Skip Navigation",
                "No skip-to-content link detected. Keyboard users must tab through all navigation."))

        return checks

    # ----------------------------------------------------------------
    # SEO Audit
    # ----------------------------------------------------------------

    def _run_seo_audit(self):
        """
        Check common SEO best practices on the page.

        Checks performed:
        - Title tag presence and length
        - Meta description presence and length
        - Canonical URL
        - Open Graph tags (og:title, og:description, og:image)
        - Heading structure (single h1)
        - Image alt text coverage (% of images with alt)
        - Structured data (JSON-LD)
        - Meta robots (not blocking indexing)

        Returns:
            list: Check results with status pass/warn/fail
        """
        checks = []

        # 1. Title tag
        title = self.get_title()
        if not title:
            checks.append(self._check("fail", "Title Tag",
                "No <title> tag found. The title is critical for search rankings and click-through rates."))
        elif len(title) < 10:
            checks.append(self._check("warn", "Title Tag",
                f'Title is too short ({len(title)} chars): "{title}". Aim for 30-60 characters.'))
        elif len(title) > 60:
            checks.append(self._check("warn", "Title Tag",
                f'Title may be truncated in search results ({len(title)} chars). Aim for under 60. Title: "{title[:65]}..."'))
        else:
            checks.append(self._check("pass", "Title Tag",
                f'Title is well-sized ({len(title)} chars): "{title}"'))

        # 2. Meta description
        meta_desc = self.get_element_attribute('meta[name="description"]', "content")
        if not meta_desc:
            checks.append(self._check("fail", "Meta Description",
                "No meta description found. This is the snippet shown in search results."))
        elif len(meta_desc) < 50:
            checks.append(self._check("warn", "Meta Description",
                f'Meta description is short ({len(meta_desc)} chars). Aim for 120-160 characters.'))
        elif len(meta_desc) > 160:
            checks.append(self._check("warn", "Meta Description",
                f'Meta description may be truncated ({len(meta_desc)} chars). Aim for under 160.'))
        else:
            checks.append(self._check("pass", "Meta Description",
                f'Meta description is well-sized ({len(meta_desc)} chars).'))

        # 3. Canonical URL
        canonical = self.get_element_attribute('link[rel="canonical"]', "href")
        if canonical:
            checks.append(self._check("pass", "Canonical URL",
                f'Canonical URL set: {canonical[:100]}'))
        else:
            checks.append(self._check("warn", "Canonical URL",
                "No canonical URL found. This helps prevent duplicate content issues."))

        # 4. Open Graph tags
        og_tags = {
            "og:title": self.get_element_attribute('meta[property="og:title"]', "content"),
            "og:description": self.get_element_attribute('meta[property="og:description"]', "content"),
            "og:image": self.get_element_attribute('meta[property="og:image"]', "content"),
        }
        present_og = [k for k, v in og_tags.items() if v]
        missing_og = [k for k, v in og_tags.items() if not v]
        if not missing_og:
            checks.append(self._check("pass", "Open Graph Tags",
                f'All OG tags present ({", ".join(present_og)}). Social media previews will display correctly.'))
        elif present_og:
            checks.append(self._check("warn", "Open Graph Tags",
                f'Missing OG tags: {", ".join(missing_og)}. Present: {", ".join(present_og)}.'))
        else:
            checks.append(self._check("fail", "Open Graph Tags",
                "No Open Graph tags found. Social media shares will have no preview."))

        # 5. H1 tag for SEO
        h1_data = self.evaluate_js("""
            (() => {
                const h1s = document.querySelectorAll('h1');
                return {
                    count: h1s.length,
                    text: h1s.length > 0 ? h1s[0].textContent.trim().substring(0, 100) : null
                };
            })()
        """)
        if h1_data:
            if h1_data["count"] == 1:
                checks.append(self._check("pass", "H1 Tag",
                    f'Single H1 found: "{h1_data["text"]}"'))
            elif h1_data["count"] == 0:
                checks.append(self._check("fail", "H1 Tag",
                    "No H1 tag found. The H1 is a strong ranking signal for search engines."))
            else:
                checks.append(self._check("warn", "H1 Tag",
                    f'{h1_data["count"]} H1 tags found. Search engines prefer exactly one per page.'))

        # 6. Image alt coverage for SEO
        img_seo = self.evaluate_js("""
            (() => {
                const imgs = document.querySelectorAll('img');
                const total = imgs.length;
                const withAlt = [...imgs].filter(img => {
                    const alt = img.getAttribute('alt');
                    return alt !== null && alt.trim() !== '';
                }).length;
                return { total, withAlt };
            })()
        """)
        if img_seo and img_seo["total"] > 0:
            pct = round((img_seo["withAlt"] / img_seo["total"]) * 100)
            if pct == 100:
                checks.append(self._check("pass", "Image SEO",
                    f'All {img_seo["total"]} images have descriptive alt text.'))
            elif pct >= 80:
                checks.append(self._check("warn", "Image SEO",
                    f'{pct}% of images have alt text ({img_seo["withAlt"]}/{img_seo["total"]}). Aim for 100%.'))
            else:
                checks.append(self._check("fail", "Image SEO",
                    f'Only {pct}% of images have alt text ({img_seo["withAlt"]}/{img_seo["total"]}). Images without alt are invisible to search engines.'))

        # 7. Structured data (JSON-LD)
        jsonld_count = self.element_count('script[type="application/ld+json"]')
        if jsonld_count > 0:
            checks.append(self._check("pass", "Structured Data",
                f'{jsonld_count} JSON-LD block(s) found. Rich snippets may appear in search results.'))
        else:
            checks.append(self._check("warn", "Structured Data",
                "No JSON-LD structured data found. Adding schema markup can enable rich search results."))

        # 8. Meta robots
        robots = self.get_element_attribute('meta[name="robots"]', "content")
        if robots:
            robots_lower = robots.lower()
            if "noindex" in robots_lower:
                checks.append(self._check("fail", "Meta Robots",
                    f'Page is blocked from indexing: robots="{robots}". Search engines will not list this page.'))
            elif "nofollow" in robots_lower:
                checks.append(self._check("warn", "Meta Robots",
                    f'Links on this page are not followed: robots="{robots}".'))
            else:
                checks.append(self._check("pass", "Meta Robots",
                    f'Meta robots allows indexing: "{robots}".'))
        else:
            checks.append(self._check("pass", "Meta Robots",
                "No restrictive meta robots tag. Page is indexable by default."))

        return checks

    # ----------------------------------------------------------------
    # Security Headers Audit
    # ----------------------------------------------------------------

    def _run_security_audit(self):
        """
        Check HTTP response headers for security best practices.

        Inspects the response headers from the initial page navigation
        for the presence and values of key security headers.

        Returns:
            list: Check results with status pass/warn/fail
        """
        checks = []
        headers = self.get_response_headers()

        for entry in self.SECURITY_HEADERS:
            value = headers.get(entry["header"])
            if value:
                # Truncate very long header values (CSP can be huge)
                display_value = value if len(value) <= 120 else value[:120] + "..."
                checks.append(self._check("pass", entry["name"],
                    f'Present: {display_value}'))
            else:
                checks.append(self._check("fail", entry["name"],
                    f'Missing. {entry["description"]}'))

        # Additional: check if served over HTTPS
        url = self._page.url
        if url.startswith("https://"):
            checks.append(self._check("pass", "HTTPS",
                "Page is served over a secure HTTPS connection."))
        else:
            checks.append(self._check("fail", "HTTPS",
                "Page is not served over HTTPS. Data is transmitted in plain text."))

        return checks

    # ----------------------------------------------------------------
    # Helpers
    # ----------------------------------------------------------------

    @staticmethod
    def _check(status, check_name, message):
        """
        Build a standardized check result dict.

        Args:
            status: "pass", "warn", or "fail"
            check_name: Short name for the check (e.g., "Image Alt Text")
            message: Descriptive message explaining the result

        Returns:
            dict: { "status", "check", "message" }
        """
        return {
            "status": status,
            "check": check_name,
            "message": message
        }
