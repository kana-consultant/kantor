package auth

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"

	"github.com/kana-consultant/kantor/backend/internal/dto"
	platformmiddleware "github.com/kana-consultant/kantor/backend/internal/middleware"
	authrepo "github.com/kana-consultant/kantor/backend/internal/repository/auth"
	"github.com/kana-consultant/kantor/backend/internal/response"
	authservice "github.com/kana-consultant/kantor/backend/internal/service/auth"
)

func (h *Handler) ListRoles(w http.ResponseWriter, r *http.Request) {
	isSystem, err := parseOptionalBool(r.URL.Query().Get("is_system"))
	if err != nil {
		response.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "is_system must be true or false", map[string]string{"is_system": "invalid_boolean"})
		return
	}
	isActive, err := parseOptionalBool(r.URL.Query().Get("is_active"))
	if err != nil {
		response.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "is_active must be true or false", map[string]string{"is_active": "invalid_boolean"})
		return
	}

	items, err := h.service.ListRoles(r.Context(), authrepo.RoleListParams{
		Search:   strings.TrimSpace(r.URL.Query().Get("search")),
		IsSystem: isSystem,
		IsActive: isActive,
	})
	if err != nil {
		response.WriteInternalError(r.Context(), w, err, "Failed to list roles")
		return
	}

	response.WriteJSON(w, http.StatusOK, items, nil)
}

func (h *Handler) GetRole(w http.ResponseWriter, r *http.Request) {
	item, err := h.service.GetRoleDetail(r.Context(), chi.URLParam(r, "roleID"))
	if err != nil {
		response.WriteError(w, http.StatusNotFound, "ROLE_NOT_FOUND", "Role not found", nil)
		return
	}
	response.WriteJSON(w, http.StatusOK, item, nil)
}

func (h *Handler) CreateRole(w http.ResponseWriter, r *http.Request) {
	principal, ok := platformmiddleware.PrincipalFromContext(r.Context())
	if !ok {
		response.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Authenticated principal is missing", nil)
		return
	}

	var input dto.UpsertRoleRequest
	if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
		response.WriteError(w, http.StatusBadRequest, "INVALID_JSON", "Request body must be valid JSON", nil)
		return
	}
	if err := h.validator.Struct(input); err != nil {
		response.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Request validation failed", validationDetails(err))
		return
	}

	item, err := h.service.CreateRole(r.Context(), authrepo.UpsertRoleParams{
		Name:           strings.TrimSpace(input.Name),
		Slug:           strings.ToLower(strings.TrimSpace(input.Slug)),
		Description:    strings.TrimSpace(input.Description),
		HierarchyLevel: input.HierarchyLevel,
		PermissionIDs:  input.PermissionIDs,
	}, principal.UserID)
	if err != nil {
		h.writeRoleError(r.Context(), w, err)
		return
	}

	platformmiddleware.AuditLog(r.Context(), "create", "admin", "role", item.ID, nil, item)
	response.WriteJSON(w, http.StatusCreated, item, nil)
}

func (h *Handler) UpdateRole(w http.ResponseWriter, r *http.Request) {
	roleID := chi.URLParam(r, "roleID")
	previous, previousErr := h.service.GetRoleDetail(r.Context(), roleID)
	if previousErr != nil {
		h.writeRoleError(r.Context(), w, previousErr)
		return
	}

	var input dto.UpsertRoleRequest
	if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
		response.WriteError(w, http.StatusBadRequest, "INVALID_JSON", "Request body must be valid JSON", nil)
		return
	}
	if err := h.validator.Struct(input); err != nil {
		response.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Request validation failed", validationDetails(err))
		return
	}

	item, err := h.service.UpdateRole(r.Context(), roleID, authrepo.UpsertRoleParams{
		Name:           strings.TrimSpace(input.Name),
		Slug:           strings.ToLower(strings.TrimSpace(input.Slug)),
		Description:    strings.TrimSpace(input.Description),
		HierarchyLevel: input.HierarchyLevel,
		PermissionIDs:  input.PermissionIDs,
	})
	if err != nil {
		h.writeRoleError(r.Context(), w, err)
		return
	}

	platformmiddleware.AuditLog(r.Context(), "update", "admin", "role", roleID, previous, item)
	response.WriteJSON(w, http.StatusOK, item, nil)
}

func (h *Handler) DeleteRole(w http.ResponseWriter, r *http.Request) {
	roleID := chi.URLParam(r, "roleID")
	previous, previousErr := h.service.GetRoleDetail(r.Context(), roleID)
	if previousErr != nil {
		h.writeRoleError(r.Context(), w, previousErr)
		return
	}

	if err := h.service.DeleteRole(r.Context(), roleID); err != nil {
		h.writeRoleError(r.Context(), w, err)
		return
	}

	platformmiddleware.AuditLog(r.Context(), "delete", "admin", "role", roleID, previous, nil)
	response.WriteJSON(w, http.StatusOK, map[string]bool{"success": true}, nil)
}

func (h *Handler) ToggleRole(w http.ResponseWriter, r *http.Request) {
	roleID := chi.URLParam(r, "roleID")
	previous, previousErr := h.service.GetRoleDetail(r.Context(), roleID)
	if previousErr != nil {
		h.writeRoleError(r.Context(), w, previousErr)
		return
	}

	item, err := h.service.ToggleRole(r.Context(), roleID)
	if err != nil {
		h.writeRoleError(r.Context(), w, err)
		return
	}

	platformmiddleware.AuditLog(r.Context(), "update", "admin", "role", roleID, previous, item)
	response.WriteJSON(w, http.StatusOK, item, nil)
}

func (h *Handler) DuplicateRole(w http.ResponseWriter, r *http.Request) {
	principal, ok := platformmiddleware.PrincipalFromContext(r.Context())
	if !ok {
		response.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Authenticated principal is missing", nil)
		return
	}

	item, err := h.service.DuplicateRole(r.Context(), chi.URLParam(r, "roleID"), principal.UserID)
	if err != nil {
		h.writeRoleError(r.Context(), w, err)
		return
	}

	platformmiddleware.AuditLog(r.Context(), "create", "admin", "role", item.ID, nil, map[string]any{
		"duplicated_from": chi.URLParam(r, "roleID"),
		"role":            item,
	})
	response.WriteJSON(w, http.StatusCreated, item, nil)
}

func (h *Handler) ListPermissions(w http.ResponseWriter, r *http.Request) {
	items, err := h.service.ListPermissionGroups(r.Context())
	if err != nil {
		response.WriteInternalError(r.Context(), w, err, "Failed to list permissions")
		return
	}

	response.WriteJSON(w, http.StatusOK, map[string]any{"modules": items}, nil)
}

func (h *Handler) GetSettings(w http.ResponseWriter, r *http.Request) {
	settings, err := h.service.GetSettings(r.Context())
	if err != nil {
		response.WriteInternalError(r.Context(), w, err, "Failed to load settings")
		return
	}

	response.WriteJSON(w, http.StatusOK, settings, nil)
}

func (h *Handler) ListSettingsDepartments(w http.ResponseWriter, r *http.Request) {
	items, err := h.service.ListSettingsDepartments(r.Context())
	if err != nil {
		response.WriteInternalError(r.Context(), w, err, "Failed to load departments")
		return
	}

	response.WriteJSON(w, http.StatusOK, items, nil)
}

func (h *Handler) UpdateDefaultRoles(w http.ResponseWriter, r *http.Request) {
	principal, ok := platformmiddleware.PrincipalFromContext(r.Context())
	if !ok {
		response.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Authenticated principal is missing", nil)
		return
	}

	previous, err := h.service.GetSettings(r.Context())
	if err != nil {
		response.WriteInternalError(r.Context(), w, err, "Failed to load current settings")
		return
	}

	var input dto.UpdateDefaultRolesRequest
	if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
		response.WriteError(w, http.StatusBadRequest, "INVALID_JSON", "Request body must be valid JSON", nil)
		return
	}
	if err := h.validator.Struct(input); err != nil {
		response.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Request validation failed", validationDetails(err))
		return
	}

	if err := h.service.UpdateDefaultRoles(r.Context(), principal.UserID, input.DefaultRoles); err != nil {
		if err == authrepo.ErrInvalidModuleRole {
			response.WriteError(w, http.StatusBadRequest, "INVALID_MODULE_ROLE", "Default role mapping contains an invalid role", nil)
			return
		}
		response.WriteInternalError(r.Context(), w, err, "Failed to update default roles")
		return
	}

	settings, err := h.service.GetSettings(r.Context())
	if err != nil {
		response.WriteInternalError(r.Context(), w, err, "Default roles updated but failed to fetch settings")
		return
	}

	platformmiddleware.AuditLog(r.Context(), "update", "admin", "system_setting", "default_roles", previous.DefaultRoles, settings.DefaultRoles)
	response.WriteJSON(w, http.StatusOK, settings, nil)
}

func (h *Handler) UpdateAutoCreateEmployee(w http.ResponseWriter, r *http.Request) {
	principal, ok := platformmiddleware.PrincipalFromContext(r.Context())
	if !ok {
		response.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Authenticated principal is missing", nil)
		return
	}

	previous, err := h.service.GetSettings(r.Context())
	if err != nil {
		response.WriteInternalError(r.Context(), w, err, "Failed to load current settings")
		return
	}

	var input dto.UpdateAutoCreateEmployeeRequest
	if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
		response.WriteError(w, http.StatusBadRequest, "INVALID_JSON", "Request body must be valid JSON", nil)
		return
	}

	if err := h.service.UpdateAutoCreateEmployee(r.Context(), principal.UserID, authrepo.AutoCreateEmployeeSetting{
		Enabled:             input.Enabled,
		DefaultDepartmentID: input.DefaultDepartmentID,
	}); err != nil {
		response.WriteInternalError(r.Context(), w, err, "Failed to update auto-create employee setting")
		return
	}

	settings, err := h.service.GetSettings(r.Context())
	if err != nil {
		response.WriteInternalError(r.Context(), w, err, "Setting updated but failed to fetch settings")
		return
	}

	platformmiddleware.AuditLog(r.Context(), "update", "admin", "system_setting", "auto_create_employee", previous.AutoCreateEmployee, settings.AutoCreateEmployee)
	response.WriteJSON(w, http.StatusOK, settings, nil)
}

func (h *Handler) UpdateMailDelivery(w http.ResponseWriter, r *http.Request) {
	principal, ok := platformmiddleware.PrincipalFromContext(r.Context())
	if !ok {
		response.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Authenticated principal is missing", nil)
		return
	}

	previous, err := h.service.GetSettings(r.Context())
	if err != nil {
		response.WriteInternalError(r.Context(), w, err, "Failed to load current settings")
		return
	}

	var input dto.UpdateMailDeliveryRequest
	if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
		response.WriteError(w, http.StatusBadRequest, "INVALID_JSON", "Request body must be valid JSON", nil)
		return
	}
	if err := h.validator.Struct(input); err != nil {
		response.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Request validation failed", validationDetails(err))
		return
	}

	if err := h.service.UpdateMailDelivery(r.Context(), principal.UserID, input); err != nil {
		response.WriteInternalError(r.Context(), w, err, "Failed to update mail delivery setting")
		return
	}

	settings, err := h.service.GetSettings(r.Context())
	if err != nil {
		response.WriteInternalError(r.Context(), w, err, "Setting updated but failed to fetch settings")
		return
	}

	platformmiddleware.AuditLog(r.Context(), "update", "admin", "system_setting", "mail_delivery", previous.MailDelivery, settings.MailDelivery)
	response.WriteJSON(w, http.StatusOK, settings, nil)
}

func (h *Handler) UpdateReimbursementReminder(w http.ResponseWriter, r *http.Request) {
	principal, ok := platformmiddleware.PrincipalFromContext(r.Context())
	if !ok {
		response.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Authenticated principal is missing", nil)
		return
	}

	previous, err := h.service.GetSettings(r.Context())
	if err != nil {
		response.WriteInternalError(r.Context(), w, err, "Failed to load current settings")
		return
	}

	var input dto.UpdateReimbursementReminderRequest
	if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
		response.WriteError(w, http.StatusBadRequest, "INVALID_JSON", "Request body must be valid JSON", nil)
		return
	}
	if err := h.validator.Struct(input); err != nil {
		response.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Request validation failed", validationDetails(err))
		return
	}

	if err := h.service.UpdateReimbursementReminder(r.Context(), principal.UserID, input); err != nil {
		response.WriteInternalError(r.Context(), w, err, "Failed to update reimbursement reminder setting")
		return
	}

	settings, err := h.service.GetSettings(r.Context())
	if err != nil {
		response.WriteInternalError(r.Context(), w, err, "Setting updated but failed to fetch settings")
		return
	}

	platformmiddleware.AuditLog(r.Context(), "update", "admin", "system_setting", "reimbursement_reminder", previous.ReimbursementReminder, settings.ReimbursementReminder)
	response.WriteJSON(w, http.StatusOK, settings, nil)
}

func (h *Handler) UpdateLeadFollowUp(w http.ResponseWriter, r *http.Request) {
	principal, ok := platformmiddleware.PrincipalFromContext(r.Context())
	if !ok {
		response.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Authenticated principal is missing", nil)
		return
	}

	previous, err := h.service.GetSettings(r.Context())
	if err != nil {
		response.WriteInternalError(r.Context(), w, err, "Failed to load current settings")
		return
	}

	var input dto.UpdateLeadFollowUpRequest
	if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
		response.WriteError(w, http.StatusBadRequest, "INVALID_JSON", "Request body must be valid JSON", nil)
		return
	}
	if err := h.validator.Struct(input); err != nil {
		response.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Request validation failed", validationDetails(err))
		return
	}

	if err := h.service.UpdateLeadFollowUp(r.Context(), principal.UserID, input); err != nil {
		response.WriteInternalError(r.Context(), w, err, "Failed to update lead follow-up setting")
		return
	}

	settings, err := h.service.GetSettings(r.Context())
	if err != nil {
		response.WriteInternalError(r.Context(), w, err, "Setting updated but failed to fetch settings")
		return
	}

	platformmiddleware.AuditLog(r.Context(), "update", "admin", "system_setting", "lead_follow_up_reminder", previous.LeadFollowUp, settings.LeadFollowUp)
	response.WriteJSON(w, http.StatusOK, settings, nil)
}

func (h *Handler) GetDocumentMail(w http.ResponseWriter, r *http.Request) {
	if !h.requireDocumentMail(w) {
		return
	}
	setting, err := h.documentMail.GetSettings(r.Context())
	if err != nil {
		response.WriteInternalError(r.Context(), w, err, "Failed to load document mail setting")
		return
	}
	response.WriteJSON(w, http.StatusOK, setting, nil)
}

func (h *Handler) UpdateDocumentMail(w http.ResponseWriter, r *http.Request) {
	if !h.requireDocumentMail(w) {
		return
	}
	principal, ok := platformmiddleware.PrincipalFromContext(r.Context())
	if !ok {
		response.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Authenticated principal is missing", nil)
		return
	}

	var input dto.UpdateDocumentMailRequest
	if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
		response.WriteError(w, http.StatusBadRequest, "INVALID_JSON", "Request body must be valid JSON", nil)
		return
	}
	if err := h.validator.Struct(input); err != nil {
		response.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Request validation failed", validationDetails(err))
		return
	}

	setting, changed, err := h.documentMail.UpdateSettings(r.Context(), principal.UserID, input)
	if err != nil {
		h.writeDocumentMailError(r.Context(), w, err, "Failed to update document mail setting")
		return
	}

	// Field names only: the audit trail must never hold the address history
	// or anything derived from the app password.
	if len(changed) > 0 {
		platformmiddleware.AuditLog(r.Context(), "update", "admin", "system_setting", "document_mail", nil, map[string]any{
			"changed_fields": changed,
		})
	}
	response.WriteJSON(w, http.StatusOK, setting, nil)
}

func (h *Handler) SendDocumentMailTest(w http.ResponseWriter, r *http.Request) {
	if !h.requireDocumentMail(w) {
		return
	}
	principal, ok := platformmiddleware.PrincipalFromContext(r.Context())
	if !ok {
		response.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Authenticated principal is missing", nil)
		return
	}

	result, err := h.documentMail.SendTest(r.Context(), principal.UserID)
	if err != nil {
		h.writeDocumentMailError(r.Context(), w, err, "Failed to send test email")
		return
	}

	auditValue := map[string]any{
		"delivery_id": result.DeliveryID,
		"recipient":   maskEmailAddress(result.Recipient),
		"sent":        result.Sent,
	}
	if result.ErrorCategory != nil {
		auditValue["error_category"] = *result.ErrorCategory
	}
	platformmiddleware.AuditLog(r.Context(), "send_test", "admin", "system_setting", "document_mail", nil, auditValue)
	response.WriteJSON(w, http.StatusOK, result, nil)
}

func (h *Handler) requireDocumentMail(w http.ResponseWriter) bool {
	if h.documentMail == nil {
		response.WriteError(w, http.StatusServiceUnavailable, "DOCUMENT_MAIL_UNAVAILABLE", "Email Dokumen tidak tersedia", nil)
		return false
	}
	return true
}

func (h *Handler) writeDocumentMailError(ctx context.Context, w http.ResponseWriter, err error, fallback string) {
	switch {
	case errors.Is(err, authservice.ErrDocumentMailUsernameRequired):
		response.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", err.Error(), map[string]string{"smtp_username": "required"})
	case errors.Is(err, authservice.ErrDocumentMailUsernameInvalid):
		response.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", err.Error(), map[string]string{"smtp_username": "email"})
	case errors.Is(err, authservice.ErrDocumentMailPasswordRequired):
		response.WriteError(w, http.StatusBadRequest, "SMTP_PASSWORD_REQUIRED", err.Error(), map[string]string{"smtp_password": "required"})
	case errors.Is(err, authservice.ErrDocumentMailNotReady):
		response.WriteError(w, http.StatusConflict, "DOCUMENT_MAIL_NOT_READY", err.Error(), nil)
	case errors.Is(err, authservice.ErrDocumentMailInFlight):
		response.WriteError(w, http.StatusConflict, "DOCUMENT_MAIL_IN_FLIGHT", err.Error(), nil)
	case errors.Is(err, authservice.ErrDocumentMailInvalidRequest):
		response.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Alamat penerima tidak valid", nil)
	default:
		response.WriteInternalError(ctx, w, err, fallback)
	}
}

// maskEmailAddress keeps the first two characters of the local part and the
// domain ("su***@kantor.local") for audit metadata.
func maskEmailAddress(address string) string {
	local, domain, found := strings.Cut(strings.TrimSpace(address), "@")
	if !found {
		return "***"
	}
	visible := local
	if len(visible) > 2 {
		visible = visible[:2]
	}
	return visible + "***@" + domain
}

func (h *Handler) ListModules(w http.ResponseWriter, r *http.Request) {
	items, err := h.service.ListModules(r.Context())
	if err != nil {
		response.WriteInternalError(r.Context(), w, err, "Failed to list modules")
		return
	}
	response.WriteJSON(w, http.StatusOK, items, nil)
}

func (h *Handler) writeRoleError(ctx context.Context, w http.ResponseWriter, err error) {
	switch err {
	case authrepo.ErrRoleNotFound:
		response.WriteError(w, http.StatusNotFound, "ROLE_NOT_FOUND", err.Error(), nil)
	case authrepo.ErrRoleSlugExists:
		response.WriteError(w, http.StatusConflict, "ROLE_SLUG_EXISTS", err.Error(), nil)
	case authrepo.ErrReservedRoleSlug:
		response.WriteError(w, http.StatusBadRequest, "ROLE_SLUG_RESERVED", err.Error(), nil)
	case authrepo.ErrSystemRoleImmutable:
		response.WriteError(w, http.StatusConflict, "SYSTEM_ROLE_IMMUTABLE", err.Error(), nil)
	case authrepo.ErrRoleHasAssignments:
		response.WriteError(w, http.StatusConflict, "ROLE_HAS_ASSIGNMENTS", err.Error(), nil)
	default:
		response.WriteInternalError(ctx, w, err, "An unexpected error occurred")
	}
}
