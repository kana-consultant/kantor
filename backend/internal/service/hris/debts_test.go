package hris

import (
	"context"
	"errors"
	"strconv"
	"testing"
	"time"

	hrisdto "github.com/kana-consultant/kantor/backend/internal/dto/hris"
	"github.com/kana-consultant/kantor/backend/internal/model"
	"github.com/kana-consultant/kantor/backend/internal/rbac"
	hrisrepo "github.com/kana-consultant/kantor/backend/internal/repository/hris"
)

// fakeDebtsRepo keeps debts in memory and derives the totals like the SQL.
type fakeDebtsRepo struct {
	debts        map[string]*model.Debt
	installments map[string][]model.DebtInstallment
	userOf       map[string]string // employee id -> user id
	seq          int
}

func newFakeDebtsRepo() *fakeDebtsRepo {
	return &fakeDebtsRepo{
		debts:        map[string]*model.Debt{},
		installments: map[string][]model.DebtInstallment{},
		userOf:       map[string]string{"emp-ani": "user-ani", "emp-budi": "user-budi"},
	}
}

func (f *fakeDebtsRepo) nextID(prefix string) string {
	f.seq++
	return prefix + "-" + strconv.Itoa(f.seq)
}

func (f *fakeDebtsRepo) view(id string) (model.Debt, error) {
	debt, ok := f.debts[id]
	if !ok {
		return model.Debt{}, hrisrepo.ErrDebtNotFound
	}
	out := *debt
	out.PaidAmount, out.InstallmentCount = 0, len(f.installments[id])
	for _, item := range f.installments[id] {
		out.PaidAmount += item.Amount
	}
	out.OutstandingAmount = out.PrincipalAmount - out.PaidAmount
	if out.EmployeeID != nil {
		user := f.userOf[*out.EmployeeID]
		out.EmployeeUserID = &user
	}
	return out, nil
}

func (f *fakeDebtsRepo) List(_ context.Context, filter hrisrepo.DebtFilter) ([]model.Debt, int64, error) {
	items := []model.Debt{}
	for id := range f.debts {
		debt, _ := f.view(id)
		if filter.OwnerUserID != "" && (debt.EmployeeUserID == nil || *debt.EmployeeUserID != filter.OwnerUserID) {
			continue
		}
		if filter.Kind != "" && debt.Kind != filter.Kind {
			continue
		}
		items = append(items, debt)
	}
	return items, int64(len(items)), nil
}
func (f *fakeDebtsRepo) Get(_ context.Context, id string) (model.Debt, error) { return f.view(id) }
func (f *fakeDebtsRepo) GetForUpdate(_ context.Context, id string) (model.Debt, error) {
	return f.view(id)
}
func (f *fakeDebtsRepo) Create(_ context.Context, p hrisrepo.DebtParams) (string, error) {
	id := f.nextID("debt")
	f.debts[id] = &model.Debt{ID: id, Kind: p.Kind, EmployeeID: p.EmployeeID, CounterpartyName: p.CounterpartyName, Title: p.Title,
		PrincipalAmount: p.PrincipalAmount, Status: p.Status, DisbursedOn: p.DisbursedOn, Attachments: []string{}}
	return id, nil
}
func (f *fakeDebtsRepo) Update(_ context.Context, id string, p hrisrepo.DebtParams) error {
	f.debts[id].Title, f.debts[id].PrincipalAmount = p.Title, p.PrincipalAmount
	return nil
}
func (f *fakeDebtsRepo) Review(_ context.Context, id string, status string, _ string, _ string) error {
	f.debts[id].Status = status
	return nil
}
func (f *fakeDebtsRepo) Cancel(_ context.Context, id string) error {
	f.debts[id].Status = model.DebtStatusCancelled
	return nil
}
func (f *fakeDebtsRepo) Disburse(_ context.Context, id string, on string, _ string, _ string) error {
	f.debts[id].Status, f.debts[id].DisbursedOn = model.DebtStatusActive, &on
	return nil
}
func (f *fakeDebtsRepo) SetPaidOff(_ context.Context, id string, paidOff bool) error {
	f.debts[id].Status = model.DebtStatusActive
	if paidOff {
		f.debts[id].Status = model.DebtStatusPaidOff
	}
	return nil
}
func (f *fakeDebtsRepo) Delete(_ context.Context, id string) error {
	delete(f.debts, id)
	return nil
}
func (f *fakeDebtsRepo) AddAttachments(_ context.Context, id string, paths []string) error {
	f.debts[id].Attachments = append(f.debts[id].Attachments, paths...)
	return nil
}
func (f *fakeDebtsRepo) ListInstallments(_ context.Context, id string) ([]model.DebtInstallment, error) {
	return append([]model.DebtInstallment{}, f.installments[id]...), nil
}
func (f *fakeDebtsRepo) GetInstallment(_ context.Context, debtID string, installmentID string) (model.DebtInstallment, error) {
	for _, item := range f.installments[debtID] {
		if item.ID == installmentID {
			return item, nil
		}
	}
	return model.DebtInstallment{}, hrisrepo.ErrDebtInstallmentNotFound
}
func (f *fakeDebtsRepo) CreateInstallment(_ context.Context, debtID string, p hrisrepo.InstallmentParams) (string, error) {
	id := f.nextID("inst")
	f.installments[debtID] = append(f.installments[debtID], model.DebtInstallment{ID: id, DebtID: debtID, PaidOn: p.PaidOn, Amount: p.Amount, Method: p.Method, Attachments: []string{"debts/x/proof.png"}})
	return id, nil
}
func (f *fakeDebtsRepo) DeleteInstallment(_ context.Context, debtID string, installmentID string) error {
	kept := []model.DebtInstallment{}
	for _, item := range f.installments[debtID] {
		if item.ID != installmentID {
			kept = append(kept, item)
		}
	}
	f.installments[debtID] = kept
	return nil
}
func (f *fakeDebtsRepo) AddInstallmentAttachments(context.Context, string, string, []string) error {
	return nil
}
func (f *fakeDebtsRepo) Summary(context.Context, string) (model.DebtSummary, error) {
	return model.DebtSummary{}, nil
}
func (f *fakeDebtsRepo) WithTx(ctx context.Context, fn func(ctx context.Context) error) error {
	return fn(ctx)
}

type fakeDebtEmployees struct{}

func (fakeDebtEmployees) GetEmployeeByID(_ context.Context, id string) (model.Employee, error) {
	if id == "emp-ani" || id == "emp-budi" {
		return model.Employee{ID: id}, nil
	}
	return model.Employee{}, hrisrepo.ErrEmployeeNotFound
}
func (fakeDebtEmployees) GetEmployeeByUserID(_ context.Context, userID string) (model.Employee, error) {
	switch userID {
	case "user-ani":
		return model.Employee{ID: "emp-ani"}, nil
	case "user-budi":
		return model.Employee{ID: "emp-budi"}, nil
	}
	return model.Employee{}, hrisrepo.ErrEmployeeNotFound
}

var (
	staffPerms = &rbac.CachedPermissions{Permissions: map[string]bool{"hris:debt:view": true, "hris:debt:create": true}}
	hrPerms    = &rbac.CachedPermissions{Permissions: map[string]bool{"hris:debt:view": true, "hris:debt:create": true, "hris:debt:view_all": true, "hris:debt:manage": true}}
)

func newTestDebtsService() (*DebtsService, *fakeDebtsRepo) {
	repo := newFakeDebtsRepo()
	service := NewDebtsService(repo, fakeDebtEmployees{})
	service.now = func() time.Time { return time.Date(2026, 12, 5, 10, 0, 0, 0, time.UTC) }
	return service, repo
}

func fileKasbon(t *testing.T, service *DebtsService, user string, amount int64) hrisdto.DebtDetail {
	t.Helper()
	detail, err := service.Create(context.Background(), hrisdto.CreateDebtRequest{Kind: "employee", Title: "Biaya rumah sakit", PrincipalAmount: amount}, user, staffPerms)
	if err != nil {
		t.Fatalf("file kasbon: %v", err)
	}
	return detail
}

func TestKasbonFullLifecycle(t *testing.T) {
	ctx := context.Background()
	service, _ := newTestDebtsService()

	debt := fileKasbon(t, service, "user-ani", 3_000_000)
	if debt.Status != model.DebtStatusSubmitted || debt.EmployeeID == nil || *debt.EmployeeID != "emp-ani" {
		t.Fatalf("filed kasbon = %+v", debt.Debt)
	}
	if !debt.Actions.Cancel || debt.Actions.Review {
		t.Fatalf("owner actions = %+v", debt.Actions)
	}

	if _, err := service.Review(ctx, debt.ID, hrisdto.ReviewDebtRequest{Decision: "approved"}, "user-ani", staffPerms); !errors.Is(err, ErrDebtInvalidState) {
		t.Fatalf("owner approving their own kasbon: err = %v", err)
	}
	approved, err := service.Review(ctx, debt.ID, hrisdto.ReviewDebtRequest{Decision: "approved"}, "user-hr", hrPerms)
	if err != nil || approved.Status != model.DebtStatusApproved || !approved.Actions.Disburse {
		t.Fatalf("approve: %+v %v", approved.Debt, err)
	}
	if _, _, err := service.RecordInstallment(ctx, debt.ID, hrisdto.CreateDebtInstallmentRequest{PaidOn: "2026-12-01", Amount: 1, Method: "transfer"}, "user-hr", hrPerms); !errors.Is(err, ErrDebtInvalidState) {
		t.Fatalf("installment before payout: err = %v", err)
	}
	if _, err := service.Disburse(ctx, debt.ID, hrisdto.DisburseDebtRequest{DisbursedOn: "2026-12-06"}, "user-hr", hrPerms); err == nil {
		t.Fatal("payout dated in the future was accepted")
	}
	active, err := service.Disburse(ctx, debt.ID, hrisdto.DisburseDebtRequest{DisbursedOn: "2026-12-01"}, "user-hr", hrPerms)
	if err != nil || active.Status != model.DebtStatusActive {
		t.Fatalf("disburse: %+v %v", active.Debt, err)
	}

	if _, _, err := service.RecordInstallment(ctx, debt.ID, hrisdto.CreateDebtInstallmentRequest{PaidOn: "2026-11-30", Amount: 1_000_000, Method: "payroll"}, "user-hr", hrPerms); err == nil {
		t.Fatal("installment before the payout date was accepted")
	}
	if _, _, err := service.RecordInstallment(ctx, debt.ID, hrisdto.CreateDebtInstallmentRequest{PaidOn: "2026-12-02", Amount: 3_000_001, Method: "payroll"}, "user-hr", hrPerms); !errors.Is(err, ErrDebtOverpaid) {
		t.Fatalf("overpayment: err = %v", err)
	}
	partial, _, err := service.RecordInstallment(ctx, debt.ID, hrisdto.CreateDebtInstallmentRequest{PaidOn: "2026-12-02", Amount: 1_000_000, Method: "payroll"}, "user-hr", hrPerms)
	if err != nil || partial.Status != model.DebtStatusActive || partial.OutstandingAmount != 2_000_000 {
		t.Fatalf("partial installment: %+v %v", partial.Debt, err)
	}
	paid, lastID, err := service.RecordInstallment(ctx, debt.ID, hrisdto.CreateDebtInstallmentRequest{PaidOn: "2026-12-05", Amount: 2_000_000, Method: "transfer"}, "user-hr", hrPerms)
	if err != nil || paid.Status != model.DebtStatusPaidOff || paid.OutstandingAmount != 0 {
		t.Fatalf("final installment: %+v %v", paid.Debt, err)
	}
	if paid.Actions.Delete || paid.Actions.RecordInstallment || !paid.Actions.ManageInstallment {
		t.Fatalf("paid-off actions = %+v", paid.Actions)
	}

	reopened, files, err := service.DeleteInstallment(ctx, debt.ID, lastID, "user-hr", hrPerms)
	if err != nil || reopened.Status != model.DebtStatusActive || reopened.OutstandingAmount != 2_000_000 || len(files) != 1 {
		t.Fatalf("delete installment: %+v files=%v err=%v", reopened.Debt, files, err)
	}
}

func TestKasbonVisibility(t *testing.T) {
	ctx := context.Background()
	service, _ := newTestDebtsService()
	aniDebt := fileKasbon(t, service, "user-ani", 500_000)
	fileKasbon(t, service, "user-budi", 700_000)

	if _, err := service.Get(ctx, aniDebt.ID, "user-budi", staffPerms); !errors.Is(err, ErrDebtNotFound) {
		t.Fatalf("another employee's kasbon: err = %v", err)
	}
	if _, err := service.Cancel(ctx, aniDebt.ID, "user-budi", staffPerms); !errors.Is(err, ErrDebtNotFound) {
		t.Fatalf("cancelling another employee's kasbon: err = %v", err)
	}
	items, _, _, _, err := service.List(ctx, hrisdto.ListDebtsQuery{Kind: "external"}, "user-budi", staffPerms)
	if err != nil || len(items) != 1 || *items[0].EmployeeID != "emp-budi" {
		t.Fatalf("own list = %+v %v", items, err)
	}
	all, _, _, _, err := service.List(ctx, hrisdto.ListDebtsQuery{}, "user-hr", hrPerms)
	if err != nil || len(all) != 2 {
		t.Fatalf("HR list = %d items %v", len(all), err)
	}

	if _, err := service.Create(ctx, hrisdto.CreateDebtRequest{Kind: "employee", EmployeeID: "emp-ani", Title: "x", PrincipalAmount: 1}, "user-budi", staffPerms); !errors.Is(err, ErrDebtForbidden) {
		t.Fatalf("filing for someone else: err = %v", err)
	}
	if _, err := service.Create(ctx, hrisdto.CreateDebtRequest{Kind: "employee", Title: "x", PrincipalAmount: 1}, "user-nobody", staffPerms); !errors.Is(err, ErrDebtNoEmployeeProfile) {
		t.Fatalf("filing without an employee profile: err = %v", err)
	}
	received := "2026-11-01"
	if _, err := service.Create(ctx, hrisdto.CreateDebtRequest{Kind: "external", CounterpartyName: "Bank", Title: "x", PrincipalAmount: 1, ReceivedOn: &received}, "user-ani", staffPerms); !errors.Is(err, ErrDebtForbidden) {
		t.Fatalf("staff recording a company debt: err = %v", err)
	}
}

func TestExternalDebtStartsActiveAndLocksAfterFirstInstallment(t *testing.T) {
	ctx := context.Background()
	service, _ := newTestDebtsService()

	if _, err := service.Create(ctx, hrisdto.CreateDebtRequest{Kind: "external", CounterpartyName: "PT Pemodal", Title: "Modal kerja", PrincipalAmount: 10_000_000}, "user-hr", hrPerms); err == nil {
		t.Fatal("external debt without received_on was accepted")
	}
	received := "2026-11-01"
	debt, err := service.Create(ctx, hrisdto.CreateDebtRequest{Kind: "external", CounterpartyName: "PT Pemodal", Title: "Modal kerja", PrincipalAmount: 10_000_000, ReceivedOn: &received}, "user-hr", hrPerms)
	if err != nil || debt.Status != model.DebtStatusActive || !debt.Actions.Edit || !debt.Actions.Delete {
		t.Fatalf("external debt: %+v actions=%+v err=%v", debt.Debt, debt.Actions, err)
	}
	after, _, err := service.RecordInstallment(ctx, debt.ID, hrisdto.CreateDebtInstallmentRequest{PaidOn: "2026-12-01", Amount: 2_500_000, Method: "transfer"}, "user-hr", hrPerms)
	if err != nil || after.Actions.Edit || after.Actions.Delete {
		t.Fatalf("after first installment: actions=%+v err=%v", after.Actions, err)
	}
	if _, err := service.Update(ctx, debt.ID, hrisdto.UpdateDebtRequest{CounterpartyName: "PT Pemodal", Title: "Modal", PrincipalAmount: 1}, "user-hr", hrPerms); !errors.Is(err, ErrDebtInvalidState) {
		t.Fatalf("editing after an installment: err = %v", err)
	}
}

func TestKasbonDeleteOnlyWithoutMoneyMoved(t *testing.T) {
	ctx := context.Background()
	service, _ := newTestDebtsService()
	debt := fileKasbon(t, service, "user-ani", 1_000_000)
	if _, err := service.Delete(ctx, debt.ID, "user-ani", staffPerms); !errors.Is(err, ErrDebtInvalidState) {
		t.Fatalf("owner deleting: err = %v", err)
	}
	if _, err := service.Review(ctx, debt.ID, hrisdto.ReviewDebtRequest{Decision: "approved"}, "user-hr", hrPerms); err != nil {
		t.Fatal(err)
	}
	if _, err := service.Disburse(ctx, debt.ID, hrisdto.DisburseDebtRequest{DisbursedOn: "2026-12-01"}, "user-hr", hrPerms); err != nil {
		t.Fatal(err)
	}
	if _, err := service.Delete(ctx, debt.ID, "user-hr", hrPerms); !errors.Is(err, ErrDebtInvalidState) {
		t.Fatalf("deleting a paid-out kasbon: err = %v", err)
	}
	if _, err := service.Cancel(ctx, debt.ID, "user-hr", hrPerms); !errors.Is(err, ErrDebtInvalidState) {
		t.Fatalf("cancelling a paid-out kasbon: err = %v", err)
	}
}
