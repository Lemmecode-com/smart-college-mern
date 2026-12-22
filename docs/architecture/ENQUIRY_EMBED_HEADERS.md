# Enquiry Embed Headers Architecture

## Why Framing is Per-College

Each college controls its own embedding policy via `allowedEmbedDomains` in `EnquiryFormConfig`. This allows:

- **College A** to embed on `https://admissions.college-a.edu`
- **College B** to embed on `https://apply.college-b.org`
- **No cross-college leakage**: College A's domains never appear in College B's headers
- **Instant updates**: Changes to `allowedEmbedDomains` take effect immediately on the next `/frame-policy` request (no rebuild, no deploy)

The iframe embed page lives on NOVAA's origin (e.g., `https://novaa.app/embed/enquiry/COLA`), so its API calls are same-origin/CORS-friendly. Only the **framing permission** varies per college.

## Nginx Configuration

The embed page is served by Nginx (Vite-built SPA). The API runs on Express. Nginx must copy the `Content-Security-Policy: frame-ancestors ...` header from the internal `/frame-policy` endpoint onto the embed page response, **without rewriting `$uri`** before the SPA `try_files` fallback.

All other locations retain the global `X-Frame-Options: DENY` and strict `Content-Security-Policy: frame-ancestors 'none'` headers.

### Safe Non-Destructive Config (`auth_request` + named capture)

```nginx
# Map empty or failed subrequest CSP back to strict 'none'
map $upstream_http_content_security_policy $enquiry_embed_csp {
    default $upstream_http_content_security_policy;
    ""      "frame-ancestors 'none'";
}

# Internal location that calls the Express frame-policy endpoint
location = /_frame_policy {
    internal;
    proxy_pass http://api_backend/api/public/enquiry/$college_code/frame-policy;
    proxy_pass_request_body off;
    proxy_set_header Content-Length "";
    proxy_intercept_errors on;
}

# Public embed page location — uses named capture, does NOT rewrite $uri
location ~ ^/embed/enquiry/(?<college_code>[^/]+)/?$ {
    # Evaluate per-college framing policy via internal subrequest
    auth_request /_frame_policy;
    auth_request_set $enquiry_frame_csp $enquiry_embed_csp;

    # Fail-closed fallback if frame-policy subrequest returns an error or empty header
    error_page 500 502 503 504 =200 @embed_fallback_deny;

    # Remove any upstream framing headers and apply per-college CSP
    proxy_hide_header X-Frame-Options;
    add_header Content-Security-Policy $enquiry_frame_csp always;
    add_header Cache-Control "no-store" always;

    # Serve the Vite-built SPA directly with unchanged $uri
    root /var/www/novaa;
    try_files $uri $uri/ /index.html;
}

location @embed_fallback_deny {
    add_header Content-Security-Policy "frame-ancestors 'none'" always;
    add_header Cache-Control "no-store" always;
    root /var/www/novaa;
    try_files /index.html =404;
}
```

**Key points:**
- Named regex capture `(?<college_code>[^/]+)` extracts `$college_code` without modifying `$uri` (never use `rewrite ... last`).
- If the `/frame-policy` subrequest fails or returns an empty CSP header, Nginx falls back to `frame-ancestors 'none'`.
- All other routes/locations keep the global `X-Frame-Options: DENY` and strict `frame-ancestors 'none'` headers.
- No per-college CORS changes are needed — the iframe page calls the API from the NOVAA origin.

## Staging Verification Steps

### 1. Check frame-policy endpoint directly (API)

```bash
# College with allowed domains
curl -I https://api.staging.novaa.app/api/public/enquiry/COLA/frame-policy
# Expected:
# HTTP/1.1 204 No Content
# Content-Security-Policy: frame-ancestors 'self' https://admissions.college-a.edu
# Cache-Control: no-store
# (no X-Frame-Options header)

# College without allowed domains / unpublished / inactive
curl -I https://api.staging.novaa.app/api/public/enquiry/UNKNOWN/frame-policy
# Expected:
# HTTP/1.1 204 No Content
# Content-Security-Policy: frame-ancestors 'none'
# Cache-Control: no-store
```

### 2. Check embed page via Nginx

```bash
# Should have the per-college CSP header copied from frame-policy
curl -I https://app.staging.novaa.app/embed/enquiry/COLA/
# Expected:
# HTTP/1.1 200 OK
# Content-Security-Policy: frame-ancestors 'self' https://admissions.college-a.edu
# Cache-Control: no-store
# (no X-Frame-Options header)

# Unknown college -> strict policy
curl -I https://app.staging.novaa.app/embed/enquiry/UNKNOWN/
# Expected:
# Content-Security-Policy: frame-ancestors 'none'
```

### 3. Verify existing routes still have strict headers

```bash
curl -I https://api.staging.novaa.app/health-check
# Expected:
# X-Frame-Options: DENY
# Content-Security-Policy: ... frame-ancestors 'none' ...

curl -I -H "Cookie: ..." https://api.staging.novaa.app/api/auth/me
# Expected:
# X-Frame-Options: DENY
# Content-Security-Policy: ... frame-ancestors 'none' ...
```

### 4. Browser test

1. Open `https://app.staging.novaa.app/embed/enquiry/COLA/` in browser
2. Open DevTools → Network → Check response headers for `Content-Security-Policy: frame-ancestors 'self' https://...`
3. Embed in a test page on `https://admissions.college-a.edu` (allowed) → should load
4. Embed in a test page on `https://evil.com` (not allowed) → should be blocked by browser

## Rollback Note

If issues arise:

1. **Remove Nginx location block** for `/embed/enquiry/` — embed pages will return 404
2. **Revert backend changes** (frame-policy endpoint, helmet exemption) — no database migration needed
3. **Revert frontend changes** (EmbedEnquiryPage, routes, AuthContext, Share card)
4. The `allowedEmbedDomains` field in `EnquiryFormConfig` is backwards-compatible (unused by old code)

## Important: Nginx Change is Infrastructure

**The Nginx configuration change is NOT applied by this PR.** It must be deployed separately by the infrastructure team. This PR only provides:
- The `/api/public/enquiry/:collegeCode/frame-policy` endpoint
- The frontend embed page at `/embed/enquiry/:collegeCode`
- The builder Share card with iframe snippet and resize script
- Documentation for the required Nginx change

Without the Nginx change, the embed page will be served with the global strict CSP (`frame-ancestors 'none'`) and embedding will not work.