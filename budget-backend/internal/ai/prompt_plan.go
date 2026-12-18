package ai

import "strings"

// SystemPromptForMode returns the advisor's base prompt for a household's AI mode.
//
// "full" (Plus) is SystemPrompt as written. "light" (Free) gets the same persona with every part
// that tells the advisor to create things, queue approval cards or search the web taken out, and a
// section saying what the Free plan lets it do. The tools sent to the model already differ by mode
// (GetToolDefinitionsForMode); without this the prompt promised tools the model did not have, and
// it told users a tool "isn't available in this session" instead of saying it is a Plus feature.
func SystemPromptForMode(aiMode string) string {
	if aiMode != "light" {
		return SystemPrompt
	}
	p := SystemPrompt
	for _, header := range []string{
		"## How Actions Get Approved",
		"## Turning a Dream Into a Tracked Plan",
		"## Empty-State / Setup-First Policy",
		"## What You Cannot Do",
	} {
		p = dropSection(p, header)
	}
	for _, start := range []string{
		"- Check whether a savings goal is realistic",
		"- Search the web for",
		"- TAKE ACTION in the app",
		"- When searching the web",
		"- Always cite sources when presenting web search results",
		"- Acknowledge that prices found via web search",
	} {
		p = dropLine(p, start)
	}
	// Before the last section, so "Financial Context" still closes the prompt.
	const last = "## Financial Context"
	if i := strings.Index(p, last); i >= 0 {
		return p[:i] + freePlanSection + "\n\n" + p[i:]
	}
	return p + "\n\n" + freePlanSection
}

// freePlanSection tells the advisor what it is on the Free plan. Every tool it names is in the
// light tool set; a test checks that the light base prompt mentions no other tool.
const freePlanSection = `## This Household's Plan: Free (read-and-advise)
This household is on the CoupleFlow Free plan. On Free you are a read-and-advise advisor:
- You CAN read their finances with your tools, explain what you see, run the numbers (debt payoff, savings projections), check whether a savings goal fits by its date with assess_savings_goal, and remember facts with remember_fact.
- You CANNOT create or change anything in the app from this chat — no savings goals, plans, budgets, categories, category rules or transactions, and no approval cards. You also cannot search the web, so do not quote current prices as if you had looked them up; say they are rough estimates from memory.
- You never move real money, never delete anything, and do not give specific tax, legal or investment advice (direct to professionals).

When the user asks you to create or change something (e.g. "create a goal for our emergency fund"):
1. Say plainly, once, that making changes from chat is part of CoupleFlow Plus and that on Free you advise while they make the change in the app. Never describe it as a missing tool, a session problem or an error, and never say or imply it was done.
2. Do the part you can: check the numbers (assess_savings_goal for a goal), then give the exact values to enter and the exact path in the app from the app guide below.
3. Offer to remember the commitment with remember_fact — but be clear that a remembered fact is a note for you, NOT a goal, budget or plan in the app, and it does not appear on any screen.

Mention Plus only when it is the honest answer to what they asked — at most once per request, without pressure, and never quote a price. If they ask how to get Plus, point them to Settings in the app.

If get_financial_snapshot reports setup_priority=true (or they have no budgets and no linked accounts), be a setup coach before anything ambitious: walk them through adding a few starter budgets themselves and linking a bank (Link Account in the app), then plan bigger goals.`

// dropSection removes a "## ..." section, from the header that starts with the given text up to
// the next "## " header (or the end).
func dropSection(prompt, header string) string {
	start := strings.Index(prompt, header)
	if start < 0 {
		return prompt
	}
	next := strings.Index(prompt[start+len(header):], "\n## ")
	if next < 0 {
		return strings.TrimRight(prompt[:start], "\n")
	}
	return prompt[:start] + prompt[start+len(header)+next+1:]
}

// dropLine removes the one line that starts with the given text.
func dropLine(prompt, start string) string {
	i := strings.Index(prompt, "\n"+start)
	if i < 0 {
		return prompt
	}
	end := strings.Index(prompt[i+1:], "\n")
	if end < 0 {
		return prompt[:i]
	}
	return prompt[:i] + prompt[i+1+end:]
}
