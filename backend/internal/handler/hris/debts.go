package hris

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"mime/multipart"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-playground/validator/v10"
	"github.com/google/uuid"

	hrisdto "github.com/kana-consultant/kantor/backend/internal/dto/hris"
	platformmiddleware "github.com/kana-consultant/kantor/backend/internal/middleware"
	"github.com/kana-consultant/kantor/backend/internal/rbac"
	"github.com/kana-consultant/kantor/backend/internal/response"
	hrisservice "github.com/kana-consultant/kantor/backend/internal/service/hris"
	"github.com/kana-consultant/kantor/backend/internal/uploads"
)

// DebtsHandler serves /hris/debts (Kasbon): employee loans and the company's
// debts to outside parties, with their installments and proof files.
type DebtsHandler struct {
	service    *hrisservice.DebtsService
	validator  *validator.Validate
	uploadsDir string
}

const (
	maxDebtUploadFiles     = 5
	maxDebtMultipartBytes  = 50 << 20
	debtUploadsSubdir      = "debts"
	debtAuditResource      = "debt"
	debtInstallmentAuditID = "debt_installment"
)

func NewDebtsHandler(service *hrisservice.DebtsService, uploadsDir string) *DebtsHandler {
	return &DebtsHandler{service: service, validator: newValidator(), uploadsDir: uploadsDir}
}

// RegisterRoutes: hris:debt:view/create let an employee see and file their own
// kasbon; view_all and manage (HR/Admin) cover everyone's and the company's
// debts. The service checks ownership and status on every call.
func (h *DebtsHandler) RegisterRoutes(router chi.Router) {
	view := platformmiddleware.RequirePermission("hris:debt:view")
	create := platformmiddleware.RequirePermission("hris:debt:create")
	manage := platformmiddleware.RequirePermission("hris:debt:manage")

	router.With(view).Get("/", h.list)
	router.With(view).Get("/summary", h.summary)
	router.With(create).Post("/", h.create)
	router.With(view).Get("/{debtID}", h.get)
	router.With(create).Put("/{debtID}", h.update)
	router.With(manage).Delete("/{debtID}", h.delete)
	router.With(create).Post("/{debtID}/cancel", h.cancel)
	router.With(manage).Patch("/{debtID}/review", h.review)
	router.With(manage).Post("/{debtID}/disburse", h.disburse)
	router.With(create).Post("/{debtID}/attachments", h.uploadAttachments)
	router.With(manage).Post("/{debtID}/installments", h.recordInstallment)
	router.With(create).Post("/{debtID}/repayments", h.submitRepayment)
	router.With(manage).Patch("/{debtID}/installments/{installmentID}/review", h.reviewInstallment)
	// The borrower may add files to, or withdraw, their own pending proof;
	// the service checks who may touch which installment.
	router.With(create).Post("/{debtID}/installments/{installmentID}/attachments", h.uploadInstallmentAttachments)
	router.With(create).Delete("/{debtID}/installments/{installmentID}", h.deleteInstallment)
}

func (h *DebtsHandler) list(w http.ResponseWriter, r *http.Request) {
	principal, ok := requirePrincipal(w, r)
	if !ok {
		return
	}
	values := r.URL.Query()
	query := hrisdto.ListDebtsQuery{
		Kind:       strings.TrimSpace(values.Get("kind")),
		Status:     strings.TrimSpace(values.Get("status")),
		EmployeeID: strings.TrimSpace(values.Get("employee_id")),
		Search:     strings.TrimSpace(values.Get("search")),
	}
	for key, target := range map[string]*int{"page": &query.Page, "per_page": &query.PerPage} {
		if raw := strings.TrimSpace(values.Get(key)); raw != "" {
			number, err := strconv.Atoi(raw)
			if err != nil {
				response.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Query validation failed", map[string]string{key: "must be a number"})
				return
			}
			*target = number
		}
	}
	if err := h.validator.Struct(query); err != nil {
		response.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Query validation failed", validationDetails(err))
		return
	}

	items, total, page, perPage, err := h.service.List(r.Context(), query, principal.UserID, principal.Cached)
	if err != nil {
		h.writeError(r.Context(), w, err)
		return
	}
	response.WriteJSON(w, http.StatusOK, items, map[string]int64{"page": int64(page), "per_page": int64(perPage), "total": total})
}

func (h *DebtsHandler) summary(w http.ResponseWriter, r *http.Request) {
	principal, ok := requirePrincipal(w, r)
	if !ok {
		return
	}
	summary, err := h.service.Summary(r.Context(), principal.UserID, principal.Cached)
	if err != nil {
		h.writeError(r.Context(), w, err)
		return
	}
	response.WriteJSON(w, http.StatusOK, summary, nil)
}

func (h *DebtsHandler) get(w http.ResponseWriter, r *http.Request) {
	principal, ok := requirePrincipal(w, r)
	if !ok {
		return
	}
	debtID, ok := uuidParam(w, r, "debtID")
	if !ok {
		return
	}
	detail, err := h.service.Get(r.Context(), debtID, principal.UserID, principal.Cached)
	if err != nil {
		h.writeError(r.Context(), w, err)
		return
	}
	response.WriteJSON(w, http.StatusOK, detail, nil)
}

func (h *DebtsHandler) create(w http.ResponseWriter, r *http.Request) {
	principal, ok := requirePrincipal(w, r)
	if !ok {
		return
	}
	var input hrisdto.CreateDebtRequest
	if !decodeAndValidate(h.validator, w, r, &input) {
		return
	}
	detail, err := h.service.Create(r.Context(), input, principal.UserID, principal.Cached)
	if err != nil {
		h.writeError(r.Context(), w, err)
		return
	}
	platformmiddleware.AuditLog(r.Context(), "create", "hris", debtAuditResource, detail.ID, nil, input)
	response.WriteJSON(w, http.StatusCreated, detail, nil)
}

func (h *DebtsHandler) update(w http.ResponseWriter, r *http.Request) {
	principal, ok := requirePrincipal(w, r)
	if !ok {
		return
	}
	debtID, ok := uuidParam(w, r, "debtID")
	if !ok {
		return
	}
	var input hrisdto.UpdateDebtRequest
	if !decodeAndValidate(h.validator, w, r, &input) {
		return
	}
	detail, err := h.service.Update(r.Context(), debtID, input, principal.UserID, principal.Cached)
	if err != nil {
		h.writeError(r.Context(), w, err)
		return
	}
	platformmiddleware.AuditLog(r.Context(), "update", "hris", debtAuditResource, debtID, nil, input)
	response.WriteJSON(w, http.StatusOK, detail, nil)
}

func (h *DebtsHandler) delete(w http.ResponseWriter, r *http.Request) {
	principal, ok := requirePrincipal(w, r)
	if !ok {
		return
	}
	debtID, ok := uuidParam(w, r, "debtID")
	if !ok {
		return
	}
	files, err := h.service.Delete(r.Context(), debtID, principal.UserID, principal.Cached)
	if err != nil {
		h.writeError(r.Context(), w, err)
		return
	}
	removeSavedAttachments(h.uploadsDir, files)
	platformmiddleware.AuditLog(r.Context(), "delete", "hris", debtAuditResource, debtID, nil, nil)
	response.WriteJSON(w, http.StatusOK, map[string]bool{"deleted": true}, nil)
}

func (h *DebtsHandler) cancel(w http.ResponseWriter, r *http.Request) {
	h.transition(w, r, "cancel", nil, func(ctx context.Context, debtID string, principal platformmiddleware.Principal) (hrisdto.DebtDetail, error) {
		return h.service.Cancel(ctx, debtID, principal.UserID, principal.Cached)
	})
}

func (h *DebtsHandler) review(w http.ResponseWriter, r *http.Request) {
	var input hrisdto.ReviewDebtRequest
	if !decodeAndValidate(h.validator, w, r, &input) {
		return
	}
	h.transition(w, r, "review", input, func(ctx context.Context, debtID string, principal platformmiddleware.Principal) (hrisdto.DebtDetail, error) {
		return h.service.Review(ctx, debtID, input, principal.UserID, principal.Cached)
	})
}

func (h *DebtsHandler) disburse(w http.ResponseWriter, r *http.Request) {
	var input hrisdto.DisburseDebtRequest
	if !decodeAndValidate(h.validator, w, r, &input) {
		return
	}
	h.transition(w, r, "disburse", input, func(ctx context.Context, debtID string, principal platformmiddleware.Principal) (hrisdto.DebtDetail, error) {
		return h.service.Disburse(ctx, debtID, input, principal.UserID, principal.Cached)
	})
}

func (h *DebtsHandler) transition(w http.ResponseWriter, r *http.Request, action string, payload any, run func(ctx context.Context, debtID string, principal platformmiddleware.Principal) (hrisdto.DebtDetail, error)) {
	principal, ok := requirePrincipal(w, r)
	if !ok {
		return
	}
	debtID, ok := uuidParam(w, r, "debtID")
	if !ok {
		return
	}
	detail, err := run(r.Context(), debtID, principal)
	if err != nil {
		h.writeError(r.Context(), w, err)
		return
	}
	platformmiddleware.AuditLog(r.Context(), action, "hris", debtAuditResource, debtID, nil, payload)
	response.WriteJSON(w, http.StatusOK, detail, nil)
}

func (h *DebtsHandler) recordInstallment(w http.ResponseWriter, r *http.Request) {
	h.createInstallment(w, r, h.service.RecordInstallment)
}

// submitRepayment: the borrower sends a repayment proof for HR to confirm.
func (h *DebtsHandler) submitRepayment(w http.ResponseWriter, r *http.Request) {
	h.createInstallment(w, r, h.service.SubmitRepayment)
}

func (h *DebtsHandler) createInstallment(w http.ResponseWriter, r *http.Request, run func(ctx context.Context, id string, request hrisdto.CreateDebtInstallmentRequest, actorID string, perms *rbac.CachedPermissions) (hrisdto.DebtDetail, string, error)) {
	principal, ok := requirePrincipal(w, r)
	if !ok {
		return
	}
	debtID, ok := uuidParam(w, r, "debtID")
	if !ok {
		return
	}
	var input hrisdto.CreateDebtInstallmentRequest
	if !decodeAndValidate(h.validator, w, r, &input) {
		return
	}
	detail, installmentID, err := run(r.Context(), debtID, input, principal.UserID, principal.Cached)
	if err != nil {
		h.writeError(r.Context(), w, err)
		return
	}
	platformmiddleware.AuditLog(r.Context(), "create", "hris", debtInstallmentAuditID, installmentID, nil, input)
	response.WriteJSON(w, http.StatusCreated, struct {
		hrisdto.DebtDetail
		InstallmentID string `json:"installment_id"`
	}{detail, installmentID}, nil)
}

func (h *DebtsHandler) reviewInstallment(w http.ResponseWriter, r *http.Request) {
	principal, ok := requirePrincipal(w, r)
	if !ok {
		return
	}
	debtID, ok := uuidParam(w, r, "debtID")
	if !ok {
		return
	}
	installmentID, ok := uuidParam(w, r, "installmentID")
	if !ok {
		return
	}
	var input hrisdto.ReviewDebtInstallmentRequest
	if !decodeAndValidate(h.validator, w, r, &input) {
		return
	}
	detail, err := h.service.ReviewInstallment(r.Context(), debtID, installmentID, input, principal.UserID, principal.Cached)
	if err != nil {
		h.writeError(r.Context(), w, err)
		return
	}
	platformmiddleware.AuditLog(r.Context(), "review", "hris", debtInstallmentAuditID, installmentID, nil, input)
	response.WriteJSON(w, http.StatusOK, detail, nil)
}

func (h *DebtsHandler) deleteInstallment(w http.ResponseWriter, r *http.Request) {
	principal, ok := requirePrincipal(w, r)
	if !ok {
		return
	}
	debtID, ok := uuidParam(w, r, "debtID")
	if !ok {
		return
	}
	installmentID, ok := uuidParam(w, r, "installmentID")
	if !ok {
		return
	}
	detail, files, err := h.service.DeleteInstallment(r.Context(), debtID, installmentID, principal.UserID, principal.Cached)
	if err != nil {
		h.writeError(r.Context(), w, err)
		return
	}
	removeSavedAttachments(h.uploadsDir, files)
	platformmiddleware.AuditLog(r.Context(), "delete", "hris", debtInstallmentAuditID, installmentID, nil, nil)
	response.WriteJSON(w, http.StatusOK, detail, nil)
}

func (h *DebtsHandler) uploadAttachments(w http.ResponseWriter, r *http.Request) {
	h.upload(w, r, "", func(ctx context.Context, debtID string, paths []string, principal platformmiddleware.Principal) (hrisdto.DebtDetail, error) {
		return h.service.AddAttachments(ctx, debtID, paths, principal.UserID, principal.Cached)
	})
}

func (h *DebtsHandler) uploadInstallmentAttachments(w http.ResponseWriter, r *http.Request) {
	installmentID, ok := uuidParam(w, r, "installmentID")
	if !ok {
		return
	}
	h.upload(w, r, installmentID, func(ctx context.Context, debtID string, paths []string, principal platformmiddleware.Principal) (hrisdto.DebtDetail, error) {
		return h.service.AddInstallmentAttachments(ctx, debtID, installmentID, paths, principal.UserID, principal.Cached)
	})
}

// upload saves the multipart "files" under uploads/debts/<debtID>/, hands the
// paths to store, and removes the files again when storing fails.
func (h *DebtsHandler) upload(w http.ResponseWriter, r *http.Request, installmentID string, store func(ctx context.Context, debtID string, paths []string, principal platformmiddleware.Principal) (hrisdto.DebtDetail, error)) {
	principal, ok := requirePrincipal(w, r)
	if !ok {
		return
	}
	debtID, ok := uuidParam(w, r, "debtID")
	if !ok {
		return
	}

	r.Body = http.MaxBytesReader(w, r.Body, maxDebtMultipartBytes)
	if err := r.ParseMultipartForm(maxDebtMultipartBytes); err != nil {
		if platformmiddleware.IsBodyTooLargeError(err) {
			platformmiddleware.WriteBodyTooLargeError(w)
			return
		}
		response.WriteError(w, http.StatusBadRequest, "INVALID_MULTIPART", "Upload bukti harus memakai multipart form data", nil)
		return
	}
	files := r.MultipartForm.File["files"]
	if len(files) == 0 {
		response.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Pilih minimal satu file", map[string]string{"files": "required"})
		return
	}
	if len(files) > maxDebtUploadFiles {
		response.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", fmt.Sprintf("Maksimal %d file sekali upload", maxDebtUploadFiles), map[string]string{"files": "too_many_files"})
		return
	}

	paths, err := saveDebtFiles(h.uploadsDir, debtID, files)
	if err != nil {
		if errors.Is(err, errAttachmentValidation) {
			response.WriteError(w, http.StatusBadRequest, "ATTACHMENT_UPLOAD_FAILED", err.Error(), nil)
			return
		}
		response.WriteError(w, http.StatusInternalServerError, "ATTACHMENT_STORAGE_FAILED", "Penyimpanan file sedang tidak tersedia", nil)
		return
	}
	detail, err := store(r.Context(), debtID, paths, principal)
	if err != nil {
		removeSavedAttachments(h.uploadsDir, paths)
		h.writeError(r.Context(), w, err)
		return
	}
	resource, resourceID := debtAuditResource, debtID
	if installmentID != "" {
		resource, resourceID = debtInstallmentAuditID, installmentID
	}
	platformmiddleware.AuditLog(r.Context(), "upload_attachments", "hris", resource, resourceID, nil, nil)
	response.WriteJSON(w, http.StatusOK, detail, nil)
}

// saveDebtFiles accepts the same files as reimbursement proofs: images and
// PDF, up to 10 MB each.
func saveDebtFiles(baseUploadsDir string, debtID string, files []*multipart.FileHeader) ([]string, error) {
	relativeDir := filepath.Join(debtUploadsSubdir, debtID)
	dir := filepath.Join(baseUploadsDir, relativeDir)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return nil, fmt.Errorf("%w: %w", errAttachmentStorage, err)
	}

	paths := make([]string, 0, len(files))
	for _, file := range files {
		if _, err := uploads.ValidateMultipartFile(uploads.KindReimbursement, file); err != nil {
			removeSavedAttachments(baseUploadsDir, paths)
			return nil, fmt.Errorf("%w: %w", errAttachmentValidation, err)
		}
		filename := strconv.FormatInt(time.Now().UnixNano(), 10) + "-" + sanitizeFilename(filepath.Base(file.Filename))
		if err := copyUpload(file, filepath.Join(dir, filename)); err != nil {
			removeSavedAttachments(baseUploadsDir, paths)
			return nil, fmt.Errorf("%w: %w", errAttachmentStorage, err)
		}
		paths = append(paths, filepath.ToSlash(filepath.Join(relativeDir, filename)))
	}
	return paths, nil
}

func copyUpload(file *multipart.FileHeader, destination string) error {
	src, err := file.Open()
	if err != nil {
		return err
	}
	defer src.Close()
	dst, err := os.Create(destination)
	if err != nil {
		return err
	}
	if _, err := io.Copy(dst, src); err != nil {
		_ = dst.Close()
		_ = os.Remove(destination)
		return err
	}
	return dst.Close()
}

func requirePrincipal(w http.ResponseWriter, r *http.Request) (platformmiddleware.Principal, bool) {
	principal, ok := platformmiddleware.PrincipalFromContext(r.Context())
	if !ok {
		response.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication is required", nil)
	}
	return principal, ok
}

func uuidParam(w http.ResponseWriter, r *http.Request, name string) (string, bool) {
	value := strings.TrimSpace(chi.URLParam(r, name))
	if _, err := uuid.Parse(value); err != nil {
		response.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Path validation failed", map[string]string{name: "must be a valid UUID"})
		return "", false
	}
	return value, true
}

func (h *DebtsHandler) writeError(ctx context.Context, w http.ResponseWriter, err error) {
	var validationErr *hrisservice.DebtValidationError
	switch {
	case errors.As(err, &validationErr):
		response.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", validationErr.Message, map[string]string{validationErr.Field: validationErr.Message})
	case errors.Is(err, hrisservice.ErrDebtNotFound), errors.Is(err, hrisservice.ErrDebtInstallmentNotFound):
		response.WriteError(w, http.StatusNotFound, "DEBT_NOT_FOUND", err.Error(), nil)
	case errors.Is(err, hrisservice.ErrDebtForbidden), errors.Is(err, hrisservice.ErrDebtNoEmployeeProfile):
		response.WriteError(w, http.StatusForbidden, "FORBIDDEN", err.Error(), nil)
	case errors.Is(err, hrisservice.ErrDebtInvalidState):
		response.WriteError(w, http.StatusConflict, "INVALID_STATE", err.Error(), nil)
	case errors.Is(err, hrisservice.ErrDebtOverpaid), errors.Is(err, hrisservice.ErrDebtRepaymentTooLarge):
		response.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", err.Error(), map[string]string{"amount": err.Error()})
	case errors.Is(err, hrisservice.ErrDebtAttachmentLimit):
		response.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", err.Error(), map[string]string{"files": "attachment_limit_exceeded"})
	default:
		slog.ErrorContext(ctx, "unexpected debt error", "error", err)
		response.WriteInternalError(ctx, w, err, "An unexpected error occurred")
	}
}
