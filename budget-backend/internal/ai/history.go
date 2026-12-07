package ai

import (
	"database/sql"

	"github.com/aboogie/budget-backend/models"
)

// ChatHistoryLimit is how many stored messages are sent to the model per turn.
const ChatHistoryLimit = 20

// LoadRecentMessages returns the newest `limit` user/assistant messages of a
// conversation in chronological order. The newest are selected first and then
// put back in order, so the message that was just saved is always included no
// matter how long the conversation is. System rows are left out: they belong
// in the system prompt.
func LoadRecentMessages(conn *sql.DB, conversationID string, limit int) ([]models.ClaudeMessage, error) {
	rows, err := conn.Query(`
		SELECT role, content FROM (
			SELECT role, content, created_at, id
			FROM ai_messages
			WHERE conversation_id = $1 AND role IN ('user', 'assistant')
			ORDER BY created_at DESC, id DESC
			LIMIT $2
		) recent
		ORDER BY created_at ASC, id ASC
	`, conversationID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var messages []models.ClaudeMessage
	for rows.Next() {
		var msg models.ClaudeMessage
		if err := rows.Scan(&msg.Role, &msg.Content); err != nil {
			return nil, err
		}
		messages = append(messages, msg)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	// The API requires the first message to be from the user; a window that
	// starts mid-exchange would otherwise open with an assistant message.
	for len(messages) > 0 && messages[0].Role != "user" {
		messages = messages[1:]
	}
	return messages, nil
}
