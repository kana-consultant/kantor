package csvtext

import "testing"

func TestCell(t *testing.T) {
	t.Parallel()

	for value, want := range map[string]string{
		"":                    "",
		"Biaya iklan":         "Biaya iklan",
		"a=b":                 "a=b",
		`=HYPERLINK("x")`:     `'=HYPERLINK("x")`,
		"+62811":              "'+62811",
		"-diskon":             "'-diskon",
		"@SUM(A1)":            "'@SUM(A1)",
		"\t=1":                "'\t=1",
		`{"status":"active"}`: `{"status":"active"}`,
	} {
		if got := Cell(value); got != want {
			t.Errorf("Cell(%q) = %q, want %q", value, got, want)
		}
	}
}
