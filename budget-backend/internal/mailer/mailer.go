// Package mailer sends the few emails the API writes itself, over SMTP.
//
// Configuration comes from the environment:
//
//	SMTP_HOST   mail server host; email is off when this is empty
//	SMTP_PORT   587 (STARTTLS, the default) or 465 (TLS from the start)
//	SMTP_USER   user name, if the server wants a sign-in
//	SMTP_PASS   password for SMTP_USER
//	MAIL_FROM   sender address, e.g. "CoupleFlow <no-reply@example.com>"
//	MAIL_DEV_LOG=true   local development only: with no SMTP_HOST, write each
//	            message to the log instead of sending it
//
// The connection is always encrypted: a server on a port other than 465 that
// does not offer STARTTLS is refused, so a password or a reset code is never
// sent in the clear.
package mailer

import (
	"crypto/tls"
	"errors"
	"fmt"
	"log"
	"mime"
	"net"
	"net/mail"
	"net/smtp"
	"os"
	"strings"
	"time"
)

// Message is one plain-text email.
type Message struct {
	To      string
	Subject string
	Body    string
}

// Sender sends a message.
type Sender interface {
	Send(Message) error
}

// ErrNotConfigured is returned by FromEnv when no mail server is set.
var ErrNotConfigured = errors.New("mailer: SMTP_HOST is not set")

// FromEnv returns the sender the environment describes.
func FromEnv() (Sender, error) {
	host := strings.TrimSpace(os.Getenv("SMTP_HOST"))
	if host == "" {
		if strings.EqualFold(strings.TrimSpace(os.Getenv("MAIL_DEV_LOG")), "true") {
			return logSender{}, nil
		}
		return nil, ErrNotConfigured
	}
	port := strings.TrimSpace(os.Getenv("SMTP_PORT"))
	if port == "" {
		port = "587"
	}
	from := strings.TrimSpace(os.Getenv("MAIL_FROM"))
	if from == "" {
		return nil, errors.New("mailer: MAIL_FROM is not set")
	}
	addr, err := mail.ParseAddress(from)
	if err != nil {
		return nil, fmt.Errorf("mailer: MAIL_FROM is not an address: %w", err)
	}
	return &smtpSender{
		host: host,
		port: port,
		user: os.Getenv("SMTP_USER"),
		pass: os.Getenv("SMTP_PASS"),
		from: addr,
	}, nil
}

// logSender writes messages to the log. Local development only.
type logSender struct{}

func (logSender) Send(m Message) error {
	log.Printf("MAIL_DEV_LOG: to=%s subject=%q\n%s", m.To, m.Subject, m.Body)
	return nil
}

type smtpSender struct {
	host, port string
	user, pass string
	from       *mail.Address
}

const dialTimeout = 15 * time.Second

func (s *smtpSender) Send(m Message) error {
	to, err := mail.ParseAddress(m.To)
	if err != nil {
		return fmt.Errorf("mailer: recipient is not an address: %w", err)
	}
	client, err := s.connect()
	if err != nil {
		return err
	}
	defer client.Close()

	if s.user != "" {
		if err := client.Auth(smtp.PlainAuth("", s.user, s.pass, s.host)); err != nil {
			return fmt.Errorf("mailer: sign-in refused: %w", err)
		}
	}
	if err := client.Mail(s.from.Address); err != nil {
		return err
	}
	if err := client.Rcpt(to.Address); err != nil {
		return err
	}
	w, err := client.Data()
	if err != nil {
		return err
	}
	if _, err := w.Write(Compose(s.from, to, m.Subject, m.Body, time.Now())); err != nil {
		return err
	}
	if err := w.Close(); err != nil {
		return err
	}
	return client.Quit()
}

// connect opens an encrypted SMTP connection.
func (s *smtpSender) connect() (*smtp.Client, error) {
	addr := net.JoinHostPort(s.host, s.port)
	tlsConfig := &tls.Config{ServerName: s.host, MinVersion: tls.VersionTLS12}
	dialer := &net.Dialer{Timeout: dialTimeout}

	if s.port == "465" {
		conn, err := tls.DialWithDialer(dialer, "tcp", addr, tlsConfig)
		if err != nil {
			return nil, fmt.Errorf("mailer: connect: %w", err)
		}
		conn.SetDeadline(time.Now().Add(2 * dialTimeout))
		return smtp.NewClient(conn, s.host)
	}

	conn, err := dialer.Dial("tcp", addr)
	if err != nil {
		return nil, fmt.Errorf("mailer: connect: %w", err)
	}
	conn.SetDeadline(time.Now().Add(2 * dialTimeout))
	client, err := smtp.NewClient(conn, s.host)
	if err != nil {
		conn.Close()
		return nil, err
	}
	if ok, _ := client.Extension("STARTTLS"); !ok {
		client.Close()
		return nil, errors.New("mailer: the server does not offer STARTTLS; refusing to send unencrypted")
	}
	if err := client.StartTLS(tlsConfig); err != nil {
		client.Close()
		return nil, fmt.Errorf("mailer: STARTTLS: %w", err)
	}
	return client, nil
}

// Compose builds the bytes of a plain-text message. Line breaks in the subject
// are removed so a value from outside cannot add headers.
func Compose(from, to *mail.Address, subject, body string, at time.Time) []byte {
	subject = strings.NewReplacer("\r", " ", "\n", " ").Replace(subject)
	var b strings.Builder
	b.WriteString("From: " + from.String() + "\r\n")
	b.WriteString("To: " + to.String() + "\r\n")
	b.WriteString("Subject: " + mime.QEncoding.Encode("utf-8", subject) + "\r\n")
	b.WriteString("Date: " + at.Format(time.RFC1123Z) + "\r\n")
	b.WriteString("MIME-Version: 1.0\r\n")
	b.WriteString("Content-Type: text/plain; charset=utf-8\r\n")
	b.WriteString("Content-Transfer-Encoding: 8bit\r\n")
	b.WriteString("Auto-Submitted: auto-generated\r\n")
	b.WriteString("\r\n")
	b.WriteString(strings.ReplaceAll(strings.ReplaceAll(body, "\r\n", "\n"), "\n", "\r\n"))
	b.WriteString("\r\n")
	return []byte(b.String())
}
