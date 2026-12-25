package operational

import (
	"context"
	"errors"
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/go-playground/validator/v10"

	operationaldto "github.com/kana-consultant/kantor/backend/internal/dto/operational"
	"github.com/kana-consultant/kantor/backend/internal/httputil"
	platformmiddleware "github.com/kana-consultant/kantor/backend/internal/middleware"
	"github.com/kana-consultant/kantor/backend/internal/response"
	operationalservice "github.com/kana-consultant/kantor/backend/internal/service/operational"
)

const projectRevisionAuditResource = "project_revision"

// ProjectContractsHandler serves the contract, the client revisions and the
// timeline of one project. Mount it behind RequireProjectAccess.
type ProjectContractsHandler struct {
	service   *operationalservice.ProjectContractsService
	validator *validator.Validate
}

func NewProjectContractsHandler(service *operationalservice.ProjectContractsService) *ProjectContractsHandler {
	return &ProjectContractsHandler{service: service, validator: httputil.NewValidator()}
}

// RegisterRoutes mounts below /operational.
func (h *ProjectContractsHandler) RegisterRoutes(router chi.Router) {
	view := platformmiddleware.RequirePermission("operational:project:view")
	edit := platformmiddleware.RequirePermission("operational:project:edit")

	router.With(view).Get("/projects/{projectID}/contract", h.get)
	router.With(edit).Put("/projects/{projectID}/contract", h.update)
	router.With(edit).Post("/projects/{projectID}/revisions", h.createRevision)
	router.With(edit).Put("/projects/{projectID}/revisions/{revisionID}", h.updateRevision)
	router.With(edit).Delete("/projects/{projectID}/revisions/{revisionID}", h.deleteRevision)
	router.With(platformmiddleware.RequirePermission("operational:task:view")).Get("/projects/{projectID}/timeline", h.timeline)
}

func (h *ProjectContractsHandler) get(w http.ResponseWriter, r *http.Request) {
	projectID, ok := validateProjectIDParam(w, chi.URLParam(r, "projectID"))
	if !ok {
		return
	}
	contract, err := h.service.Get(r.Context(), projectID)
	if err != nil {
		h.writeError(r.Context(), w, err)
		return
	}
	response.WriteJSON(w, http.StatusOK, contract, nil)
}

func (h *ProjectContractsHandler) update(w http.ResponseWriter, r *http.Request) {
	projectID, ok := validateProjectIDParam(w, chi.URLParam(r, "projectID"))
	if !ok {
		return
	}
	principal, ok := platformmiddleware.PrincipalFromContext(r.Context())
	if !ok {
		response.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Authenticated principal is missing", nil)
		return
	}
	var input operationaldto.UpdateProjectContractRequest
	if !httputil.DecodeAndValidate(h.validator, w, r, &input) {
		return
	}
	contract, err := h.service.Update(r.Context(), projectID, input, principal.Can("operational:legal_document:view"))
	if err != nil {
		h.writeError(r.Context(), w, err)
		return
	}
	platformmiddleware.AuditLog(r.Context(), "update", "operational", "project_contract", projectID, nil, input)
	response.WriteJSON(w, http.StatusOK, contract, nil)
}

func (h *ProjectContractsHandler) createRevision(w http.ResponseWriter, r *http.Request) {
	projectID, ok := validateProjectIDParam(w, chi.URLParam(r, "projectID"))
	if !ok {
		return
	}
	principal, ok := platformmiddleware.PrincipalFromContext(r.Context())
	if !ok {
		response.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Authenticated principal is missing", nil)
		return
	}
	var input operationaldto.ProjectRevisionRequest
	if !httputil.DecodeAndValidate(h.validator, w, r, &input) {
		return
	}
	contract, revisionID, err := h.service.CreateRevision(r.Context(), projectID, input, principal.UserID)
	if err != nil {
		h.writeError(r.Context(), w, err)
		return
	}
	platformmiddleware.AuditLog(r.Context(), "create", "operational", projectRevisionAuditResource, revisionID, nil, input)
	response.WriteJSON(w, http.StatusCreated, contract, nil)
}

func (h *ProjectContractsHandler) updateRevision(w http.ResponseWriter, r *http.Request) {
	projectID, ok := validateProjectIDParam(w, chi.URLParam(r, "projectID"))
	if !ok {
		return
	}
	revisionID, ok := validateKanbanUUIDParam(w, "revisionID", chi.URLParam(r, "revisionID"))
	if !ok {
		return
	}
	var input operationaldto.ProjectRevisionRequest
	if !httputil.DecodeAndValidate(h.validator, w, r, &input) {
		return
	}
	contract, err := h.service.UpdateRevision(r.Context(), projectID, revisionID, input)
	if err != nil {
		h.writeError(r.Context(), w, err)
		return
	}
	platformmiddleware.AuditLog(r.Context(), "update", "operational", projectRevisionAuditResource, revisionID, nil, input)
	response.WriteJSON(w, http.StatusOK, contract, nil)
}

func (h *ProjectContractsHandler) deleteRevision(w http.ResponseWriter, r *http.Request) {
	projectID, ok := validateProjectIDParam(w, chi.URLParam(r, "projectID"))
	if !ok {
		return
	}
	revisionID, ok := validateKanbanUUIDParam(w, "revisionID", chi.URLParam(r, "revisionID"))
	if !ok {
		return
	}
	contract, err := h.service.DeleteRevision(r.Context(), projectID, revisionID)
	if err != nil {
		h.writeError(r.Context(), w, err)
		return
	}
	platformmiddleware.AuditLog(r.Context(), "delete", "operational", projectRevisionAuditResource, revisionID, nil, nil)
	response.WriteJSON(w, http.StatusOK, contract, nil)
}

func (h *ProjectContractsHandler) timeline(w http.ResponseWriter, r *http.Request) {
	projectID, ok := validateProjectIDParam(w, chi.URLParam(r, "projectID"))
	if !ok {
		return
	}
	timeline, err := h.service.Timeline(r.Context(), projectID)
	if err != nil {
		h.writeError(r.Context(), w, err)
		return
	}
	response.WriteJSON(w, http.StatusOK, timeline, nil)
}

func (h *ProjectContractsHandler) writeError(ctx context.Context, w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, operationalservice.ErrProjectNotFound):
		response.WriteError(w, http.StatusNotFound, "PROJECT_NOT_FOUND", err.Error(), nil)
	case errors.Is(err, operationalservice.ErrProjectRevisionNotFound):
		response.WriteError(w, http.StatusNotFound, "PROJECT_REVISION_NOT_FOUND", err.Error(), nil)
	case errors.Is(err, operationalservice.ErrContractDates):
		response.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", err.Error(), map[string]string{"end_date": err.Error()})
	case errors.Is(err, operationalservice.ErrContractSOWInvalid):
		response.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", err.Error(), map[string]string{"sow_document_id": err.Error()})
	case errors.Is(err, operationalservice.ErrContractSOWForbidden):
		response.WriteError(w, http.StatusForbidden, "FORBIDDEN", err.Error(), nil)
	default:
		response.WriteInternalError(ctx, w, err, "An unexpected error occurred")
	}
}
