package files

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"github.com/kana-consultant/kantor/backend/internal/model"
	hrisrepo "github.com/kana-consultant/kantor/backend/internal/repository/hris"
	marketingrepo "github.com/kana-consultant/kantor/backend/internal/repository/marketing"
)

var (
	ErrUnsupportedType = errors.New("file type is not supported")
	ErrFileNotFound    = errors.New("file not found")
)

type ResolvedFile struct {
	Path        string
	Permission  string
	OwnerUserID *string
}

type filesReimbursementsRepository interface {
	FindAttachmentPath(ctx context.Context, reimbursementID string, filename string) (string, error)
	GetByID(ctx context.Context, reimbursementID string) (model.Reimbursement, error)
}

type filesCampaignsRepository interface {
	FindAttachmentPath(ctx context.Context, campaignID string, filename string) (string, error)
}

type filesDebtsRepository interface {
	FindAttachmentPath(ctx context.Context, debtID string, filename string) (string, error)
	Get(ctx context.Context, id string) (model.Debt, error)
}

type filesEmployeesRepository interface {
	FindAvatarPath(ctx context.Context, employeeID string, filename string) (string, error)
	GetEmployeeByID(ctx context.Context, employeeID string) (model.Employee, error)
}

type Service struct {
	uploadsDir         string
	reimbursementsRepo filesReimbursementsRepository
	campaignsRepo      filesCampaignsRepository
	employeesRepo      filesEmployeesRepository
	debtsRepo          filesDebtsRepository
}

func New(
	uploadsDir string,
	reimbursementsRepo filesReimbursementsRepository,
	campaignsRepo filesCampaignsRepository,
	employeesRepo filesEmployeesRepository,
	debtsRepo filesDebtsRepository,
) *Service {
	return &Service{
		uploadsDir:         uploadsDir,
		reimbursementsRepo: reimbursementsRepo,
		campaignsRepo:      campaignsRepo,
		employeesRepo:      employeesRepo,
		debtsRepo:          debtsRepo,
	}
}

func (s *Service) Resolve(ctx context.Context, fileType string, resourceID string, filename string) (ResolvedFile, error) {
	var (
		relativePath string
		permission   string
		ownerUserID  *string
		err          error
	)

	switch strings.ToLower(strings.TrimSpace(fileType)) {
	case "reimbursements":
		// Receipts: HR with view_all, or the employee whose reimbursement it is.
		permission = "hris:reimbursement:view_all"
		relativePath, err = s.reimbursementsRepo.FindAttachmentPath(ctx, resourceID, filename)
		if err != nil {
			if errors.Is(err, hrisrepo.ErrReimbursementNotFound) || errors.Is(err, hrisrepo.ErrReimbursementAttachmentNotFound) {
				return ResolvedFile{}, ErrFileNotFound
			}
			return ResolvedFile{}, err
		}
		ownerUserID, err = s.reimbursementOwner(ctx, resourceID)
		if err != nil {
			return ResolvedFile{}, err
		}
	case "campaigns":
		permission = "marketing:campaign:view"
		relativePath, err = s.campaignsRepo.FindAttachmentPath(ctx, resourceID, filename)
		if err != nil {
			if errors.Is(err, marketingrepo.ErrCampaignNotFound) || errors.Is(err, marketingrepo.ErrCampaignAttachmentNotFound) {
				return ResolvedFile{}, ErrFileNotFound
			}
			return ResolvedFile{}, err
		}
	case "employees":
		permission = "hris:employee:view"
		relativePath, err = s.employeesRepo.FindAvatarPath(ctx, resourceID, filename)
		if err != nil {
			if errors.Is(err, hrisrepo.ErrEmployeeNotFound) || errors.Is(err, hrisrepo.ErrEmployeeAvatarNotFound) {
				return ResolvedFile{}, ErrFileNotFound
			}
			return ResolvedFile{}, err
		}
		employee, err := s.employeesRepo.GetEmployeeByID(ctx, resourceID)
		if err != nil {
			if errors.Is(err, hrisrepo.ErrEmployeeNotFound) {
				return ResolvedFile{}, ErrFileNotFound
			}
			return ResolvedFile{}, err
		}
		ownerUserID = employee.UserID
	case "debts":
		// Kasbon proofs: HR with view_all, or the employee whose kasbon it is.
		permission = "hris:debt:view_all"
		relativePath, err = s.debtsRepo.FindAttachmentPath(ctx, resourceID, filename)
		if err != nil {
			if errors.Is(err, hrisrepo.ErrDebtNotFound) || errors.Is(err, hrisrepo.ErrDebtAttachmentNotFound) {
				return ResolvedFile{}, ErrFileNotFound
			}
			return ResolvedFile{}, err
		}
		debt, err := s.debtsRepo.Get(ctx, resourceID)
		if err != nil {
			if errors.Is(err, hrisrepo.ErrDebtNotFound) {
				return ResolvedFile{}, ErrFileNotFound
			}
			return ResolvedFile{}, err
		}
		if debt.Kind == model.DebtKindEmployee {
			ownerUserID = debt.EmployeeUserID
		}
	case "profiles":
		permission = ""
		relativePath = filepath.Join("profiles", resourceID, filename)
		trimmedResourceID := strings.TrimSpace(resourceID)
		if trimmedResourceID != "" {
			ownerUserID = &trimmedResourceID
		}
	default:
		return ResolvedFile{}, ErrUnsupportedType
	}

	absolutePath, err := s.safeJoin(relativePath)
	if err != nil {
		return ResolvedFile{}, err
	}
	if _, err := os.Stat(absolutePath); err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return ResolvedFile{}, ErrFileNotFound
		}
		return ResolvedFile{}, err
	}

	return ResolvedFile{
		Path:        absolutePath,
		Permission:  permission,
		OwnerUserID: ownerUserID,
	}, nil
}

// reimbursementOwner returns the user account of the employee a reimbursement
// belongs to, or nil when that employee has no account.
func (s *Service) reimbursementOwner(ctx context.Context, reimbursementID string) (*string, error) {
	item, err := s.reimbursementsRepo.GetByID(ctx, reimbursementID)
	if err != nil {
		if errors.Is(err, hrisrepo.ErrReimbursementNotFound) {
			return nil, ErrFileNotFound
		}
		return nil, err
	}
	employee, err := s.employeesRepo.GetEmployeeByID(ctx, item.EmployeeID)
	if err != nil {
		if errors.Is(err, hrisrepo.ErrEmployeeNotFound) {
			return nil, nil
		}
		return nil, err
	}
	return employee.UserID, nil
}

func (s *Service) safeJoin(relativePath string) (string, error) {
	basePath, err := filepath.Abs(s.uploadsDir)
	if err != nil {
		return "", fmt.Errorf("resolve uploads dir: %w", err)
	}

	candidatePath := filepath.Clean(filepath.Join(basePath, filepath.FromSlash(relativePath)))
	prefix := basePath + string(os.PathSeparator)
	if candidatePath != basePath && !strings.HasPrefix(candidatePath, prefix) {
		return "", ErrFileNotFound
	}

	return candidatePath, nil
}
