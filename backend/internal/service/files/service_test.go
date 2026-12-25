package files

import (
	"context"
	"os"
	"path/filepath"
	"testing"

	"github.com/kana-consultant/kantor/backend/internal/model"
)

type fakeReimbursements struct{}

func (fakeReimbursements) FindAttachmentPath(_ context.Context, _ string, filename string) (string, error) {
	return "reimbursements/" + filename, nil
}
func (fakeReimbursements) GetByID(_ context.Context, id string) (model.Reimbursement, error) {
	return model.Reimbursement{ID: id, EmployeeID: "employee-1"}, nil
}

type fakeEmployees struct {
	filesEmployeesRepository
	userID *string
}

func (f fakeEmployees) GetEmployeeByID(_ context.Context, id string) (model.Employee, error) {
	return model.Employee{ID: id, UserID: f.userID}, nil
}

func TestResolveReimbursementReceiptIsLimitedToOwnerAndViewAll(t *testing.T) {
	t.Parallel()

	uploads := t.TempDir()
	if err := os.MkdirAll(filepath.Join(uploads, "reimbursements"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(uploads, "reimbursements", "struk.png"), []byte("x"), 0o600); err != nil {
		t.Fatal(err)
	}

	owner := "user-1"
	for _, userID := range []*string{&owner, nil} {
		service := New(uploads, fakeReimbursements{}, nil, fakeEmployees{userID: userID}, nil)
		file, err := service.Resolve(context.Background(), "reimbursements", "reimbursement-1", "struk.png")
		if err != nil {
			t.Fatalf("Resolve() error = %v", err)
		}
		if file.Permission != "hris:reimbursement:view_all" {
			t.Errorf("Permission = %q, want hris:reimbursement:view_all", file.Permission)
		}
		if file.OwnerUserID != userID {
			t.Errorf("OwnerUserID = %v, want %v", file.OwnerUserID, userID)
		}
	}
}
