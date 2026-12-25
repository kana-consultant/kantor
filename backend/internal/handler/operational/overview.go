package operational

import (
	"net/http"

	platformmiddleware "github.com/kana-consultant/kantor/backend/internal/middleware"
	"github.com/kana-consultant/kantor/backend/internal/response"
	operationalservice "github.com/kana-consultant/kantor/backend/internal/service/operational"
)

type OverviewHandler struct {
	service *operationalservice.OverviewService
}

func NewOverviewHandler(service *operationalservice.OverviewService) *OverviewHandler {
	return &OverviewHandler{service: service}
}

func (h *OverviewHandler) Get(w http.ResponseWriter, r *http.Request) {
	principal, ok := platformmiddleware.PrincipalFromContext(r.Context())
	if !ok {
		response.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Authenticated principal is missing", nil)
		return
	}

	result, err := h.service.GetOverview(r.Context(), principal.UserID, !principal.IsSuperAdmin)
	if err != nil {
		response.WriteInternalError(r.Context(), w, err, "An unexpected error occurred")
		return
	}

	response.WriteJSON(w, http.StatusOK, result, nil)
}
