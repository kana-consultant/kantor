package marketing

import (
	"context"
	"errors"
	"log/slog"
	"net"
	"net/netip"
	"strings"
	"time"

	"golang.org/x/net/idna"
)

const (
	emailDomainTimeout = 3 * time.Second
	// emailDomainMaxLookups bounds the lookups running at once. Every request
	// holds a database connection, so slow name servers must not be able to
	// tie up the pool.
	emailDomainMaxLookups = 4
)

// dnsResolver is the part of net.Resolver the check uses.
type dnsResolver interface {
	LookupMX(ctx context.Context, name string) ([]*net.MX, error)
	LookupNetIP(ctx context.Context, network, host string) ([]netip.Addr, error)
}

// emailDomainChecker tells whether the domain of an address can receive mail.
type emailDomainChecker struct {
	resolver dnsResolver
	slots    chan struct{}
}

func newEmailDomainChecker(resolver dnsResolver) *emailDomainChecker {
	return &emailDomainChecker{
		resolver: resolver,
		slots:    make(chan struct{}, emailDomainMaxLookups),
	}
}

// Accepts reports false only when DNS says for certain that the domain cannot
// receive mail: it does not exist, it has neither an MX nor an address record
// (RFC 5321 delivers to the address when there is no MX), or it publishes a
// null MX (RFC 7505). When DNS gives no answer (timeout, server failure, too
// many lookups running) the address is accepted: a junk lead is cheaper than
// a lost one.
func (c *emailDomainChecker) Accepts(ctx context.Context, email string) bool {
	domain, err := idna.Lookup.ToASCII(email[strings.LastIndexByte(email, '@')+1:])
	if err != nil || !strings.Contains(domain, ".") {
		return false
	}
	// The trailing dot keeps the server's DNS search list out of the lookup.
	domain += "."

	select {
	case c.slots <- struct{}{}:
		defer func() { <-c.slots }()
	default:
		slog.WarnContext(ctx, "email domain check skipped", "reason", "too many lookups")
		return true
	}

	ctx, cancel := context.WithTimeout(ctx, emailDomainTimeout)
	defer cancel()

	records, err := c.resolver.LookupMX(ctx, domain)
	if err == nil {
		return len(records) != 1 || records[0].Host != "."
	}
	if isDNSNotFound(err) {
		if _, err = c.resolver.LookupNetIP(ctx, "ip", domain); err == nil {
			return true
		}
		if isDNSNotFound(err) {
			return false
		}
	}

	// The error text names the visitor's domain, so only its kind is logged.
	reason := "dns failure"
	var dnsErr *net.DNSError
	if errors.As(err, &dnsErr) {
		reason = dnsErr.Err
	}
	slog.WarnContext(ctx, "email domain check skipped", "reason", reason)
	return true
}

func isDNSNotFound(err error) bool {
	var dnsErr *net.DNSError
	return errors.As(err, &dnsErr) && dnsErr.IsNotFound
}
