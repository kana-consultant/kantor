package marketing

import (
	"context"
	"net"
	"net/http"
	"net/netip"
	"reflect"
	"testing"

	"github.com/go-chi/chi/v5"
)

type fakeResolver struct {
	mx    map[string][]*net.MX
	addrs map[string]bool
	fail  map[string]bool
	calls int
}

func (f *fakeResolver) LookupMX(_ context.Context, name string) ([]*net.MX, error) {
	f.calls++
	if f.fail[name] {
		return nil, &net.DNSError{Err: "server misbehaving", Name: name, IsTemporary: true}
	}
	if records, ok := f.mx[name]; ok {
		return records, nil
	}
	return nil, &net.DNSError{Err: "no such host", Name: name, IsNotFound: true}
}

func (f *fakeResolver) LookupNetIP(_ context.Context, _, host string) ([]netip.Addr, error) {
	if f.addrs[host] {
		return []netip.Addr{netip.MustParseAddr("203.0.113.10")}, nil
	}
	return nil, &net.DNSError{Err: "no such host", Name: host, IsNotFound: true}
}

func newFakeResolver() *fakeResolver {
	return &fakeResolver{
		mx: map[string][]*net.MX{
			"mail.example.":          {{Host: "mx.mail.example.", Pref: 10}},
			"nullmx.example.":        {{Host: ".", Pref: 0}},
			"xn--bcher-kva.example.": {{Host: "mx.mail.example.", Pref: 10}},
			"two-records.example.":   {{Host: "a.example.", Pref: 1}, {Host: "b.example.", Pref: 2}},
		},
		addrs: map[string]bool{"address-only.example.": true, "localhost.": true},
		fail:  map[string]bool{"broken-dns.example.": true},
	}
}

func TestEmailDomainCheckerAccepts(t *testing.T) {
	cases := map[string]bool{
		"a@mail.example":         true,
		"a@two-records.example":  true,
		"a@address-only.example": true,
		"a@bücher.example":       true,
		"a@broken-dns.example":   true, // no answer: keep the lead
		"a@nullmx.example":       false,
		"ss@w.sskvdmvmkvmkf":     false,
		"a@localhost":            false,
	}
	checker := newEmailDomainChecker(newFakeResolver())
	for email, want := range cases {
		if got := checker.Accepts(context.Background(), email); got != want {
			t.Errorf("Accepts(%q) = %v, want %v", email, got, want)
		}
	}
}

func TestEmailDomainCheckerSkipsWhenBusy(t *testing.T) {
	resolver := newFakeResolver()
	checker := newEmailDomainChecker(resolver)
	for i := 0; i < emailDomainMaxLookups; i++ {
		checker.slots <- struct{}{}
	}
	if !checker.Accepts(context.Background(), "a@missing.example") || resolver.calls != 0 {
		t.Fatalf("a busy checker must accept without a lookup, calls = %d", resolver.calls)
	}
	<-checker.slots
	if checker.Accepts(context.Background(), "a@missing.example") {
		t.Fatal("a free slot must check again")
	}
	if len(checker.slots) != emailDomainMaxLookups-1 {
		t.Fatalf("slot not released, in use = %d", len(checker.slots))
	}
}

func TestContactInquiryRejectsEmailDomainThatCannotReceiveMail(t *testing.T) {
	resolver := newFakeResolver()
	handler := NewPublicLeadsHandler(nil, "test-key")
	handler.emailDomains = newEmailDomainChecker(resolver)
	router := chi.NewRouter()
	router.Route("/public/leads", handler.RegisterRoutes)

	// A nil service would panic if the lead were stored. The WhatsApp number
	// does not excuse a bad address, same as for a malformed one.
	code, body := postInquiry(t, router, "203.0.113.20",
		`{"name":"haha","company":"Acme","problem":"x","email":"ss@w.sskvdmvmkvmkf","whatsapp":"+6281234567890"}`)
	if code != http.StatusUnprocessableEntity || body["ok"] != false {
		t.Fatalf("got %d %v, want 422", code, body)
	}
	if want := []any{"email"}; !reflect.DeepEqual(body["missing"], want) {
		t.Fatalf("missing = %v, want %v", body["missing"], want)
	}

	// An incomplete form is answered without any DNS traffic.
	resolver.calls = 0
	if code, _ := postInquiry(t, router, "203.0.113.20", `{"email":"a@mail.example"}`); code != http.StatusUnprocessableEntity {
		t.Fatalf("got %d, want 422", code)
	}
	if resolver.calls != 0 {
		t.Fatalf("incomplete form triggered %d lookups", resolver.calls)
	}
}
