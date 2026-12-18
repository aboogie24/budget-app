package ai

import (
	"regexp"
	"strings"
	"testing"
)

func TestSystemPromptForMode_FullIsUnchanged(t *testing.T) {
	for _, mode := range []string{"full", ""} {
		if got := SystemPromptForMode(mode); got != SystemPrompt {
			t.Fatalf("mode %q: full prompt must be SystemPrompt as written", mode)
		}
	}
}

// Every tool the light base prompt names must be one the light mode really has. (The app guide,
// shared by both plans, is not covered here.)
func TestSystemPromptForMode_LightNamesOnlyItsOwnTools(t *testing.T) {
	light := map[string]bool{}
	for _, tool := range GetToolDefinitionsForMode("light") {
		light[tool.Name] = true
	}
	// Every tool name of the full set, plus web_search (only in the list when a key is configured).
	all := map[string]bool{"web_search": true}
	for _, tool := range GetToolDefinitions() {
		all[tool.Name] = true
	}
	prompt := SystemPromptForMode("light")
	for _, word := range regexp.MustCompile(`[a-z]+(_[a-z]+)+`).FindAllString(prompt, -1) {
		if all[word] && !light[word] {
			t.Errorf("light prompt names %q, which the Free plan does not have", word)
		}
	}
	for _, need := range []string{"assess_savings_goal", "remember_fact"} {
		if !strings.Contains(prompt, need) {
			t.Errorf("light prompt should name %s", need)
		}
	}
}

func TestSystemPromptForMode_LightDropsPlusOnlyParts(t *testing.T) {
	prompt := SystemPromptForMode("light")
	for _, gone := range []string{
		"## How Actions Get Approved",
		"## Turning a Dream Into a Tracked Plan",
		"## Empty-State / Setup-First Policy",
		"## What You Cannot Do",
		"TAKE ACTION in the app",
		"pending_approval",
		"Search the web for",
		"When searching the web",
	} {
		if strings.Contains(prompt, gone) {
			t.Errorf("light prompt still has %q", gone)
		}
	}
	// The section headers are matched by text: if one is renamed in SystemPrompt this fails here,
	// instead of the Free prompt quietly keeping a Plus-only section.
	for _, header := range []string{
		"## How Actions Get Approved",
		"## Turning a Dream Into a Tracked Plan",
		"## Empty-State / Setup-First Policy",
		"## What You Cannot Do",
	} {
		if !strings.Contains(SystemPrompt, header) {
			t.Errorf("SystemPrompt no longer has %q; update SystemPromptForMode", header)
		}
	}
}

func TestSystemPromptForMode_LightKeepsTheRest(t *testing.T) {
	prompt := SystemPromptForMode("light")
	for _, kept := range []string{
		"You are CoupleFlow AI",
		"## The CoupleFlow Method (5 Levels)",
		"## What You Can Do",
		"- Remember important facts about the couple",
		"## Debt Categories",
		"## Household Scope (Me vs Household)",
		"## Response Guidelines",
		"- If data is missing or unclear, ask rather than assume",
		"## This Household's Plan: Free",
		"part of CoupleFlow Plus",
		"setup_priority=true",
	} {
		if !strings.Contains(prompt, kept) {
			t.Errorf("light prompt lost %q", kept)
		}
	}
	if !strings.HasSuffix(prompt, "never make up figures.") {
		t.Error("light prompt should still end with the Financial Context section")
	}
	if strings.Contains(prompt, "\n\n\n") {
		t.Error("light prompt has a blank gap where a section was removed")
	}
	if i, j := strings.Index(prompt, "## This Household's Plan: Free"), strings.Index(prompt, "## Financial Context"); i < 0 || j < i {
		t.Error("the Free plan section should come before Financial Context")
	}
}

func TestDropSectionAndLine(t *testing.T) {
	p := "intro\n\n## A\none\n\n## B\ntwo\n- x: 1\n- y: 2\n\n## C\nthree"
	if got, want := dropSection(p, "## B"), "intro\n\n## A\none\n\n## C\nthree"; got != want {
		t.Errorf("dropSection middle: %q", got)
	}
	if got, want := dropSection(p, "## C"), "intro\n\n## A\none\n\n## B\ntwo\n- x: 1\n- y: 2"; got != want {
		t.Errorf("dropSection last: %q", got)
	}
	if got := dropSection(p, "## Z"); got != p {
		t.Errorf("dropSection missing: %q", got)
	}
	if got, want := dropLine(p, "- x"), "intro\n\n## A\none\n\n## B\ntwo\n- y: 2\n\n## C\nthree"; got != want {
		t.Errorf("dropLine: %q", got)
	}
	if got := dropLine(p, "- z"); got != p {
		t.Errorf("dropLine missing: %q", got)
	}
}
