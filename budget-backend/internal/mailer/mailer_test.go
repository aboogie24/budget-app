package mailer

import (
	"errors"
	"net/mail"
	"strings"
	"testing"
	"time"
)

func TestFromEnv(t *testing.T) {
	t.Setenv("SMTP_HOST", "")
	t.Setenv("MAIL_DEV_LOG", "")
	if _, err := FromEnv(); !errors.Is(err, ErrNotConfigured) {
		t.Fatalf("no host: got %v, want ErrNotConfigured", err)
	}

	t.Setenv("MAIL_DEV_LOG", "true")
	if s, err := FromEnv(); err != nil || s == nil {
		t.Fatalf("dev log: got %v, %v", s, err)
	}

	t.Setenv("SMTP_HOST", "smtp.example.com")
	t.Setenv("MAIL_FROM", "")
	if _, err := FromEnv(); err == nil {
		t.Fatal("a host without MAIL_FROM must be an error")
	}

	t.Setenv("MAIL_FROM", "CoupleFlow <no-reply@example.com>")
	s, err := FromEnv()
	if err != nil {
		t.Fatal(err)
	}
	if got := s.(*smtpSender); got.port != "587" || got.from.Address != "no-reply@example.com" {
		t.Errorf("unexpected sender: %+v", got)
	}
}

func TestCompose_SubjectCannotAddHeaders(t *testing.T) {
	from := &mail.Address{Name: "CoupleFlow", Address: "no-reply@example.com"}
	to := &mail.Address{Address: "ada@example.com"}
	raw := string(Compose(from, to, "Your code\r\nBcc: evil@example.com", "line one\nline two", time.Unix(0, 0).UTC()))

	head, body, ok := strings.Cut(raw, "\r\n\r\n")
	if !ok {
		t.Fatalf("no header/body split in %q", raw)
	}
	for _, line := range strings.Split(head, "\r\n") {
		if strings.HasPrefix(strings.ToLower(line), "bcc:") {
			t.Errorf("subject added a header: %q", line)
		}
	}
	if body != "line one\r\nline two\r\n" {
		t.Errorf("body = %q", body)
	}
	msg, err := mail.ReadMessage(strings.NewReader(raw))
	if err != nil {
		t.Fatal(err)
	}
	if got := msg.Header.Get("To"); got != "<ada@example.com>" {
		t.Errorf("To = %q", got)
	}
}
