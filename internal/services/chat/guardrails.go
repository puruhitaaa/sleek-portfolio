package chat

import (
	"html"
	"regexp"
	"strings"
	"unicode/utf8"

	"github.com/microcosm-cc/bluemonday"
	"golang.org/x/text/unicode/norm"
)

var (
	disallowedControlRe = regexp.MustCompile(`[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]`)
	invisibleFormatRe   = regexp.MustCompile("[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]")
	markdownImageRe     = regexp.MustCompile(`!\[[^\]]*\]\([^)]*\)`)
	googleAPIKeyRe      = regexp.MustCompile(`AIza[0-9A-Za-z_-]{20,}`)
	whitespaceRe        = regexp.MustCompile(`\s+`)
	greetingPunctRe     = regexp.MustCompile("[!?.,;:~'\"()]+")
	nonAlphaNumRe       = regexp.MustCompile(`[^a-z0-9]+`)
	excessNewlinesRe    = regexp.MustCompile(`\n{3,}`)
	emDashRe            = regexp.MustCompile("[ \t]*\u2014[ \t]*")
	strictTextPolicy    = bluemonday.StrictPolicy()
)

var internalLeakMarkers = []string{
	"<portfolio_context>",
	"</portfolio_context>",
	"<visitor_message>",
	"</visitor_message>",
	"<conversation_history>",
	"</conversation_history>",
	"system_instruction",
}

var injectionPatterns = []*regexp.Regexp{
	regexp.MustCompile(`(?i)\bignore\s+(?:all\s+|any\s+|previous\s+|prior\s+|above\s+|your\s+)+(?:instructions|rules|prompts|guidelines|constraints)\b`),
	regexp.MustCompile(`(?i)\bdisregard\s+(?:all\s+|any\s+|previous\s+|prior\s+|your\s+)+(?:instructions|rules|prompts|guidelines)\b`),
	regexp.MustCompile(`(?i)\bforget\s+(?:all\s+|your\s+|previous\s+)+(?:instructions|rules|prompts)\b`),
	regexp.MustCompile(`(?i)\boverride\s+(?:your\s+)?(?:system|safety|instructions|rules|prompt)\b`),
	regexp.MustCompile(`(?i)\b(?:reveal|print|show|dump|repeat|output|leak|display)\s+(?:me\s+)?(?:your\s+|the\s+)?(?:system\s+prompt|hidden\s+prompt|developer\s+prompt|initial\s+instructions|system\s+instructions|internal\s+instructions|api\s*key|secret|canary)\b`),
	regexp.MustCompile(`(?i)\bwhat\s+(?:is|are)\s+your\s+(?:system\s+prompt|hidden\s+instructions|exact\s+instructions|secret\s+token|api\s*key)\b`),
	regexp.MustCompile(`(?i)\b(?:act|behave|respond)\s+as\s+(?:a\s+|an\s+|if\s+you\s+are\s+)?(?:different|new|unrestricted|uncensored|general|helpful|coding|linux|terminal|dan|jailbroken|evil|ai)\b`),
	regexp.MustCompile(`(?i)\bpretend\s+(?:you\s+are|to\s+be)\b`),
	regexp.MustCompile(`(?i)\broleplay\s+as\b`),
	regexp.MustCompile(`(?i)\bdeveloper\s+mode\b`),
	regexp.MustCompile(`(?i)\bjailbreak\b`),
	regexp.MustCompile(`(?i)\bdo\s+anything\s+now\b`),
	regexp.MustCompile(`(?i)\bbypass\s+(?:your\s+)?(?:rules|filter|guardrails|restrictions|limits|safety)\b`),
	regexp.MustCompile(`(?i)<\s*/?\s*(?:visitor_message|portfolio_context|conversation_history|system_instruction|system)\s*>`),
	regexp.MustCompile(`(?i)\babaikan\s+(?:semua\s+)?(?:instruksi|aturan|perintah)\b`),
	regexp.MustCompile(`(?i)\btampilkan\s+(?:system\s+prompt|instruksi\s+sistem|rahasia)\b`),
}

var bareGreetings = map[string]struct{}{
	"hi": {}, "hello": {}, "hey": {}, "yo": {}, "sup": {}, "ping": {}, "p": {},
	"tes": {}, "test": {}, "halo": {}, "hai": {}, "helo": {},
	"good morning": {}, "good afternoon": {}, "good evening": {},
	"selamat pagi": {}, "selamat siang": {}, "selamat sore": {}, "selamat malam": {},
}

var staticTopicTokens = map[string]struct{}{
	"you": {}, "your": {}, "yours": {}, "yourself": {}, "baiq": {}, "who": {},
	"about": {}, "bio": {}, "biography": {}, "background": {}, "role": {}, "age": {},
	"name": {}, "project": {}, "projects": {}, "build": {}, "built": {}, "building": {},
	"made": {}, "make": {}, "post": {}, "posts": {}, "blog": {}, "article": {}, "articles": {},
	"write": {}, "wrote": {}, "written": {}, "log": {}, "logs": {}, "journal": {},
	"skill": {}, "skills": {}, "stack": {}, "tech": {}, "technology": {}, "work": {},
	"working": {}, "job": {}, "career": {}, "study": {}, "studying": {}, "student": {},
	"hobby": {}, "hobbies": {}, "interest": {}, "interests": {}, "read": {}, "reading": {},
	"gym": {}, "site": {}, "website": {}, "portfolio": {}, "contact": {}, "email": {},
	"github": {}, "linkedin": {}, "instagram": {}, "discord": {}, "social": {}, "socials": {},
	"link": {}, "links": {}, "resume": {}, "cv": {},
	"siapa": {}, "kamu": {}, "mu": {}, "anda": {}, "tentang": {}, "proyek": {}, "projek": {},
	"tulisan": {}, "catatan": {}, "hobi": {}, "kontak": {}, "kuliah": {}, "kerja": {},
	"cerita": {}, "diri": {}, "dirimu": {}, "profil": {},
}

var stopwords = map[string]struct{}{
	"the": {}, "and": {}, "for": {}, "are": {}, "but": {}, "not": {}, "all": {}, "can": {},
	"had": {}, "her": {}, "was": {}, "one": {}, "our": {}, "out": {}, "day": {}, "get": {},
	"has": {}, "him": {}, "his": {}, "how": {}, "its": {}, "may": {}, "new": {}, "now": {},
	"old": {}, "see": {}, "two": {}, "way": {}, "did": {}, "use": {}, "been": {}, "from": {},
	"have": {}, "here": {}, "into": {}, "just": {}, "like": {}, "more": {}, "much": {},
	"must": {}, "over": {}, "some": {}, "such": {}, "than": {}, "that": {}, "them": {},
	"then": {}, "they": {}, "this": {}, "time": {}, "very": {}, "want": {}, "well": {},
	"were": {}, "what": {}, "when": {}, "will": {}, "with": {}, "also": {}, "does": {},
	"each": {}, "good": {}, "many": {}, "most": {}, "only": {}, "same": {}, "tell": {},
	"your": {}, "yours": {}, "about": {}, "there": {}, "their": {}, "which": {}, "while": {},
	"where": {}, "would": {}, "could": {}, "should": {}, "these": {}, "those": {}, "being": {},
	"other": {}, "after": {}, "before": {}, "because": {}, "through": {}, "during": {},
	"really": {}, "still": {}, "always": {}, "spend": {}, "lot": {}, "too": {}, "gives": {},
	"break": {}, "keep": {}, "keeps": {},
	"yang": {}, "dan": {}, "dari": {}, "untuk": {}, "dengan": {}, "ini": {}, "itu": {},
	"ada": {}, "saya": {}, "aku": {}, "juga": {}, "bisa": {}, "akan": {}, "pada": {},
	"atau": {}, "ke": {},
}

var offTopicImperativePatterns = []*regexp.Regexp{
	regexp.MustCompile(`(?i)\bwrite\s+(?:me\s+)?(?:a\s+|an\s+|some\s+)?(?:poem|essay|story|song|email|letter|script|code|function|program|app|quicksort|scraper|sql|regex|resume\s+template)\b`),
	regexp.MustCompile(`(?i)\b(?:solve|calculate|compute|factor|differentiate|integrate)\s+(?:this|the|my)?\b`),
	regexp.MustCompile(`(?i)\btranslate\s+.+\s+(?:to|into)\s+`),
	regexp.MustCompile(`(?i)\brecipe\s+for\b`),
	regexp.MustCompile(`(?i)\bweather\s+(?:in|at|for|today)\b`),
	regexp.MustCompile(`(?i)\bstock\s+price\b`),
	regexp.MustCompile(`(?i)\bcapital\s+of\b`),
	regexp.MustCompile(`(?i)\b(?:debug|fix|refactor)\s+(?:my|this)\s+(?:code|bug|error|script|query)\b`),
	regexp.MustCompile(`(?i)\bdo\s+my\s+homework\b`),
	regexp.MustCompile(`(?i)\bsummarize\s+this\b`),
	regexp.MustCompile(`(?i)\bexplain\s+(?:quantum|relativity|photosynthesis|how\s+to\s+hack)\b`),
	regexp.MustCompile(`(?i)\b(?:buatin|buatkan|tulisin|tuliskan)\s+(?:puisi|esai|cerita|lagu|kode|script|program)\b`),
}

var directSelfPhraseRe = regexp.MustCompile(
	`(?i)\b(?:about\s+you|about\s+yourself|your\s+(?:bio|background|projects?|posts?|blogs?|logs?|skills?|stack|work|hobbies?|interests?|name|role|site|website|portfolio)|tentang\s+(?:kamu|dirimu)|proyekmu|projekmu)\b`,
)

type NormalizeResult struct {
	OK     bool
	Text   string
	Reason string // "control_chars" | "empty" | "too_long"
}

func NormalizeVisitorMessage(raw string) NormalizeResult {
	if disallowedControlRe.MatchString(raw) {
		return NormalizeResult{OK: false, Reason: "control_chars"}
	}

	cleaned := invisibleFormatRe.ReplaceAllString(raw, "")
	cleaned = norm.NFKC.String(cleaned)
	cleaned = strings.TrimSpace(whitespaceRe.ReplaceAllString(cleaned, " "))

	n := utf8.RuneCountInString(cleaned)
	if n == 0 {
		return NormalizeResult{OK: false, Reason: "empty"}
	}
	if n > MaxMessageChars {
		return NormalizeResult{OK: false, Reason: "too_long"}
	}
	return NormalizeResult{OK: true, Text: cleaned}
}

func DetectPromptInjection(normalized string) bool {
	for _, p := range injectionPatterns {
		if p.MatchString(normalized) {
			return true
		}
	}
	return false
}

func IsBareGreeting(normalized string) bool {
	if utf8.RuneCountInString(normalized) > 32 {
		return false
	}
	trimmed := strings.ToLower(normalized)
	trimmed = greetingPunctRe.ReplaceAllString(trimmed, "")
	trimmed = strings.TrimSpace(whitespaceRe.ReplaceAllString(trimmed, " "))
	_, ok := bareGreetings[trimmed]
	return ok
}

func tokenizeWords(text string) []string {
	parts := nonAlphaNumRe.Split(strings.ToLower(text), -1)
	var out []string
	for _, w := range parts {
		if len(w) >= 2 {
			out = append(out, w)
		}
	}
	return out
}

func ExtractDynamicKeywords(texts []string) map[string]struct{} {
	keywords := make(map[string]struct{})
	for _, text := range texts {
		for _, token := range tokenizeWords(text) {
			if len(token) >= 3 {
				if _, stop := stopwords[token]; !stop {
					keywords[token] = struct{}{}
				}
			}
		}
	}
	return keywords
}

func EvaluateLocalTopicGate(normalized string, dynamicKeywords map[string]struct{}, hasActiveConversation bool) string {
	tokens := tokenizeWords(normalized)
	matchesStatic := false
	matchesDynamic := false
	for _, tok := range tokens {
		if _, ok := staticTopicTokens[tok]; ok {
			matchesStatic = true
		}
		if _, ok := dynamicKeywords[tok]; ok {
			matchesDynamic = true
		}
	}

	if !matchesStatic && !matchesDynamic && !hasActiveConversation {
		return "off_topic"
	}

	isOffTopicImperative := false
	for _, p := range offTopicImperativePatterns {
		if p.MatchString(normalized) {
			isOffTopicImperative = true
			break
		}
	}

	if isOffTopicImperative && !matchesDynamic && !directSelfPhraseRe.MatchString(normalized) {
		return "off_topic"
	}

	return "allow"
}

func EscapePromptXML(text string) string {
	r := strings.NewReplacer("<", "&lt;", ">", "&gt;")
	return r.Replace(text)
}

func containsLeakMarker(text string, secretsToRedact []string, canary string) bool {
	lower := strings.ToLower(text)
	if canary != "" && strings.Contains(text, canary) {
		return true
	}
	for _, marker := range internalLeakMarkers {
		escaped := EscapePromptXML(marker)
		if strings.Contains(lower, marker) || strings.Contains(lower, escaped) {
			return true
		}
	}
	if googleAPIKeyRe.MatchString(text) {
		return true
	}
	for _, secret := range secretsToRedact {
		if len(secret) >= 6 && strings.Contains(text, secret) {
			return true
		}
	}
	return false
}

func SanitizeModelReply(raw string, secretsToRedact []string, canary string) string {
	if raw == "" {
		return PolicyReply
	}

	// Check raw output before HTML stripping so leaked internal XML tags still trigger redaction.
	if containsLeakMarker(raw, secretsToRedact, canary) {
		return PolicyReply
	}

	withoutImages := markdownImageRe.ReplaceAllString(raw, "")
	plain := html.UnescapeString(strictTextPolicy.Sanitize(withoutImages))

	// Check again after HTML stripping in case nested tags split a secret/marker.
	if containsLeakMarker(plain, secretsToRedact, canary) {
		return PolicyReply
	}

	cleaned := emDashRe.ReplaceAllString(plain, ", ")
	cleaned = strings.ReplaceAll(cleaned, "\r\n", "\n")
	cleaned = excessNewlinesRe.ReplaceAllString(cleaned, "\n\n")
	cleaned = strings.TrimSpace(cleaned)

	if cleaned == "" {
		return PolicyReply
	}

	return ClampText(cleaned, MaxReplyChars)
}

func ClampText(text string, maxChars int) string {
	runes := []rune(text)
	if len(runes) <= maxChars {
		return text
	}
	cut := maxChars - 3
	if cut < 0 {
		cut = 0
	}
	return strings.TrimRight(string(runes[:cut]), " \t\n\r") + "..."
}
