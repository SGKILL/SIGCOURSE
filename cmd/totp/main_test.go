package main

import (
	"testing"
	"time"
)

func TestCodeRFC6238(t *testing.T) {
	// Vector RFC 6238 (SHA1): secreto ASCII "12345678901234567890".
	const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ" // #nosec G101 -- vector público RFC 6238, no es un secreto.
	cases := []struct {
		unix int64
		want string
	}{
		{59, "287082"},
		{1111111109, "081804"},
		{1234567890, "005924"},
		{2000000000, "279037"},
	}
	for _, c := range cases {
		got, _, err := code(secret, time.Unix(c.unix, 0))
		if err != nil {
			t.Fatalf("unix %d: %v", c.unix, err)
		}
		if got != c.want {
			t.Errorf("unix %d: got %s want %s", c.unix, got, c.want)
		}
	}
}

func TestCodeRejectsBadSecret(t *testing.T) {
	if _, _, err := code("no-es-base32!", time.Now()); err == nil {
		t.Fatal("esperaba error para secreto inválido")
	}
	if _, _, err := code("  ", time.Now()); err == nil {
		t.Fatal("esperaba error para secreto vacío")
	}
}

func TestCodeRemaining(t *testing.T) {
	const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ" // #nosec G101 -- vector público RFC 6238, no es un secreto.
	_, remaining, err := code(secret, time.Unix(59, 0))
	if err != nil {
		t.Fatal(err)
	}
	if remaining != 1 {
		t.Errorf("remaining = %d, quiero 1", remaining)
	}
}
