package mcpserver

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log"
	"net/http"
	"strings"
	"time"

	"github.com/aboogie/budget-backend/middleware"
)

// Protocol revisions this server answers, newest first. It implements the
// initialize handshake of these revisions with plain JSON responses: no
// sessions, no SSE stream, tools only.
var supportedProtocolVersions = []string{"2025-11-25", "2025-06-18", "2025-03-26"}

// With no MCP-Protocol-Version header the specification says to assume this one.
const assumedProtocolVersion = "2025-03-26"

const (
	serverName    = "coupleflow"
	serverVersion = "1.0.0"

	maxRequestBody = 1 << 20
	// The assistant gives a call 60 seconds; stop well before that.
	callTimeout = 25 * time.Second
)

const serverInstructions = "Read-only view of one CoupleFlow household: bank balances, transactions, budgets and bills. " +
	"Each row says whose it is. A partner's rows appear only where that partner shares them. " +
	"Data is as fresh as the last bank sync. Nothing here can change data."

const writeServerInstructions = "One CoupleFlow household: bank balances, transactions, budgets, bills and savings goals, " +
	"with tools that change some of them. Each row says whose it is. A partner's rows appear only where that partner shares them. " +
	"Data is as fresh as the last bank sync. Only make a change the person asked for, and say what you changed. " +
	"Some tools apply at once; tools whose description says they propose a change only take effect after the person approves " +
	"the proposal in the CoupleFlow app (use get_proposals to see whether they did). Nothing here deletes data. " +
	"Every change and proposal is recorded with this token's name and shown to the person in the app."

// JSON-RPC error codes.
const (
	codeParseError     = -32700
	codeInvalidRequest = -32600
	codeMethodNotFound = -32601
	codeInvalidParams  = -32602
	codeInternalError  = -32603
)

type rpcRequest struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id,omitempty"`
	Method  string          `json:"method"`
	Params  json.RawMessage `json:"params,omitempty"`
}

type rpcError struct {
	Code    int         `json:"code"`
	Message string      `json:"message"`
	Data    interface{} `json:"data,omitempty"`
}

type rpcResponse struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id"`
	Result  interface{}     `json:"result,omitempty"`
	Error   *rpcError       `json:"error,omitempty"`
}

func isSupportedVersion(v string) bool {
	for _, s := range supportedProtocolVersions {
		if s == v {
			return true
		}
	}
	return false
}

// bearerToken extracts the token of an "Authorization: Bearer <token>" header.
func bearerToken(r *http.Request) string {
	h := r.Header.Get("Authorization")
	if len(h) < 7 || !strings.EqualFold(h[:7], "bearer ") {
		return ""
	}
	return strings.TrimSpace(h[7:])
}

func unauthorized(w http.ResponseWriter) {
	w.Header().Set("WWW-Authenticate", `Bearer realm="coupleflow-mcp"`)
	http.Error(w, "Unauthorized", http.StatusUnauthorized)
}

func writeRPC(w http.ResponseWriter, status int, id json.RawMessage, result interface{}, rpcErr *rpcError) {
	if len(id) == 0 {
		id = json.RawMessage("null")
	}
	resp := rpcResponse{JSONRPC: "2.0", ID: id, Error: rpcErr}
	if rpcErr == nil {
		resp.Result = result
	}
	writeJSON(w, status, resp)
}

// Handler is the /mcp endpoint.
//
// Who the caller is, and whether it may change data, comes from the token alone. No header, query
// parameter or tool argument can name a user or a household.
func Handler() http.Handler {
	return http.HandlerFunc(serveMCP)
}

func serveMCP(w http.ResponseWriter, r *http.Request) {
	// A browser page on another site must not be able to drive this endpoint.
	// Server-side clients send no Origin and are not affected.
	if origin := r.Header.Get("Origin"); origin != "" && !middleware.OriginAllowed(origin) {
		http.Error(w, "Origin not allowed", http.StatusForbidden)
		return
	}

	raw := bearerToken(r)
	if raw == "" {
		unauthorized(w)
		return
	}
	conn, err := dbPool()
	if err != nil {
		http.Error(w, "DB connection error", http.StatusInternalServerError)
		return
	}
	who, err := AuthenticateToken(r.Context(), conn, raw)
	if err != nil {
		log.Printf("mcp: token lookup error: %v", err)
		http.Error(w, "Internal error", http.StatusInternalServerError)
		return
	}
	if who == nil {
		unauthorized(w)
		return
	}

	if r.Method != http.MethodPost {
		// No server-to-client stream and no sessions to end.
		w.Header().Set("Allow", "POST")
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	if v := r.Header.Get("MCP-Protocol-Version"); v != "" && !isSupportedVersion(v) {
		writeRPC(w, http.StatusBadRequest, nil, nil, &rpcError{
			Code: codeInvalidRequest, Message: "Unsupported protocol version",
			Data: map[string]interface{}{"supported": supportedProtocolVersions, "requested": v},
		})
		return
	}

	body, err := io.ReadAll(io.LimitReader(r.Body, maxRequestBody+1))
	if err != nil || len(body) > maxRequestBody {
		writeRPC(w, http.StatusBadRequest, nil, nil, &rpcError{Code: codeInvalidRequest, Message: "Request body too large or unreadable"})
		return
	}
	body = bytes.TrimSpace(body)
	if len(body) > 0 && body[0] == '[' {
		writeRPC(w, http.StatusBadRequest, nil, nil, &rpcError{Code: codeInvalidRequest, Message: "Batch requests are not supported"})
		return
	}
	var req rpcRequest
	if json.Unmarshal(body, &req) != nil {
		writeRPC(w, http.StatusBadRequest, nil, nil, &rpcError{Code: codeParseError, Message: "Parse error"})
		return
	}
	if req.JSONRPC != "2.0" {
		writeRPC(w, http.StatusBadRequest, req.ID, nil, &rpcError{Code: codeInvalidRequest, Message: "Not a JSON-RPC 2.0 message"})
		return
	}

	// A notification (notifications/initialized, notifications/cancelled, ...)
	// or a client response: nothing to answer.
	if len(req.ID) == 0 || string(req.ID) == "null" || req.Method == "" {
		w.WriteHeader(http.StatusAccepted)
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), callTimeout)
	defer cancel()

	switch req.Method {
	case "initialize":
		writeRPC(w, http.StatusOK, req.ID, initializeResult(req.Params, who.Scope), nil)
	case "ping":
		writeRPC(w, http.StatusOK, req.ID, map[string]interface{}{}, nil)
	case "tools/list":
		writeRPC(w, http.StatusOK, req.ID, map[string]interface{}{"tools": toolDefinitions(who.Scope)}, nil)
	case "tools/call":
		result, rpcErr := callTool(ctx, conn, *who, req.Params)
		writeRPC(w, http.StatusOK, req.ID, result, rpcErr)
	default:
		writeRPC(w, http.StatusOK, req.ID, nil, &rpcError{Code: codeMethodNotFound, Message: "Method not found: " + req.Method})
	}
}

func initializeResult(params json.RawMessage, scope string) map[string]interface{} {
	var p struct {
		ProtocolVersion string `json:"protocolVersion"`
	}
	_ = json.Unmarshal(params, &p)
	// Echo the client's revision when we speak it; otherwise offer our newest
	// and let the client decide whether to continue.
	version := supportedProtocolVersions[0]
	if isSupportedVersion(p.ProtocolVersion) {
		version = p.ProtocolVersion
	}
	title, instructions := "CoupleFlow (read-only)", serverInstructions
	if scope == ScopeWrite {
		title, instructions = "CoupleFlow (read and write)", writeServerInstructions
	}
	return map[string]interface{}{
		"protocolVersion": version,
		"capabilities":    map[string]interface{}{"tools": map[string]interface{}{"listChanged": false}},
		"serverInfo":      map[string]interface{}{"name": serverName, "title": title, "version": serverVersion},
		"instructions":    instructions,
	}
}

// toolResult wraps text as a tools/call result.
func toolResult(text string, isError bool) map[string]interface{} {
	res := map[string]interface{}{
		"content": []map[string]interface{}{{"type": "text", "text": text}},
	}
	if isError {
		res["isError"] = true
	}
	return res
}
