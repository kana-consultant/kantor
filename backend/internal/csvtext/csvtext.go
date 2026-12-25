// Package csvtext makes user-entered text safe to open in a spreadsheet.
package csvtext

import "strings"

// Cell prepares user-entered text for a CSV cell. Spreadsheets run a cell that
// starts with one of these characters as a formula, so it is prefixed with an
// apostrophe to stay text.
func Cell(value string) string {
	if value != "" && strings.ContainsRune("=+-@\t\r", rune(value[0])) {
		return "'" + value
	}
	return value
}
