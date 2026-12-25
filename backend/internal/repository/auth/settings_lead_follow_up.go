package auth

import (
	"context"
	"encoding/json"
	"errors"

	"github.com/jackc/pgx/v5"

	"github.com/kana-consultant/kantor/backend/internal/model"
	repository "github.com/kana-consultant/kantor/backend/internal/repository"
)

func defaultLeadFollowUpSetting() model.LeadFollowUpSetting {
	return model.LeadFollowUpSetting{
		Enabled:  true,
		IdleDays: model.LeadFollowUpDefaultIdleDays,
		Channels: model.LeadFollowUpChannels{InApp: true},
	}
}

func (r *Repository) GetLeadFollowUpSetting(ctx context.Context) (model.LeadFollowUpSetting, error) {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	setting := defaultLeadFollowUpSetting()
	var raw []byte
	err := repository.DB(ctx, r.db).QueryRow(ctx, `SELECT value FROM system_settings WHERE key = 'lead_follow_up_reminder'`).Scan(&raw)
	if errors.Is(err, pgx.ErrNoRows) {
		return setting, nil
	}
	if err != nil {
		return model.LeadFollowUpSetting{}, err
	}
	if err := json.Unmarshal(raw, &setting); err != nil {
		return model.LeadFollowUpSetting{}, err
	}
	if setting.IdleDays < 1 || setting.IdleDays > model.LeadFollowUpMaxIdleDays {
		setting.IdleDays = model.LeadFollowUpDefaultIdleDays
	}
	return setting, nil
}

func (r *Repository) UpdateLeadFollowUp(ctx context.Context, updatedBy string, setting model.LeadFollowUpSetting) error {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	raw, err := json.Marshal(setting)
	if err != nil {
		return err
	}
	_, err = repository.DB(ctx, r.db).Exec(ctx, `
		INSERT INTO system_settings (key, value, description, updated_by, updated_at)
		VALUES ('lead_follow_up_reminder', $1::jsonb, 'Pengingat follow-up lead', NULLIF($2, '')::uuid, NOW())
		ON CONFLICT (tenant_id, key) DO UPDATE
		SET value = EXCLUDED.value,
		    description = EXCLUDED.description,
		    updated_by = EXCLUDED.updated_by,
		    updated_at = NOW()
	`, string(raw), updatedBy)
	return err
}
