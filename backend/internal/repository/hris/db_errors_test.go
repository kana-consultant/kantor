package hris

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgconn"
)

// The mappers match constraints by name, and a migration once renamed them
// without the code following: duplicates then surfaced as server errors.
func TestDuplicateErrorsMatchTheCurrentConstraintNames(t *testing.T) {
	t.Parallel()

	files, err := filepath.Glob("../../../migrations/*.up.sql")
	if err != nil || len(files) == 0 {
		t.Fatalf("no migrations found: %v", err)
	}
	var sql strings.Builder
	for _, file := range files { // Glob sorts by name, so by version
		content, err := os.ReadFile(file)
		if err != nil {
			t.Fatal(err)
		}
		sql.Write(content)
	}

	tests := []struct {
		constraint string
		mapper     func(error) error
		want       error
	}{
		{"uq_departments_tenant_name", mapDepartmentDBError, ErrDepartmentNameExists},
		{"uq_employees_tenant_email", mapEmployeeDBError, ErrEmployeeEmailExists},
		{"uq_employees_tenant_user", mapEmployeeDBError, ErrEmployeeUserAlreadyUsed},
		{"uq_finance_categories_tenant_name_type", mapFinanceError, ErrFinanceCategoryExists},
	}
	for _, tt := range tests {
		if got := tt.mapper(&pgconn.PgError{Code: "23505", ConstraintName: tt.constraint}); !errors.Is(got, tt.want) {
			t.Errorf("%s maps to %v, want %v", tt.constraint, got, tt.want)
		}
		added := strings.LastIndex(sql.String(), "ADD CONSTRAINT "+tt.constraint)
		if added < 0 || strings.LastIndex(sql.String(), "DROP CONSTRAINT "+tt.constraint) > added {
			t.Errorf("%s does not exist after the migrations", tt.constraint)
		}
	}
}
