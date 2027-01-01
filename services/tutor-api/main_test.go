package main

import (
	"bytes"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func signTestJWT(secret string, c Claims) string {
	h := base64.RawURLEncoding.EncodeToString([]byte(`{"alg":"HS256","typ":"JWT"}`))
	b, _ := json.Marshal(c)
	p := base64.RawURLEncoding.EncodeToString(b)
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(h + "." + p))
	return h + "." + p + "." + base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}

func TestSparkyTutorRunValidationAndAdminFree(t *testing.T) {
	mux := newMux()
	t.Setenv("AUTH_SECRET", "")
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/ready", nil))
	if rec.Code != http.StatusServiceUnavailable {
		t.Fatalf("expected 503 when AUTH_SECRET missing, got %d", rec.Code)
	}

	secret := "sparky-test-secret-0123456789abcdef"
	t.Setenv("AUTH_SECRET", secret)

	body, _ := json.Marshal(TutorRunRequest{
		ProjectID: "p1", TaskID: "t1", Language: "python", Level: "beginner",
		Mode: "solution", Question: "How do I sum expenses?",
	})

	memberTok := signTestJWT(secret, Claims{Sub: "u1", Role: "member", Exp: time.Now().Add(time.Minute).Unix()})
	req := httptest.NewRequest(http.MethodPost, "/api/runs/validate", bytes.NewReader(body))
	req.Header.Set("Authorization", "Bearer "+memberTok)
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", rec.Code)
	}
	var memberResp struct{ Ledger AssistLedgerEntry `json:"ledger"` }
	_ = json.Unmarshal(rec.Body.Bytes(), &memberResp)
	if memberResp.Ledger.CreditsUsed != 3 || !memberResp.Ledger.AddsDebt {
		t.Fatalf("expected 3 credits + debt for solution reveal, got %+v", memberResp.Ledger)
	}

	adminTok := signTestJWT(secret, Claims{Sub: "a1", Role: "admin", Exp: time.Now().Add(time.Minute).Unix()})
	req = httptest.NewRequest(http.MethodPost, "/api/runs/validate", bytes.NewReader(body))
	req.Header.Set("Authorization", "Bearer "+adminTok)
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	var adminResp struct{ Ledger AssistLedgerEntry `json:"ledger"` }
	_ = json.Unmarshal(rec.Body.Bytes(), &adminResp)
	if adminResp.Ledger.CreditsUsed != 0 {
		t.Fatalf("expected 0 credits for admin_free, got %+v", adminResp.Ledger)
	}
}
