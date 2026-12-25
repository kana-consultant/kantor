// Package invoice serves client invoices under /operational/client-invoices.
package invoice

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-playground/validator/v10"

	"github.com/kana-consultant/kantor/backend/internal/clientvia"
	invoicedto "github.com/kana-consultant/kantor/backend/internal/dto/invoice"
	"github.com/kana-consultant/kantor/backend/internal/httputil"
	platformmiddleware "github.com/kana-consultant/kantor/backend/internal/middleware"
	invoicerepo "github.com/kana-consultant/kantor/backend/internal/repository/invoice"
	"github.com/kana-consultant/kantor/backend/internal/response"
	hrisservice "github.com/kana-consultant/kantor/backend/internal/service/hris"
	invoiceservice "github.com/kana-consultant/kantor/backend/internal/service/invoice"
	legalservice "github.com/kana-consultant/kantor/backend/internal/service/legal"
)

const (
	auditModule   = "operational"
	auditResource = "client_invoice"
)

type Handler struct {
	service   *invoiceservice.Service
	validator *validator.Validate
}

func NewHandler(service *invoiceservice.Service) *Handler {
	return &Handler{service: service, validator: httputil.NewValidator()}
}

func (h *Handler) RegisterRoutes(router chi.Router) {
	view := platformmiddleware.RequirePermission(invoiceservice.PermissionView)
	manage := platformmiddleware.RequirePermission(invoiceservice.PermissionManage)

	router.With(view).Get("/", h.list)
	router.With(view).Get("/summary", h.summary)
	router.With(manage).Get("/options", h.options)
	router.With(manage).Get("/sow-prefill/{documentID}", h.prefill)
	router.With(manage).Post("/", h.create)
	router.With(view).Get("/{invoiceID}", h.get)
	router.With(manage).Put("/{invoiceID}", h.update)
	router.With(manage).Delete("/{invoiceID}", h.delete)
	router.With(manage).Post("/{invoiceID}/issue", h.issue)
	router.With(manage).Post("/{invoiceID}/cancel", h.cancel)
	router.With(manage).Post("/{invoiceID}/payments", h.addPayment)
	router.With(manage).Delete("/{invoiceID}/payments/{paymentID}", h.deletePayment)
	router.With(view).Get("/{invoiceID}/pdf", h.pdf)
	router.With(
		platformmiddleware.RequirePermission(invoiceservice.PermissionSend),
		platformmiddleware.NewUserRateLimit(30, time.Minute, "RATE_LIMITED", "Terlalu banyak pengiriman. Coba lagi sebentar."),
	).Post("/{invoiceID}/send", h.send)
}

func callerOf(w http.ResponseWriter, r *http.Request) (invoiceservice.Caller, bool) {
	principal, ok := platformmiddleware.PrincipalFromContext(r.Context())
	if !ok {
		response.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Authenticated principal is missing", nil)
		return invoiceservice.Caller{}, false
	}
	return invoiceservice.Caller{
		UserID: principal.UserID, SeesAllProjects: principal.IsSuperAdmin, SeesLegal: principal.Can("operational:legal_document:view"),
	}, true
}

func (h *Handler) writeError(ctx context.Context, w http.ResponseWriter, err error) {
	var rule *invoiceservice.RuleError
	switch {
	case errors.As(err, &rule):
		status := http.StatusBadRequest
		if rule.Conflict {
			status = http.StatusConflict
		}
		response.WriteError(w, status, rule.Code, rule.Message, rule.Fields)
	case errors.Is(err, invoiceservice.ErrNotFound):
		response.WriteError(w, http.StatusNotFound, "INVOICE_NOT_FOUND", err.Error(), nil)
	case errors.Is(err, invoiceservice.ErrPaymentNotFound):
		response.WriteError(w, http.StatusNotFound, "INVOICE_PAYMENT_NOT_FOUND", err.Error(), nil)
	case errors.Is(err, invoiceservice.ErrSOWForbidden):
		response.WriteError(w, http.StatusForbidden, "FORBIDDEN", err.Error(), nil)
	case errors.Is(err, invoiceservice.ErrStateChanged), errors.Is(err, hrisservice.ErrDocumentSendInFlight):
		response.WriteError(w, http.StatusConflict, "INVOICE_STATE_CHANGED", invoiceservice.ErrStateChanged.Error(), nil)
	case errors.Is(err, hrisservice.ErrDocumentMailNotReady):
		response.WriteError(w, http.StatusConflict, "DOCUMENT_MAIL_NOT_READY", err.Error(), nil)
	case errors.Is(err, legalservice.ErrExpectedRecipientRequired):
		response.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", err.Error(), map[string]string{"expected_recipient": "required"})
	case errors.Is(err, legalservice.ErrRecipientMismatch):
		response.WriteError(w, http.StatusConflict, "RECIPIENT_MISMATCH", err.Error(), nil)
	case errors.Is(err, legalservice.ErrMCPRecipientRestricted):
		response.WriteError(w, http.StatusConflict, "MCP_RECIPIENT_NOT_ALLOWED", err.Error(), nil)
	default:
		response.WriteInternalError(ctx, w, err, "Gagal memproses invoice")
	}
}

// respond writes the invoice, or the error when there is one.
func (h *Handler) respond(w http.ResponseWriter, r *http.Request, status int, action string, result invoicedto.Detail, err error) {
	if err != nil {
		h.writeError(r.Context(), w, err)
		return
	}
	if action != "" {
		platformmiddleware.AuditLog(r.Context(), action, auditModule, auditResource, result.ID, nil, map[string]any{
			"invoice_number": result.InvoiceNumber, "status": result.Status, "currency": result.Currency,
			"total": result.Total, "paid_amount": result.PaidAmount,
		})
	}
	response.WriteJSON(w, status, result, nil)
}

func (h *Handler) list(w http.ResponseWriter, r *http.Request) {
	query := r.URL.Query()
	state := strings.TrimSpace(query.Get("state"))
	switch state {
	case "", invoicedto.StatusDraft, invoicedto.StatusIssued, invoicedto.StatePartial, invoicedto.StateOverdue, invoicedto.StatusPaid, invoicedto.StatusCancelled:
	default:
		response.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Query validation failed", map[string]string{"state": "is invalid"})
		return
	}
	items, err := h.service.List(r.Context(), invoicerepo.Filter{
		State: state, PartyID: strings.TrimSpace(query.Get("party_id")), ProjectID: strings.TrimSpace(query.Get("project_id")),
		Search: strings.TrimSpace(query.Get("search")),
	})
	if err != nil {
		h.writeError(r.Context(), w, err)
		return
	}
	response.WriteJSON(w, http.StatusOK, items, nil)
}

func (h *Handler) summary(w http.ResponseWriter, r *http.Request) {
	result, err := h.service.Summary(r.Context())
	if err != nil {
		h.writeError(r.Context(), w, err)
		return
	}
	response.WriteJSON(w, http.StatusOK, result, nil)
}

func (h *Handler) options(w http.ResponseWriter, r *http.Request) {
	caller, ok := callerOf(w, r)
	if !ok {
		return
	}
	result, err := h.service.Options(r.Context(), caller)
	if err != nil {
		h.writeError(r.Context(), w, err)
		return
	}
	response.WriteJSON(w, http.StatusOK, result, nil)
}

func (h *Handler) prefill(w http.ResponseWriter, r *http.Request) {
	caller, ok := callerOf(w, r)
	if !ok {
		return
	}
	result, err := h.service.Prefill(r.Context(), chi.URLParam(r, "documentID"), caller)
	if err != nil {
		h.writeError(r.Context(), w, err)
		return
	}
	response.WriteJSON(w, http.StatusOK, result, nil)
}

func (h *Handler) get(w http.ResponseWriter, r *http.Request) {
	result, err := h.service.Get(r.Context(), chi.URLParam(r, "invoiceID"))
	h.respond(w, r, http.StatusOK, "", result, err)
}

func (h *Handler) create(w http.ResponseWriter, r *http.Request) {
	caller, ok := callerOf(w, r)
	if !ok {
		return
	}
	var input invoicedto.InvoiceRequest
	if !httputil.DecodeAndValidate(h.validator, w, r, &input) {
		return
	}
	result, err := h.service.Create(r.Context(), input, caller)
	h.respond(w, r, http.StatusCreated, "create", result, err)
}

func (h *Handler) update(w http.ResponseWriter, r *http.Request) {
	caller, ok := callerOf(w, r)
	if !ok {
		return
	}
	var input invoicedto.InvoiceRequest
	if !httputil.DecodeAndValidate(h.validator, w, r, &input) {
		return
	}
	result, err := h.service.Update(r.Context(), chi.URLParam(r, "invoiceID"), input, caller)
	h.respond(w, r, http.StatusOK, "update", result, err)
}

func (h *Handler) delete(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "invoiceID")
	if err := h.service.Delete(r.Context(), id); err != nil {
		h.writeError(r.Context(), w, err)
		return
	}
	platformmiddleware.AuditLog(r.Context(), "delete", auditModule, auditResource, id, nil, nil)
	response.WriteJSON(w, http.StatusOK, map[string]bool{"deleted": true}, nil)
}

func (h *Handler) issue(w http.ResponseWriter, r *http.Request) {
	result, err := h.service.Issue(r.Context(), chi.URLParam(r, "invoiceID"))
	h.respond(w, r, http.StatusOK, "issue", result, err)
}

func (h *Handler) cancel(w http.ResponseWriter, r *http.Request) {
	result, err := h.service.Cancel(r.Context(), chi.URLParam(r, "invoiceID"))
	h.respond(w, r, http.StatusOK, "cancel", result, err)
}

func (h *Handler) addPayment(w http.ResponseWriter, r *http.Request) {
	caller, ok := callerOf(w, r)
	if !ok {
		return
	}
	var input invoicedto.PaymentRequest
	if !httputil.DecodeAndValidate(h.validator, w, r, &input) {
		return
	}
	result, err := h.service.AddPayment(r.Context(), chi.URLParam(r, "invoiceID"), input, caller.UserID)
	h.respond(w, r, http.StatusCreated, "record_payment", result, err)
}

func (h *Handler) deletePayment(w http.ResponseWriter, r *http.Request) {
	result, err := h.service.DeletePayment(r.Context(), chi.URLParam(r, "invoiceID"), chi.URLParam(r, "paymentID"))
	h.respond(w, r, http.StatusOK, "delete_payment", result, err)
}

func (h *Handler) pdf(w http.ResponseWriter, r *http.Request) {
	disposition, action := "attachment", "download"
	if r.URL.Query().Get("disposition") == "inline" {
		disposition, action = "inline", "preview"
	}
	id := chi.URLParam(r, "invoiceID")
	file, err := h.service.PDF(r.Context(), id)
	if err != nil {
		h.writeError(r.Context(), w, err)
		return
	}
	platformmiddleware.AuditLog(r.Context(), action, auditModule, auditResource, id, nil, map[string]any{"invoice_number": file.Number})
	w.Header().Set("Content-Type", "application/pdf")
	w.Header().Set("Content-Disposition", fmt.Sprintf("%s; filename=%q", disposition, file.Filename))
	w.Header().Set("Content-Length", strconv.Itoa(len(file.Data)))
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(file.Data)
}

func (h *Handler) send(w http.ResponseWriter, r *http.Request) {
	caller, ok := callerOf(w, r)
	if !ok {
		return
	}
	var input invoicedto.SendRequest
	if !httputil.DecodeAndValidate(h.validator, w, r, &input) {
		return
	}
	id := chi.URLParam(r, "invoiceID")
	result, err := h.service.Send(r.Context(), id, input, caller.UserID, clientvia.IsMCP(r))
	if err != nil {
		h.writeError(r.Context(), w, err)
		return
	}
	platformmiddleware.AuditLog(r.Context(), "send", auditModule, auditResource, id, nil, result.Audit)
	response.WriteJSON(w, http.StatusOK, result, nil)
}
