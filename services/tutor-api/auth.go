package main

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"strings"
	"time"
)

var roleOrder = map[string]int{"viewer": 1, "member": 2, "admin": 3}

type Claims struct {
	Sub  string `json:"sub"`
	Role string `json:"role"`
	Exp  int64  `json:"exp"`
}

func authSecret() ([]byte, error) {
	s := strings.TrimSpace(os.Getenv("AUTH_SECRET"))
	if len(s) < 32 {
		return nil, errors.New("AUTH_SECRET must be set to at least 32 characters")
	}
	return []byte(s), nil
}

func hasMinRole(role, required string) bool {
	rv, ok1 := roleOrder[role]
	qv, ok2 := roleOrder[required]
	return ok1 && ok2 && rv >= qv
}

func verifyJWT(token string, now time.Time) (*Claims, int, string) {
	secret, err := authSecret()
	if err != nil {
		return nil, http.StatusServiceUnavailable, err.Error()
	}
	parts := strings.Split(token, ".")
	if len(parts) != 3 {
		return nil, http.StatusUnauthorized, "malformed token"
	}
	hdrB, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil {
		return nil, http.StatusUnauthorized, "invalid header"
	}
	var hdr struct{ Alg string `json:"alg"` }
	if err := json.Unmarshal(hdrB, &hdr); err != nil || hdr.Alg != "HS256" {
		return nil, http.StatusUnauthorized, "unsupported algorithm"
	}
	mac := hmac.New(sha256.New, secret)
	mac.Write([]byte(parts[0] + "." + parts[1]))
	sig, err := base64.RawURLEncoding.DecodeString(parts[2])
	if err != nil || !hmac.Equal(mac.Sum(nil), sig) {
		return nil, http.StatusUnauthorized, "invalid signature"
	}
	bodyB, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return nil, http.StatusUnauthorized, "invalid payload"
	}
	var c Claims
	if err := json.Unmarshal(bodyB, &c); err != nil {
		return nil, http.StatusUnauthorized, "invalid claims"
	}
	if c.Sub == "" || c.Exp <= now.Unix() {
		return nil, http.StatusUnauthorized, "invalid or expired claims"
	}
	if _, ok := roleOrder[c.Role]; !ok {
		return nil, http.StatusForbidden, "unknown role"
	}
	return &c, http.StatusOK, ""
}
