package today

import (
	"net/http"

	platformmiddleware "github.com/kana-consultant/kantor/backend/internal/middleware"
	"github.com/kana-consultant/kantor/backend/internal/response"
	todayservice "github.com/kana-consultant/kantor/backend/internal/service/today"
)

type Handler struct {
	service *todayservice.Service
}

func New(service *todayservice.Service) *Handler {
	return &Handler{service: service}
}

// Get returns what waits for the caller today. Every signed-in user may call
// it; each section follows the caller's own permissions.
func (h *Handler) Get(w http.ResponseWriter, r *http.Request) {
	principal, ok := platformmiddleware.PrincipalFromContext(r.Context())
	if !ok {
		response.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Authenticated principal is missing", nil)
		return
	}
	result, err := h.service.Get(r.Context(), principal)
	if err != nil {
		response.WriteInternalError(r.Context(), w, err, "Failed to load the today page")
		return
	}
	response.WriteJSON(w, http.StatusOK, result, nil)
}
