package main

import (
	"fmt"
	"strings"
)

var allowedLanguages = map[string]bool{
	"python": true, "go": true, "rust": true, "java": true, "cpp": true,
	"sql": true, "javascript": true, "typescript": true, "html/css": true, "react": true,
}

var allowedLevels = map[string]bool{
	"beginner": true, "intermediate": true, "advanced": true,
}

var allowedModes = map[string]bool{
	"hint": true, "explain": true, "solution": true,
}

type TutorRunRequest struct {
	ProjectID string `json:"project_id"`
	TaskID    string `json:"task_id"`
	Language  string `json:"language"`
	Level     string `json:"level"`
	Mode      string `json:"mode"`
	Question  string `json:"question"`
	CodeDraft string `json:"code_draft"`
}

type AssistLedgerEntry struct {
	Action      string `json:"action"`
	CreditsUsed int    `json:"credits_used"`
	AddsDebt    bool   `json:"adds_debt"`
}

func validateTutorRun(req TutorRunRequest, isAdmin bool) (AssistLedgerEntry, error) {
	if strings.TrimSpace(req.ProjectID) == "" || strings.TrimSpace(req.TaskID) == "" {
		return AssistLedgerEntry{}, fmt.Errorf("project_id and task_id are required")
	}
	lang := strings.ToLower(strings.TrimSpace(req.Language))
	if !allowedLanguages[lang] {
		return AssistLedgerEntry{}, fmt.Errorf("unsupported language %q", req.Language)
	}
	lvl := strings.ToLower(strings.TrimSpace(req.Level))
	if !allowedLevels[lvl] {
		return AssistLedgerEntry{}, fmt.Errorf("unsupported level %q", req.Level)
	}
	mode := strings.ToLower(strings.TrimSpace(req.Mode))
	if !allowedModes[mode] {
		return AssistLedgerEntry{}, fmt.Errorf("mode must be hint, explain, or solution")
	}
	q := strings.TrimSpace(req.Question)
	if q == "" || len(q) > 4000 {
		return AssistLedgerEntry{}, fmt.Errorf("question must be between 1 and 4000 chars")
	}
	if len(req.CodeDraft) > 64000 {
		return AssistLedgerEntry{}, fmt.Errorf("code_draft exceeds 64KB limit")
	}

	cost := 1
	addsDebt := false
	if mode == "explain" {
		cost = 2
	} else if mode == "solution" {
		cost = 3
		addsDebt = true
	}
	if isAdmin {
		cost = 0
	}
	return AssistLedgerEntry{Action: mode, CreditsUsed: cost, AddsDebt: addsDebt}, nil
}
