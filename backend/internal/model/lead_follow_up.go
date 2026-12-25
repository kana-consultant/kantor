package model

const (
	LeadFollowUpDefaultIdleDays = 3
	LeadFollowUpMaxIdleDays     = 60
)

// LeadFollowUpSetting controls the reminder for leads nobody touched. IdleDays
// also decides which leads are marked in the list, reminder on or off.
type LeadFollowUpSetting struct {
	Enabled  bool                 `json:"enabled"`
	IdleDays int                  `json:"idle_days"`
	Channels LeadFollowUpChannels `json:"channels"`
}

type LeadFollowUpChannels struct {
	InApp    bool `json:"in_app"`
	WhatsApp bool `json:"whatsapp"`
}
