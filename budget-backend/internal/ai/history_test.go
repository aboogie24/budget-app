package ai

import (
	"testing"

	"github.com/DATA-DOG/go-sqlmock"
)

// The window must be the NEWEST messages (selected newest-first, then put back
// in order). The old query was `ORDER BY created_at ASC LIMIT 20`, which sent
// the oldest 20 and dropped the message just saved once a chat grew past 20.
const recentMessagesQuery = `ORDER BY created_at DESC, id DESC\s+LIMIT \$2\s+\) recent\s+ORDER BY created_at ASC, id ASC`

func TestLoadRecentMessages_SelectsNewestThenOrdersChronologically(t *testing.T) {
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatalf("sqlmock: %v", err)
	}
	defer db.Close()

	mock.ExpectQuery(recentMessagesQuery).WithArgs("convo-1", ChatHistoryLimit).
		WillReturnRows(sqlmock.NewRows([]string{"role", "content"}).
			AddRow("user", "How much did we spend on groceries?").
			AddRow("assistant", "About $412 this month.").
			AddRow("user", "And dining out?"))

	msgs, err := LoadRecentMessages(db, "convo-1", ChatHistoryLimit)
	if err != nil {
		t.Fatalf("LoadRecentMessages: %v", err)
	}
	if len(msgs) != 3 || msgs[2].Role != "user" || msgs[2].Content != "And dining out?" {
		t.Fatalf("newest message must be last: %+v", msgs)
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatalf("unmet expectations: %v", err)
	}
}

func TestLoadRecentMessages_WindowNeverStartsWithAssistant(t *testing.T) {
	db, mock, _ := sqlmock.New()
	defer db.Close()

	// A 20-row window cut mid-exchange opens with an assistant reply.
	mock.ExpectQuery(recentMessagesQuery).
		WillReturnRows(sqlmock.NewRows([]string{"role", "content"}).
			AddRow("assistant", "Earlier answer.").
			AddRow("user", "Next question?"))

	msgs, err := LoadRecentMessages(db, "convo-1", ChatHistoryLimit)
	if err != nil {
		t.Fatalf("LoadRecentMessages: %v", err)
	}
	if len(msgs) != 1 || msgs[0].Role != "user" {
		t.Fatalf("window must start with a user message: %+v", msgs)
	}
}
