package server

import (
	"bytes"
	"context"
	"errors"
	"io"
	"net"
	"net/http"
	"net/url"
	"regexp"
	"statistics/database"
	"statistics/structs"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
)

const (
	faviconMaxHTMLBytes = 64 * 1024
	faviconMaxIconBytes = 256 * 1024
	faviconMaxCacheSize = 256
	faviconHitTTL       = 24 * time.Hour
	faviconMissTTL      = 1 * time.Hour
	siteListCacheTTL    = 60 * time.Second
)

type cachedFavicon struct {
	data        []byte
	contentType string
	found       bool
	expiresAt   time.Time
}

var (
	faviconCacheMu sync.RWMutex
	faviconCache   = make(map[string]cachedFavicon)

	siteCacheMu    sync.RWMutex
	siteCache      map[string]bool
	siteCacheHosts map[string]bool
	siteCacheUntil time.Time

	linkTagRe = regexp.MustCompile(`(?is)<link\b[^>]*>`)
	attrRe    = regexp.MustCompile(`(?is)([a-zA-Z_:][a-zA-Z0-9_.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>` + "`" + `]+))`)
)

func isPublicIP(ip net.IP) bool {
	if ip == nil {
		return false
	}
	if ip4 := ip.To4(); ip4 != nil {
		ip = ip4
		// Reject carrier-grade NAT 100.64.0.0/10.
		if ip4[0] == 100 && ip4[1] >= 64 && ip4[1] <= 127 {
			return false
		}
	}
	return !ip.IsLoopback() &&
		!ip.IsPrivate() &&
		!ip.IsLinkLocalUnicast() &&
		!ip.IsLinkLocalMulticast() &&
		!ip.IsMulticast() &&
		!ip.IsUnspecified()
}

func normalizePublicHost(raw string) (string, bool) {
	s := strings.TrimSpace(raw)
	if s == "" {
		return "", false
	}
	if strings.Contains(s, "://") {
		u, err := url.Parse(s)
		if err != nil || u.User != nil || (u.Scheme != "http" && u.Scheme != "https") {
			return "", false
		}
		s = u.Host
	} else {
		if idx := strings.IndexAny(s, "/?#"); idx >= 0 {
			s = s[:idx]
		}
	}
	if strings.Contains(s, "@") {
		return "", false
	}
	if host, _, err := net.SplitHostPort(s); err == nil {
		s = host
	}
	s = strings.ToLower(strings.TrimSuffix(strings.TrimSpace(s), "."))
	if s == "" || len(s) > 253 || !strings.Contains(s, ".") {
		return "", false
	}
	if net.ParseIP(s) != nil {
		return "", false
	}
	for _, suffix := range []string{".local", ".localhost", ".internal", ".lan", ".home", ".arpa"} {
		if strings.HasSuffix(s, suffix) {
			return "", false
		}
	}
	labels := strings.Split(s, ".")
	for _, label := range labels {
		if len(label) == 0 || len(label) > 63 || label[0] == '-' || label[len(label)-1] == '-' {
			return "", false
		}
		for i := 0; i < len(label); i++ {
			ch := label[i]
			if !((ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9') || ch == '-') {
				return "", false
			}
		}
	}
	return s, true
}

func knownSite(ctx context.Context, rawSite, host string) bool {
	if database.Session == nil {
		return false
	}
	now := time.Now()
	siteCacheMu.RLock()
	if now.Before(siteCacheUntil) && siteCache != nil {
		ok := siteCache[rawSite] || siteCacheHosts[host]
		siteCacheMu.RUnlock()
		return ok
	}
	siteCacheMu.RUnlock()

	var sites []string
	if err := database.Session.WithContext(ctx).Model(&structs.WebMetric{}).Distinct("site").Pluck("site", &sites).Error; err != nil {
		return false
	}
	exact := make(map[string]bool, len(sites))
	hosts := make(map[string]bool, len(sites))
	for _, s := range sites {
		exact[s] = true
		if h, ok := normalizePublicHost(s); ok {
			hosts[h] = true
		}
	}
	siteCacheMu.Lock()
	siteCache = exact
	siteCacheHosts = hosts
	siteCacheUntil = now.Add(siteListCacheTTL)
	siteCacheMu.Unlock()
	return exact[rawSite] || hosts[host]
}

func safeFaviconClient() *http.Client {
	dialer := &net.Dialer{Timeout: 1800 * time.Millisecond}
	transport := &http.Transport{
		DialContext: func(ctx context.Context, network, addr string) (net.Conn, error) {
			host, port, err := net.SplitHostPort(addr)
			if err != nil {
				return nil, err
			}
			if _, ok := normalizePublicHost(host); !ok {
				return nil, errors.New("disallowed host")
			}
			ips, err := net.DefaultResolver.LookupIPAddr(ctx, host)
			if err != nil || len(ips) == 0 {
				return nil, errors.New("dns resolution failed")
			}
			for _, ipAddr := range ips {
				if !isPublicIP(ipAddr.IP) {
					return nil, errors.New("non-public target address")
				}
			}
			return dialer.DialContext(ctx, network, net.JoinHostPort(ips[0].IP.String(), port))
		},
		MaxIdleConns:          16,
		IdleConnTimeout:       15 * time.Second,
		TLSHandshakeTimeout:   1500 * time.Millisecond,
		ResponseHeaderTimeout: 2000 * time.Millisecond,
	}
	return &http.Client{
		Timeout:   2500 * time.Millisecond,
		Transport: transport,
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if len(via) >= 3 {
				return errors.New("too many redirects")
			}
			if req.URL.Scheme != "http" && req.URL.Scheme != "https" {
				return errors.New("disallowed redirect scheme")
			}
			if _, ok := normalizePublicHost(req.URL.Host); !ok {
				return errors.New("disallowed redirect host")
			}
			return nil
		},
	}
}

func extractIconCandidates(html string, base *url.URL) []string {
	var preferred []string
	var svgOrOther []string
	seen := make(map[string]bool)

	add := func(rawHref string, isSVG bool) {
		rawHref = strings.TrimSpace(rawHref)
		if rawHref == "" || strings.HasPrefix(strings.ToLower(rawHref), "data:") {
			return
		}
		ref, err := url.Parse(rawHref)
		if err != nil {
			return
		}
		resolved := base.ResolveReference(ref)
		if resolved.Scheme != "http" && resolved.Scheme != "https" {
			return
		}
		if _, ok := normalizePublicHost(resolved.Host); !ok {
			return
		}
		u := resolved.String()
		if seen[u] {
			return
		}
		seen[u] = true
		if isSVG {
			svgOrOther = append(svgOrOther, u)
		} else {
			preferred = append(preferred, u)
		}
	}

	for _, tag := range linkTagRe.FindAllString(html, 40) {
		attrs := make(map[string]string)
		for _, m := range attrRe.FindAllStringSubmatch(tag, -1) {
			key := strings.ToLower(m[1])
			val := m[2]
			if val == "" {
				val = m[3]
			}
			if val == "" {
				val = m[4]
			}
			attrs[key] = val
		}
		rel := strings.ToLower(attrs["rel"])
		if !strings.Contains(rel, "icon") {
			continue
		}
		href := attrs["href"]
		mime := strings.ToLower(attrs["type"])
		isSVG := strings.Contains(mime, "svg") || strings.HasSuffix(strings.ToLower(strings.Split(href, "?")[0]), ".svg")
		add(href, isSVG)
	}
	return append(preferred, svgOrOther...)
}

func detectFaviconContentType(header string, data []byte) (string, bool) {
	ct := strings.ToLower(strings.TrimSpace(strings.Split(header, ";")[0]))
	switch ct {
	case "image/x-icon", "image/vnd.microsoft.icon", "image/png", "image/webp", "image/jpeg", "image/gif", "image/svg+xml":
		return ct, true
	case "", "application/octet-stream":
		if len(data) >= 8 && bytes.Equal(data[:8], []byte{0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A}) {
			return "image/png", true
		}
		if len(data) >= 4 && bytes.Equal(data[:4], []byte{0x00, 0x00, 0x01, 0x00}) {
			return "image/x-icon", true
		}
		if len(data) >= 6 && (bytes.HasPrefix(data, []byte("GIF87a")) || bytes.HasPrefix(data, []byte("GIF89a"))) {
			return "image/gif", true
		}
		if len(data) >= 3 && bytes.Equal(data[:3], []byte{0xFF, 0xD8, 0xFF}) {
			return "image/jpeg", true
		}
		if len(data) >= 12 && bytes.Equal(data[:4], []byte("RIFF")) && bytes.Equal(data[8:12], []byte("WEBP")) {
			return "image/webp", true
		}
	}
	return "", false
}

func fetchFavicon(ctx context.Context, host string) ([]byte, string, bool) {
	client := safeFaviconClient()
	candidates := make([]string, 0, 4)

	if req, err := http.NewRequestWithContext(ctx, http.MethodGet, "https://"+host+"/", nil); err == nil {
		req.Header.Set("User-Agent", "bnbdevelopment-stats-favicon/1.0")
		req.Header.Set("Accept", "text/html,application/xhtml+xml")
		if resp, err := client.Do(req); err == nil {
			if resp.StatusCode >= 200 && resp.StatusCode < 300 {
				body, _ := io.ReadAll(io.LimitReader(resp.Body, faviconMaxHTMLBytes))
				candidates = append(candidates, extractIconCandidates(string(body), resp.Request.URL)...)
			}
			_ = resp.Body.Close()
		}
	}
	candidates = append(candidates, "https://"+host+"/favicon.ico")

	for _, candidate := range candidates {
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, candidate, nil)
		if err != nil {
			continue
		}
		req.Header.Set("User-Agent", "bnbdevelopment-stats-favicon/1.0")
		req.Header.Set("Accept", "image/*,*/*;q=0.5")
		resp, err := client.Do(req)
		if err != nil {
			continue
		}
		if resp.StatusCode < 200 || resp.StatusCode >= 300 {
			_ = resp.Body.Close()
			continue
		}
		data, err := io.ReadAll(io.LimitReader(resp.Body, faviconMaxIconBytes+1))
		_ = resp.Body.Close()
		if err != nil || len(data) == 0 || len(data) > faviconMaxIconBytes {
			continue
		}
		if ct, ok := detectFaviconContentType(resp.Header.Get("Content-Type"), data); ok {
			return data, ct, true
		}
	}
	return nil, "", false
}

func storeFaviconCache(host string, entry cachedFavicon) {
	faviconCacheMu.Lock()
	defer faviconCacheMu.Unlock()
	if len(faviconCache) >= faviconMaxCacheSize {
		now := time.Now()
		for k, v := range faviconCache {
			if now.After(v.expiresAt) {
				delete(faviconCache, k)
			}
		}
		if len(faviconCache) >= faviconMaxCacheSize {
			for k := range faviconCache {
				delete(faviconCache, k)
				break
			}
		}
	}
	faviconCache[host] = entry
}

func getSiteFavicon(c *gin.Context) {
	rawSite := strings.TrimSpace(c.Query("site"))
	host, ok := normalizePublicHost(rawSite)
	if !ok {
		c.Header("Cache-Control", "public, max-age=3600")
		c.Status(http.StatusNotFound)
		return
	}
	if !knownSite(c.Request.Context(), rawSite, host) {
		c.Header("Cache-Control", "public, max-age=3600")
		c.Status(http.StatusNotFound)
		return
	}

	now := time.Now()
	faviconCacheMu.RLock()
	entry, cached := faviconCache[host]
	faviconCacheMu.RUnlock()
	if cached && now.Before(entry.expiresAt) {
		if !entry.found {
			c.Header("Cache-Control", "public, max-age=3600")
			c.Status(http.StatusNotFound)
			return
		}
		writeFaviconResponse(c, entry.data, entry.contentType)
		return
	}

	data, contentType, found := fetchFavicon(c.Request.Context(), host)
	if !found {
		storeFaviconCache(host, cachedFavicon{found: false, expiresAt: now.Add(faviconMissTTL)})
		c.Header("Cache-Control", "public, max-age=3600")
		c.Status(http.StatusNotFound)
		return
	}
	storeFaviconCache(host, cachedFavicon{
		data:        data,
		contentType: contentType,
		found:       true,
		expiresAt:   now.Add(faviconHitTTL),
	})
	writeFaviconResponse(c, data, contentType)
}

func writeFaviconResponse(c *gin.Context, data []byte, contentType string) {
	c.Header("Cache-Control", "public, max-age=86400")
	c.Header("X-Content-Type-Options", "nosniff")
	if contentType == "image/svg+xml" {
		c.Header("Content-Security-Policy", "default-src 'none'; sandbox")
	}
	c.Data(http.StatusOK, contentType, data)
}
