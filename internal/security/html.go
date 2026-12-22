package security

import (
	"bytes"
	"html"
	"net/url"
	"regexp"
	"strings"
	"sync"

	"github.com/microcosm-cc/bluemonday"
	xhtml "golang.org/x/net/html"
)

var (
	policyOnce   sync.Once
	bioPolicy    *bluemonday.Policy
	postPolicy   *bluemonday.Policy
	strictPolicy *bluemonday.Policy
	multiSpaceRe = regexp.MustCompile(`\s+`)
)

func initPolicies() {
	policyOnce.Do(func() {
		bioPolicy = baseRichTextPolicy()

		postPolicy = baseRichTextPolicy()
		postPolicy.AllowElements("img")
		postPolicy.AllowAttrs("src", "alt", "title", "width", "height").OnElements("img")

		strictPolicy = bluemonday.StrictPolicy()
	})
}

func baseRichTextPolicy() *bluemonday.Policy {
	p := bluemonday.NewPolicy()
	p.AllowElements(
		"p", "br", "strong", "b", "em", "i", "u", "s", "del",
		"code", "pre", "blockquote", "ul", "ol", "li",
		"h1", "h2", "h3", "h4", "h5", "h6", "hr", "a", "span",
	)
	p.AllowAttrs("class").Globally()
	p.AllowAttrs("href", "target", "rel").OnElements("a")
	p.AllowURLSchemes("http", "https", "mailto")
	p.AllowRelativeURLs(false)
	p.RequireNoFollowOnLinks(false)
	p.RequireNoFollowOnFullyQualifiedLinks(false)
	p.AddTargetBlankToFullyQualifiedLinks(false)
	return p
}

// SanitizeBioHTML enforces the bio HTML allowlist (no <img> tags, safe link schemes,
// target="_blank" normalized to rel="noopener noreferrer").
func SanitizeBioHTML(raw string) string {
	initPolicies()
	sanitized := bioPolicy.Sanitize(raw)
	return normalizeSanitizedHTML(sanitized, false)
}

// SanitizePostHTML enforces the post HTML allowlist (allows <img> with HTTPS src only,
// safe link schemes, target="_blank" normalized to rel="noopener noreferrer").
func SanitizePostHTML(raw string) string {
	initPolicies()
	sanitized := postPolicy.Sanitize(raw)
	return normalizeSanitizedHTML(sanitized, true)
}

// HTMLToPlainText strips all HTML tags, unescapes entities, and normalizes whitespace.
func HTMLToPlainText(raw string) string {
	initPolicies()
	stripped := strictPolicy.Sanitize(raw)
	unescaped := html.UnescapeString(stripped)
	return strings.TrimSpace(multiSpaceRe.ReplaceAllString(unescaped, " "))
}

// normalizeSanitizedHTML enforces post-processing parity with sanitize-html:
// - <a> target is kept only if "_blank" (and paired with rel="noopener noreferrer")
// - <a> href rejects protocol-relative URLs and non-(http|https|mailto) schemes
// - <img> src (when images allowed) must strictly use https:// (not http:// or //)
func normalizeSanitizedHTML(input string, allowImg bool) string {
	if input == "" {
		return ""
	}
	z := xhtml.NewTokenizer(strings.NewReader(input))
	var out bytes.Buffer
	for {
		tt := z.Next()
		switch tt {
		case xhtml.ErrorToken:
			return out.String()
		case xhtml.StartTagToken, xhtml.SelfClosingTagToken:
			tok := z.Token()
			tag := strings.ToLower(tok.Data)
			switch tag {
			case "a":
				tok.Attr = normalizeAnchorAttrs(tok.Attr)
			case "img":
				if !allowImg {
					continue
				}
				tok.Attr = normalizeImgAttrs(tok.Attr)
			}
			out.WriteString(tok.String())
		default:
			out.Write(z.Raw())
		}
	}
}

func normalizeAnchorAttrs(attrs []xhtml.Attribute) []xhtml.Attribute {
	var result []xhtml.Attribute
	hasBlankTarget := false
	for _, a := range attrs {
		key := strings.ToLower(a.Key)
		switch key {
		case "href":
			val := strings.TrimSpace(a.Val)
			if isAllowedAnchorHref(val) {
				result = append(result, xhtml.Attribute{Key: "href", Val: val})
			}
		case "target":
			if a.Val == "_blank" {
				hasBlankTarget = true
			}
		case "rel":
			// Handled after checking target so target="_blank" always enforces noopener noreferrer.
		case "class":
			result = append(result, a)
		}
	}

	if hasBlankTarget {
		result = append(result,
			xhtml.Attribute{Key: "target", Val: "_blank"},
			xhtml.Attribute{Key: "rel", Val: "noopener noreferrer"},
		)
	} else {
		for _, a := range attrs {
			if strings.ToLower(a.Key) == "rel" && a.Val != "" {
				result = append(result, a)
				break
			}
		}
	}

	return result
}

func normalizeImgAttrs(attrs []xhtml.Attribute) []xhtml.Attribute {
	var result []xhtml.Attribute
	for _, a := range attrs {
		key := strings.ToLower(a.Key)
		if key == "src" {
			val := strings.TrimSpace(a.Val)
			if isHTTPSURL(val) {
				result = append(result, xhtml.Attribute{Key: "src", Val: val})
			}
			continue
		}
		result = append(result, a)
	}
	return result
}

func isAllowedAnchorHref(raw string) bool {
	if raw == "" || strings.HasPrefix(raw, "//") || HasControlChars(raw) {
		return false
	}
	u, err := url.Parse(raw)
	if err != nil {
		return false
	}
	switch strings.ToLower(u.Scheme) {
	case "http", "https":
		return u.Host != ""
	case "mailto":
		return u.Opaque != "" || u.Path != ""
	default:
		return false
	}
}

func isHTTPSURL(raw string) bool {
	if raw == "" || strings.HasPrefix(raw, "//") || HasControlChars(raw) {
		return false
	}
	u, err := url.Parse(raw)
	if err != nil {
		return false
	}
	return strings.EqualFold(u.Scheme, "https") && u.Host != ""
}
