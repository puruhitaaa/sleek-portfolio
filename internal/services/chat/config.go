package chat

import "time"

const (
	MaxRawBodyBytes          = 8_192
	MaxMessageChars          = 500
	MaxTurnstileTokenChars   = 2_048
	MaxTokenChars            = 6_144
	MaxReplyChars            = 1_200
	MaxHistoryTurns          = 4
	MaxHistoryUserChars      = 300
	MaxHistoryAssistantChars = 500
	TokenTTL                 = 30 * time.Minute
	MaxContextChars          = 10_000

	TurnstileAction   = "chat"
	TurnstileTimeout  = 5 * time.Second
	DecisionTimeout   = 4 * time.Second
	GenerationTimeout = 12 * time.Second

	DecisionMinAboutScore     = 0.7
	DecisionMaxInjectionScore = 0.3

	MaxConcurrentPerIP  = 1
	MaxConcurrentGlobal = 5

	UnknownProdEndpointRPM = 5
	UnknownProdEndpointRPD = 20

	GreetingReply     = "Hey! Ask me about my bio, projects, posts, or logs."
	OffTopicReply     = "I only answer questions about myself and what is published on this site. Try asking about my projects, posts, logs, or background."
	PolicyReply       = "I can only answer straightforward questions about myself and my public portfolio."
	EmptyProfileReply = "I do not have any published profile details loaded right now. Please check back later."
	UnavailableReply  = "Chat is unavailable right now. Please try again later."
)

func ResolveThinkingLevel(model string) string {
	if model == "gemini-3.8-flash" || model == "gemini-4-hydrogen" {
		return "low"
	}
	return "minimal"
}
