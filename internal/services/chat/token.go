package chat

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"strings"
	"time"
)

const tokenVersion = "v1"

type ConversationTurn struct {
	U string `json:"u"`
	A string `json:"a"`
}

type conversationTokenPayload struct {
	IP    string             `json:"ip"`
	Exp   int64              `json:"exp"`
	Turns []ConversationTurn `json:"turns"`
}

func deriveSigningKey(secret string) []byte {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte("chat-token-v1"))
	return mac.Sum(nil)
}

func truncateRunes(s string, max int) string {
	runes := []rune(s)
	if len(runes) <= max {
		return s
	}
	return string(runes[:max])
}

func clampTurn(t ConversationTurn) ConversationTurn {
	return ConversationTurn{
		U: truncateRunes(t.U, MaxHistoryUserChars),
		A: truncateRunes(t.A, MaxHistoryAssistantChars),
	}
}

func SignConversationToken(turns []ConversationTurn, ipHash, secret string, now time.Time) string {
	start := 0
	if len(turns) > MaxHistoryTurns {
		start = len(turns) - MaxHistoryTurns
	}
	safeTurns := make([]ConversationTurn, 0, len(turns)-start)
	for _, t := range turns[start:] {
		safeTurns = append(safeTurns, clampTurn(t))
	}

	payload := conversationTokenPayload{
		IP:    ipHash,
		Exp:   now.Add(TokenTTL).UnixMilli(),
		Turns: safeTurns,
	}
	raw, _ := json.Marshal(payload)
	encodedPayload := base64.RawURLEncoding.EncodeToString(raw)
	signingInput := tokenVersion + "." + encodedPayload

	mac := hmac.New(sha256.New, deriveSigningKey(secret))
	mac.Write([]byte(signingInput))
	sig := base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
	return signingInput + "." + sig
}

func VerifyConversationToken(token, ipHash, secret string, now time.Time) []ConversationTurn {
	if token == "" || len(token) > MaxTokenChars {
		return nil
	}
	parts := strings.Split(token, ".")
	if len(parts) != 3 {
		return nil
	}
	version, encodedPayload, providedSig := parts[0], parts[1], parts[2]
	if version != tokenVersion || encodedPayload == "" || providedSig == "" {
		return nil
	}

	signingInput := version + "." + encodedPayload
	mac := hmac.New(sha256.New, deriveSigningKey(secret))
	mac.Write([]byte(signingInput))
	expectedSig := mac.Sum(nil)

	providedSigBytes, err := base64.RawURLEncoding.DecodeString(providedSig)
	if err != nil || !hmac.Equal(providedSigBytes, expectedSig) {
		return nil
	}

	payloadBytes, err := base64.RawURLEncoding.DecodeString(encodedPayload)
	if err != nil {
		return nil
	}

	var parsed conversationTokenPayload
	if err := json.Unmarshal(payloadBytes, &parsed); err != nil {
		return nil
	}
	if parsed.IP != ipHash || parsed.Exp <= now.UnixMilli() || parsed.Turns == nil {
		return nil
	}

	start := 0
	if len(parsed.Turns) > MaxHistoryTurns {
		start = len(parsed.Turns) - MaxHistoryTurns
	}
	verified := make([]ConversationTurn, 0, len(parsed.Turns)-start)
	for _, t := range parsed.Turns[start:] {
		verified = append(verified, clampTurn(t))
	}
	return verified
}
