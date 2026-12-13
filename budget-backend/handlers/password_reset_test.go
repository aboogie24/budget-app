package handlers

import (
	"bytes"
	"net/http"
	"net/http/httptest"
	"regexp"
	"strings"
	"testing"

	"github.com/DATA-DOG/go-sqlmock"
	"github.com/aboogie/budget-backend/internal/mailer"
)

type recordingSender struct{ sent []mailer.Message }

func (s *recordingSender) Send(m mailer.Message) error {
	s.sent = append(s.sent, m)
	return nil
}

// withResetMail swaps in a sender that records, and sends in the calling goroutine.
func withResetMail(t *testing.T, sender mailer.Sender, err error) {
	t.Helper()
	oldSender, oldAsync := resetMailSender, resetRunAsync
	resetMailSender = func() (mailer.Sender, error) { return sender, err }
	resetRunAsync = func(f func()) { f() }
	t.Cleanup(func() { resetMailSender, resetRunAsync = oldSender, oldAsync })
}

func resetPost(path, body string) *http.Request {
	return httptest.NewRequest(http.MethodPost, path, bytes.NewBufferString(body))
}

const resetUser = "22222222-2222-2222-2222-222222222222"

func TestForgotPassword_NotConfigured(t *testing.T) {
	withResetMail(t, nil, mailer.ErrNotConfigured)
	rr := httptest.NewRecorder()
	ForgotPassword(rr, resetPost("/users/password/forgot", `{"email":"ada@example.com"}`))
	if rr.Code != http.StatusServiceUnavailable {
		t.Fatalf("status %d, want 503", rr.Code)
	}
}

func TestForgotPassword_UnknownAndKnownEmailAnswerAlike(t *testing.T) {
	sender := &recordingSender{}
	withResetMail(t, sender, nil)

	var mock sqlmock.Sqlmock
	withUsersMockDB(t, func(m sqlmock.Sqlmock) {
		mock = m
		m.ExpectQuery(`FROM users WHERE LOWER\(email\) = \$1`).WithArgs("nobody@example.com").
			WillReturnRows(sqlmock.NewRows([]string{"id", "password", "auth_provider"}))
	})
	unknown := httptest.NewRecorder()
	ForgotPassword(unknown, resetPost("/users/password/forgot", `{"email":"Nobody@Example.com"}`))
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatal(err)
	}
	if len(sender.sent) != 0 {
		t.Fatalf("an unknown email was sent %d message(s)", len(sender.sent))
	}

	withUsersMockDB(t, func(m sqlmock.Sqlmock) {
		mock = m
		m.ExpectQuery(`FROM users WHERE LOWER\(email\) = \$1`).WithArgs("ada@example.com").
			WillReturnRows(sqlmock.NewRows([]string{"id", "password", "auth_provider"}).AddRow(resetUser, "stored-hash", "local"))
		m.ExpectQuery(`SELECT EXISTS`).WithArgs(resetUser, 60).
			WillReturnRows(sqlmock.NewRows([]string{"exists"}).AddRow(false))
		m.ExpectExec(`DELETE FROM password_resets WHERE user_id = \$1`).WithArgs(resetUser).
			WillReturnResult(sqlmock.NewResult(0, 0))
		m.ExpectExec(`INSERT INTO password_resets`).WithArgs(resetUser, sqlmock.AnyArg(), 900).
			WillReturnResult(sqlmock.NewResult(0, 1))
	})
	known := httptest.NewRecorder()
	ForgotPassword(known, resetPost("/users/password/forgot", `{"email":"ada@example.com"}`))
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatal(err)
	}

	if unknown.Code != http.StatusOK || known.Code != http.StatusOK || unknown.Body.String() != known.Body.String() {
		t.Errorf("answers differ: %d %q vs %d %q", unknown.Code, unknown.Body, known.Code, known.Body)
	}
	if len(sender.sent) != 1 || sender.sent[0].To != "ada@example.com" {
		t.Fatalf("sent = %+v", sender.sent)
	}
	if !regexp.MustCompile(`\n    \d{6}\n`).MatchString(sender.sent[0].Body) {
		t.Errorf("no six-digit code in the email: %q", sender.sent[0].Body)
	}
}

func TestForgotPassword_SecondRequestInsideTheWaitSendsNothing(t *testing.T) {
	sender := &recordingSender{}
	withResetMail(t, sender, nil)
	var mock sqlmock.Sqlmock
	withUsersMockDB(t, func(m sqlmock.Sqlmock) {
		mock = m
		m.ExpectQuery(`FROM users WHERE LOWER\(email\) = \$1`).WithArgs("ada@example.com").
			WillReturnRows(sqlmock.NewRows([]string{"id", "password", "auth_provider"}).AddRow(resetUser, "stored-hash", "local"))
		m.ExpectQuery(`SELECT EXISTS`).WithArgs(resetUser, 60).
			WillReturnRows(sqlmock.NewRows([]string{"exists"}).AddRow(true))
	})
	rr := httptest.NewRecorder()
	ForgotPassword(rr, resetPost("/users/password/forgot", `{"email":"ada@example.com"}`))
	if rr.Code != http.StatusOK || len(sender.sent) != 0 {
		t.Errorf("status %d, %d message(s) sent", rr.Code, len(sender.sent))
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Error(err)
	}
}

func TestForgotPassword_ProviderAccountGetsANoteNotACode(t *testing.T) {
	sender := &recordingSender{}
	withResetMail(t, sender, nil)
	withUsersMockDB(t, func(m sqlmock.Sqlmock) {
		m.ExpectQuery(`FROM users WHERE LOWER\(email\) = \$1`).WithArgs("ada@example.com").
			WillReturnRows(sqlmock.NewRows([]string{"id", "password", "auth_provider"}).AddRow(resetUser, "", "google"))
	})
	rr := httptest.NewRecorder()
	ForgotPassword(rr, resetPost("/users/password/forgot", `{"email":"ada@example.com"}`))
	if rr.Code != http.StatusOK || len(sender.sent) != 1 {
		t.Fatalf("status %d, sent %d", rr.Code, len(sender.sent))
	}
	if body := sender.sent[0].Body; !strings.Contains(body, "Google") || regexp.MustCompile(`\d{6}`).MatchString(body) {
		t.Errorf("unexpected note: %q", body)
	}
}

func TestResetPassword(t *testing.T) {
	t.Setenv("JWT_SECRET", "test-secret")
	goodHash := resetCodeHash(resetUser, "482917")

	cases := []struct {
		name       string
		body       string
		setup      func(sqlmock.Sqlmock)
		wantStatus int
	}{
		{
			name:       "short password",
			body:       `{"email":"ada@example.com","code":"482917","new_password":"short"}`,
			setup:      func(sqlmock.Sqlmock) {},
			wantStatus: http.StatusBadRequest,
		},
		{
			name:       "code that is not six digits never reaches the database",
			body:       `{"email":"ada@example.com","code":"48291","new_password":"new-password-2"}`,
			setup:      func(sqlmock.Sqlmock) {},
			wantStatus: http.StatusBadRequest,
		},
		{
			name: "unknown email",
			body: `{"email":"nobody@example.com","code":"482917","new_password":"new-password-2"}`,
			setup: func(m sqlmock.Sqlmock) {
				m.ExpectQuery(`SELECT id FROM users`).WithArgs("nobody@example.com").
					WillReturnRows(sqlmock.NewRows([]string{"id"}))
			},
			wantStatus: http.StatusBadRequest,
		},
		{
			name: "no live code, or tries used up",
			body: `{"email":"ada@example.com","code":"482917","new_password":"new-password-2"}`,
			setup: func(m sqlmock.Sqlmock) {
				m.ExpectQuery(`SELECT id FROM users`).WithArgs("ada@example.com").
					WillReturnRows(sqlmock.NewRows([]string{"id"}).AddRow(resetUser))
				m.ExpectQuery(`UPDATE password_resets SET attempts = attempts \+ 1`).WithArgs(resetUser, 5).
					WillReturnRows(sqlmock.NewRows([]string{"code_hash"}))
			},
			wantStatus: http.StatusBadRequest,
		},
		{
			name: "wrong code changes nothing",
			body: `{"email":"ada@example.com","code":"000000","new_password":"new-password-2"}`,
			setup: func(m sqlmock.Sqlmock) {
				m.ExpectQuery(`SELECT id FROM users`).WithArgs("ada@example.com").
					WillReturnRows(sqlmock.NewRows([]string{"id"}).AddRow(resetUser))
				m.ExpectQuery(`UPDATE password_resets SET attempts = attempts \+ 1`).WithArgs(resetUser, 5).
					WillReturnRows(sqlmock.NewRows([]string{"code_hash"}).AddRow(goodHash))
			},
			wantStatus: http.StatusBadRequest,
		},
		{
			name: "right code sets the password and spends the code",
			body: `{"email":" Ada@Example.com ","code":"482917","new_password":"new-password-2"}`,
			setup: func(m sqlmock.Sqlmock) {
				m.ExpectQuery(`SELECT id FROM users`).WithArgs("ada@example.com").
					WillReturnRows(sqlmock.NewRows([]string{"id"}).AddRow(resetUser))
				m.ExpectQuery(`UPDATE password_resets SET attempts = attempts \+ 1`).WithArgs(resetUser, 5).
					WillReturnRows(sqlmock.NewRows([]string{"code_hash"}).AddRow(goodHash))
				m.ExpectExec(`UPDATE users SET password = \$1 WHERE id = \$2`).WithArgs(sqlmock.AnyArg(), resetUser).
					WillReturnResult(sqlmock.NewResult(0, 1))
				m.ExpectExec(`DELETE FROM password_resets WHERE user_id = \$1`).WithArgs(resetUser).
					WillReturnResult(sqlmock.NewResult(0, 1))
			},
			wantStatus: http.StatusOK,
		},
	}
	var failures []string
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			var mock sqlmock.Sqlmock
			withUsersMockDB(t, func(m sqlmock.Sqlmock) {
				mock = m
				tc.setup(m)
			})
			rr := httptest.NewRecorder()
			ResetPassword(rr, resetPost("/users/password/reset", tc.body))
			if rr.Code != tc.wantStatus {
				t.Fatalf("status %d, want %d: %s", rr.Code, tc.wantStatus, rr.Body)
			}
			if err := mock.ExpectationsWereMet(); err != nil {
				t.Error(err)
			}
			if rr.Code == http.StatusBadRequest && !strings.Contains(tc.name, "short") {
				failures = append(failures, rr.Body.String())
			}
		})
	}
	for _, f := range failures {
		if f != failures[0] {
			t.Errorf("failed resets answer differently: %q vs %q", f, failures[0])
		}
	}
}
