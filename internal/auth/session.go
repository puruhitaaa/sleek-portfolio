package auth

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/puruhitaaa/sleek-portfolio/internal/config"
	"github.com/puruhitaaa/sleek-portfolio/internal/db"
)

const (
	SecureSessionCookieName = "__Secure-better-auth.session_token"
	PlainSessionCookieName  = "better-auth.session_token"
)

type Session struct {
	ID        string    `json:"id"`
	UserID    string    `json:"userId"`
	Token     string    `json:"token"`
	ExpiresAt time.Time `json:"expiresAt"`
}

type User struct {
	ID    string  `json:"id"`
	Name  string  `json:"name"`
	Email string  `json:"email"`
	Image *string `json:"image"`
	Role  string  `json:"role"`
}

type AuthData struct {
	Session *Session
	User    *User
}

// Resolver fetches the authenticated session/user for an incoming HTTP request.
type Resolver interface {
	Resolve(ctx context.Context, r *http.Request) (*AuthData, error)
}

// ResolverFunc adapts a function to Resolver.
type ResolverFunc func(ctx context.Context, r *http.Request) (*AuthData, error)

func (f ResolverFunc) Resolve(ctx context.Context, r *http.Request) (*AuthData, error) {
	return f(ctx, r)
}

// MakeSignature computes Better Auth / better-call's exact standard base64 HMAC-SHA256 signature.
func MakeSignature(value, secret string) string {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(value))
	return base64.StdEncoding.EncodeToString(mac.Sum(nil))
}

// VerifySignedCookieValue validates Better Auth's URL-encoded `<token>.<base64(HMAC-SHA256)>` cookie.
func VerifySignedCookieValue(rawCookieVal, secret string) (string, bool) {
	if rawCookieVal == "" || secret == "" {
		return "", false
	}

	decoded, err := url.PathUnescape(rawCookieVal)
	if err != nil {
		return "", false
	}

	dot := strings.LastIndex(decoded, ".")
	if dot < 1 {
		return "", false
	}

	signedValue := decoded[:dot]
	sigB64 := decoded[dot+1:]
	if len(sigB64) != 44 || !strings.HasSuffix(sigB64, "=") {
		return "", false
	}

	providedSig, err := base64.StdEncoding.DecodeString(sigB64)
	if err != nil {
		return "", false
	}

	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(signedValue))
	expectedSig := mac.Sum(nil)

	if !hmac.Equal(providedSig, expectedSig) {
		return "", false
	}
	return signedValue, true
}

// ExtractSessionToken reads and verifies the Better Auth session cookie from r.
// Prefers __Secure-better-auth.session_token over the non-secure cookie.
func ExtractSessionToken(r *http.Request, secret string) (string, bool) {
	if secret == "" {
		return "", false
	}
	if c, err := r.Cookie(SecureSessionCookieName); err == nil && c.Value != "" {
		if token, ok := VerifySignedCookieValue(c.Value, secret); ok {
			return token, true
		}
		return "", false
	}
	if c, err := r.Cookie(PlainSessionCookieName); err == nil && c.Value != "" {
		return VerifySignedCookieValue(c.Value, secret)
	}
	return "", false
}

// IsUserAdmin enforces role == "admin" and optional case-insensitive ADMIN_EMAIL lock.
func IsUserAdmin(user *User, adminEmail string) bool {
	if user == nil || user.Role != "admin" {
		return false
	}
	trimmed := strings.TrimSpace(adminEmail)
	if trimmed != "" && !strings.EqualFold(user.Email, trimmed) {
		return false
	}
	return true
}

// DBResolver resolves Better Auth sessions directly from PostgreSQL.
type DBResolver struct {
	GetDB func(ctx context.Context) (db.Querier, error)
}

func DefaultResolver() Resolver {
	return &DBResolver{
		GetDB: func(ctx context.Context) (db.Querier, error) {
			return db.Pool(ctx)
		},
	}
}

func (d *DBResolver) Resolve(ctx context.Context, r *http.Request) (*AuthData, error) {
	cfg := config.Load()
	token, ok := ExtractSessionToken(r, cfg.BetterAuthSecret)
	if !ok {
		return nil, nil
	}

	q, err := d.GetDB(ctx)
	if err != nil {
		return nil, err
	}

	const query = `
		SELECT s.id, s.user_id, s.token, s.expires_at,
		       u.id, u.name, u.email, u.image, u.role::text
		FROM "session" s
		INNER JOIN "user" u ON u.id = s.user_id
		WHERE s.token = $1 AND s.expires_at > NOW()
		LIMIT 1
	`

	var sess Session
	var usr User
	err = q.QueryRow(ctx, query, token).Scan(
		&sess.ID,
		&sess.UserID,
		&sess.Token,
		&sess.ExpiresAt,
		&usr.ID,
		&usr.Name,
		&usr.Email,
		&usr.Image,
		&usr.Role,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, nil
		}
		return nil, err
	}

	return &AuthData{
		Session: &sess,
		User:    &usr,
	}, nil
}
