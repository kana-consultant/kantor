package mcp

import (
	"strings"

	marketingdto "github.com/kana-consultant/kantor/backend/internal/dto/marketing"
)

// Body hints shared by create and update tools. The marketing values come from
// the lists the request validators use, so the hints cannot drift from the API.
var (
	campaignBodyHint = "{name: string (3-180), channel: " + quotedChoice(marketingdto.CampaignChannels) +
		", status: " + quotedChoice(marketingdto.CampaignStages) +
		", budget_amount: integer rupiah >= 0, start_date: \"YYYY-MM-DD\", end_date: \"YYYY-MM-DD\" (not before start_date)" +
		", pic_employee_id?: employee uuid from the pic-options tool (null = no PIC), description?: string (max 5000), brief_text?: string (max 20000), budget_currency?: string (default IDR)}"
	adsMetricBodyHint = "{campaign_id: campaign uuid, platform: " + quotedChoice(marketingdto.AdsMetricPlatforms) +
		", period_start: \"YYYY-MM-DD\", period_end: \"YYYY-MM-DD\", amount_spent: integer rupiah >= 0, impressions: integer >= 0, clicks: integer >= 0, conversions: integer >= 0, revenue: integer rupiah >= 0, notes?: string}"
	leadBodyHint = "{name: string (2-180), phone?: string, email?: string (phone or email is required), source_channel: " + quotedChoice(marketingdto.LeadSources) +
		" (tiktok_youtube = TikTok / YouTube, paid_ads = Iklan Berbayar, existing_client = Klien Lama, job_portal = Portal Loker, tender = Tender / Pengadaan)" +
		", pipeline_status: \"new\" | \"contacted\" | \"follow_up\" | \"initial_meeting\" | \"proposal\" | \"qualified\" | \"negotiation\" | \"won\" | \"lost\"" +
		", campaign_id?: uuid, assigned_to?: employee uuid, company_name?: string, estimated_value?: integer rupiah >= 0, notes?: string}"
	projectRevisionBodyHint = "{title: string (2-200), requested_on: \"YYYY-MM-DD\" (the day the client asked), status: \"new\" | \"in_progress\" | \"done\" | \"rejected\", description?: string, requested_by?: string (who at the client), extra_fee?: integer rupiah >= 0 (agreed extra cost)}"
	clientInvoiceBodyHint   = "{party_id: client uuid from the options tool, title: string, currency: \"IDR\" | \"USD\" | \"SGD\", items: [{description: string, quantity: integer >= 1, unit_price: integer >= 0 in whole units of the currency, milestone?: string from the sow-prefill tool}] (max 50), tax_rate_bp: integer (1100 = 11%, 0 = no tax; ask the human), sow_document_id?: uuid, project_id?: uuid, issue_date?: \"YYYY-MM-DD\", due_date?: \"YYYY-MM-DD\" (default 14 days after the issue date), payment_bank?: string, payment_account_number?: string, payment_account_name?: string (all three are needed to issue), notes?: string}"
)

// quotedChoice renders values as "a" | "b" | "c".
func quotedChoice(values []string) string {
	quoted := make([]string, len(values))
	for index, value := range values {
		quoted[index] = "\"" + value + "\""
	}
	return strings.Join(quoted, " | ")
}

// endpointAnnotations enriches data-heavy list/query routes with their real
// filters + pagination. Keyed by "METHOD path"; unlisted routes stay generic.
var endpointAnnotations = map[string]EndpointMeta{
	// ---- HRIS ----
	"GET /api/v1/hris/employees": {
		Description: "List employees with search and filters",
		Paginated:   true, PerPageDefault: 10, PerPageMax: 100,
		Query: []QueryParam{
			qs("search", "Free-text search over name/email."),
			qs("department", "Filter by department name."),
			qe("status", "Employment status filter.", "active", "probation", "resigned", "terminated"),
		},
	},
	"PUT /api/v1/hris/employees/{employeeID}": {
		Description: "Update an employee record. This is a FULL replacement of the editable fields: read the employee first and send every field again. Through MCP the e-mail cannot be changed (send the stored one; change it in the web app). A masked bank_account_number (******1234) keeps the stored number",
		Body:        "{full_name, email, position, date_joined: \"YYYY-MM-DD\", employment_status: \"active\" | \"probation\" | \"resigned\" | \"terminated\", phone?, department?, address?, emergency_contact?, avatar_url?, bank_account_number?, bank_name?, linkedin_profile?, ssh_keys?}",
	},
	"GET /api/v1/hris/salary-safety": {
		Description: "Salary-safety per employee for a month: actual tracked hours (whole month, weekends and today included) vs. the monthly target pro-rated by weekdays elapsed through yesterday (or month end for past months) since max(1st, date_joined). safe = actual >= expected_hours_to_date, at_risk = below; short_days/absent_days are warnings only. no_data with reason no_user, future_month or target_not_applicable (Part Time, Internship, Project Based, Outsourcing). Hours are in 0.01 h (actual rounded down, target rounded up), so monthly_active_hours >= expected_hours_to_date exactly when safe. Employees who have not started yet (date_joined after today) are not listed. meta holds the evaluated period and the current period in the policy timezone.",
		Query: []QueryParam{
			qi("year", "Period year (default current year in the policy timezone)."),
			qi("month", "Period month 1-12 (default current month in the policy timezone)."),
			qs("employee_id", "Restrict to a single employee (UUID)."),
		},
	},
	"GET /api/v1/hris/finance/records": {
		Description: "List finance records with filters",
		Paginated:   true, PerPageDefault: 20, PerPageMax: 100,
		Query: []QueryParam{
			qs("type", "Record type filter (e.g. income/expense)."),
			qs("category", "Category filter."),
			qs("status", "Status filter."),
			qi("month", "Month 1-12."),
			qi("year", "Year."),
		},
	},
	"GET /api/v1/hris/finance/categories": {
		Description: "List finance categories",
		Query:       []QueryParam{qs("type", "Filter by category type.")},
	},
	"GET /api/v1/hris/finance/summary": {
		Description: "Finance summary totals for a year",
		Query:       []QueryParam{qi("year", "Year (default current year).")},
	},
	"GET /api/v1/hris/reimbursements": {
		Description: "List reimbursements with filters and sorting",
		Paginated:   true, PerPageDefault: 20, PerPageMax: 100,
		Query: []QueryParam{
			qs("status", "Status filter."),
			qs("employee", "Filter by employee."),
			qs("sort_by", "Field to sort by."),
			qe("sort_order", "Sort direction.", "asc", "desc"),
			qi("month", "Month 1-12."),
			qi("year", "Year."),
		},
	},
	"GET /api/v1/hris/reimbursements/summary": {
		Description: "Reimbursement summary for a period",
		Query:       []QueryParam{qi("month", "Month 1-12."), qi("year", "Year.")},
	},

	// ---- HRIS: Kasbon ----
	// kind employee = an employee owes the company (submitted -> approved ->
	// active once paid out -> paid_off); kind external = the company owes an
	// outside party (starts active). Without hris:debt:view_all a caller only
	// sees and files their own kasbon. Proof files are uploaded on the web.
	"GET /api/v1/hris/debts": {
		Description: "List kasbon: employee loans and the company's debts to outside parties, with principal_amount, paid_amount, outstanding_amount, installment_count and status. Callers without view_all only get their own kasbon",
		Paginated:   true, PerPageDefault: 20, PerPageMax: 100,
		Query: []QueryParam{
			qe("kind", "employee (an employee owes the company) or external (the company owes an outside party).", "employee", "external"),
			qe("status", "Status filter.", "submitted", "approved", "rejected", "cancelled", "active", "paid_off"),
			qs("employee_id", "Only this employee's kasbon (uuid)."),
			qs("search", "Search the title, employee name or lender name."),
		},
	},
	"GET /api/v1/hris/debts/summary": {
		Description: "Kasbon totals: outstanding amount and count of active employee loans, pending requests, approved but not paid out, and the company's outstanding debt to outside parties (self=true: only the caller's own kasbon)",
	},
	"GET /api/v1/hris/debts/{debtID}": {
		Description: "One kasbon with its installments (date, amount, method, notes) and actions (what the caller may do now)",
	},
	"POST /api/v1/hris/debts": {
		Description: "File a kasbon request (kind employee: starts submitted and waits for HR approval) or, with hris:debt:manage, record a debt the company owes an outside party (kind external: starts active)",
		Body:        "{kind: \"employee\" | \"external\", employee_id?: uuid (employee kind, HR only; omit to file for yourself), counterparty_name?: string (external: who lent the money), counterparty_contact?: string, title: string (purpose), principal_amount: integer rupiah, planned_installments?: 1-120, due_date?: \"YYYY-MM-DD\", received_on?: \"YYYY-MM-DD\" (external: when the company got the money), notes?: string}",
	},
	"PUT /api/v1/hris/debts/{debtID}": {
		Description: "Edit a kasbon request before it is reviewed, or an external debt before its first installment",
		Body:        "{title, principal_amount, planned_installments?, due_date?, notes?, counterparty_name?, counterparty_contact?, received_on? (the last three for external debts)}",
	},
	"POST /api/v1/hris/debts/{debtID}/cancel": {
		Description: "Withdraw a kasbon request that is not reviewed yet (HR can also cancel an approved one that was not paid out)",
		Body:        "{} (no fields)",
		Destructive: true,
	},
	"PATCH /api/v1/hris/debts/{debtID}/review": {
		Description: "Approve or reject a submitted kasbon request (HR)",
		Body:        "{decision: \"approved\" | \"rejected\", notes?: string}",
	},
	"POST /api/v1/hris/debts/{debtID}/disburse": {
		Description: "Record that an approved kasbon was paid out to the employee; it becomes active and installments can be recorded (HR). Upload the transfer receipt on the web",
		Body:        "{disbursed_on: \"YYYY-MM-DD\" (not in the future), notes?: string}",
	},
	"POST /api/v1/hris/debts/{debtID}/repayments": {
		Description: "The borrower reports their own repayment of an active kasbon. It waits (status pending) until HR confirms it and only then counts toward the loan; attaching the transfer receipt is web-only. The amount may not exceed outstanding_amount minus pending_amount",
		Body:        "{paid_on: \"YYYY-MM-DD\" (not in the future, not before disbursed_on), amount: integer rupiah, method: \"transfer\" | \"cash\" | \"other\", notes?: string}",
	},
	"PATCH /api/v1/hris/debts/{debtID}/installments/{installmentID}/review": {
		Description: "Confirm or reject a pending repayment proof (HR). A confirmed proof counts toward the loan (it may pay it off); a rejection needs notes, which the employee sees",
		Body:        "{decision: \"confirmed\" | \"rejected\", notes?: string (required to reject)}",
	},
	"POST /api/v1/hris/debts/{debtID}/installments": {
		Description: "Record one repayment of an active kasbon or external debt (HR). The amount may not exceed outstanding_amount; the debt becomes paid_off when nothing is left",
		Body:        "{paid_on: \"YYYY-MM-DD\" (not in the future, not before disbursed_on), amount: integer rupiah, method: \"transfer\" | \"payroll\" (salary deduction, recorded by hand) | \"cash\" | \"other\", notes?: string}",
	},

	// ---- HRIS documents: payslips ----
	// Every payslip tool needs the matching hris:payslip:* permission AND
	// hris:salary:view. The rendered PDF/DOCX are not tools. Through MCP a
	// document can only be mailed to the login e-mail of the employee's linked
	// account, and the send must name that address (expected_recipient[s]).
	"GET /api/v1/hris/payslips": {
		Description: "Payslips of one month: one row per employee, either a stored slip (status draft or sent) or a live preview that is not stored yet (status none, preview=true). Each row has employee_id, payslip_id, totals, warnings, blocked (cannot be generated, e.g. no salary record), render_status (none/pending/rendering/ready/failed), has_pdf and last_delivery. The response also has summary counts, pdf_available (false = the server cannot make PDFs, render_status then stays none) and document_mail_ready. Returns salary amounts for every employee",
		Query: []QueryParam{
			qi("year", "Period year (required)."),
			qi("month", "Period month 1-12 (required)."),
		},
	},
	"POST /api/v1/hris/payslips/generate": {
		Description: "Create or rebuild DRAFT payslips for a month. No e-mail is sent. Returns generated[] and skipped[] (with the reason); the PDFs render in the background, so poll the payslip detail tool until render_status is ready before sending. Rebuilding a draft without pay_date resets its pay date to the default",
		Body:        "{year: integer, month: 1-12, employee_ids: [employee uuid] (the employee_id values of GET /hris/payslips rows; max 500), pay_date?: \"YYYY-MM-DD\" (default: the company payday moved back to a weekday)}",
	},
	"GET /api/v1/hris/payslips/employee/{employeeID}": {
		Description: "Payslip history of one employee, newest first",
		Query:       []QueryParam{qi("limit", "Maximum rows, 1-120.")},
	},
	"GET /api/v1/hris/payslips/{payslipID}": {
		Description: "One payslip: header (the account number is masked), earnings, deductions, reimbursements, manual lines, totals, warnings, render state and last delivery",
	},
	"PUT /api/v1/hris/payslips/{payslipID}": {
		Description: "Edit a DRAFT payslip's note and manual adjustment lines and re-render it. Both fields REPLACE what is stored, so read the slip first and ALWAYS send both: leaving manual_lines out removes every adjustment line (the amounts change), leaving note out clears the note. A sent slip cannot be edited (use void-reissue)",
		Body:        "{note: string (one line, max 120 characters; \"\" clears it), manual_lines: [{label: string (max 60), amount: integer rupiah (positive = earning, negative = deduction), keterangan?: string (max 60)}] (max 5; [] removes every line)}",
	},
	"GET /api/v1/hris/payslips/{payslipID}/recipient": {
		Description: "Who would receive this payslip e-mail: recipient address, recipient_source and is_new (differs from the last delivery to this employee). Sends nothing. Through MCP only a recipient_source of login can be sent to; anything else has to be sent from the web app",
		Query:       []QueryParam{qe("source", "Recipient source (default: login e-mail, or the employee e-mail when no account is linked).", "default", "login", "employee", "personal")},
	},
	"POST /api/v1/hris/payslips/send-preview": {
		Description: "Preview a batch send: recipients[] (payslip_id, employee_name, recipient) of every slip that would be mailed, skipped[] with the reason (through MCP also every slip whose employee has no linked login account: those must be sent from the web app) and whether document e-mail is ready. Sends nothing. Show the recipients to the human before send-batch",
		Body:        "{ids: [payslip uuid] (max 200), include_already_sent?: boolean (default false: slips already sent are skipped)}",
	},
	"POST /api/v1/hris/payslips/send-batch": {
		Description:    "SENDS E-MAIL and cannot be undone: queues the payslip PDF of every listed slip to the login e-mail of its employee. Before calling: run send-preview, show the human every recipient and get an explicit yes; then pass confirm=true and expected_recipients with exactly the addresses the human approved. The call is refused (nothing is sent) if an address differs from what the server resolves now. Returns queued[] and skipped[]; delivery results appear as last_delivery on each payslip",
		Body:           "{ids: [payslip uuid] (max 200), expected_recipients: {payslip uuid: recipient address from send-preview} (one entry for every slip to be sent), include_already_sent?: boolean (default false)}",
		Destructive:    true,
		OpenWorld:      true,
		RequireConfirm: true,
	},
	"POST /api/v1/hris/payslips/{payslipID}/send": {
		Description:    "SENDS E-MAIL and cannot be undone: sends this payslip PDF to the login e-mail of the employee. Before calling: call the recipient tool, tell the human the address and get an explicit yes; then pass confirm=true and expected_recipient with that address. Refused (nothing is sent) when the employee has no linked login account or the address differs from what the server resolves now. The response says whether it was sent (sent, error_category, error_message)",
		Body:           "{expected_recipient: the address returned by the recipient tool and approved by the human}",
		Destructive:    true,
		OpenWorld:      true,
		RequireConfirm: true,
	},
	"POST /api/v1/hris/payslips/{payslipID}/void-reissue": {
		Description: "Void a SENT payslip and create its replacement draft (same number with -R<n>). The voided slip stays on record and this cannot be undone, so ask the human first. The replacement still has to be sent",
		Body:        "{reason: string (3-200 characters)}",
		Destructive: true,
	},

	// ---- HRIS documents: employment contracts ----
	// hris:contract:view / :manage / :send. Compensation is returned and
	// editable only with hris:salary:view. The rendered files are not tools.
	"GET /api/v1/hris/contracts": {
		Description: "List employment contracts with status (draft, generated, sent, signed, ended, cancelled), document numbers, render state, last delivery and the notice/expired flags",
		Query: []QueryParam{
			qs("employee_id", "Restrict to one employee (UUID)."),
			qe("status", "Contract status filter.", "draft", "generated", "sent", "signed", "ended", "cancelled"),
			qe("type", "Contract type filter.", "PKWT", "PKWTT", "MAGANG"),
			qs("search", "Free-text search."),
			qi("limit", "Maximum rows, 1-500."),
		},
	},
	"POST /api/v1/hris/contracts": {
		Description: "Create a contract DRAFT for an employee. A PKWT later produces two documents (PKWT + NDA/HKI); PKWTT and MAGANG are record-only. Nothing is generated or sent yet",
		Body:        "{employee_id: uuid, contract_type: \"PKWT\" | \"PKWTT\" | \"MAGANG\", is_record_only?: boolean (record only, no documents), start_date: \"YYYY-MM-DD\", end_date?: \"YYYY-MM-DD\" (required for PKWT), job_title: string, department?, supervisor_name?, work_location?, work_mode?: \"wfo\" | \"hybrid\" | \"remote\", work_mode_detail?, pkwt_basis?: one Indonesian sentence, job_description?: one Indonesian sentence (max 600), work_days?, work_hours?, weekly_hours?: integer (default 40), notice_days?: integer (default 30), compensation?: {base_salary, fixed_allowance} in rupiah (needs hris:salary:view; omitted = prefilled from the salary record), benefits?: [{name, value?, notes?}] (max 10), incident_report_hours?, non_solicit_months?, confidentiality_years?, prior_works?: [{title, description?, year?: \"YYYY\"}] (max 10), document_date?: \"YYYY-MM-DD\", document_city?}",
	},
	"GET /api/v1/hris/contracts/{contractID}": {
		Description: "One contract with every term. compensation is present only when the caller has hris:salary:view",
	},
	"PUT /api/v1/hris/contracts/{contractID}": {
		Description: "Edit a contract that is a draft, generated, or sent but not signed. This is a FULL replacement: read the contract first and send every field again (an omitted compensation, document_date or document_city keeps the stored value; any other omitted field is cleared or reset to its default). A generated or sent contract goes back to draft (a sent one with revision+1, same numbers) and must be generated again before it can be sent; a signed contract cannot be edited (use renew)",
		Body:        "{contract_type: \"PKWT\" | \"PKWTT\" | \"MAGANG\", is_record_only?, start_date: \"YYYY-MM-DD\", end_date?: \"YYYY-MM-DD\", job_title, department?, supervisor_name?, work_location?, work_mode?: \"wfo\" | \"hybrid\" | \"remote\", work_mode_detail?, pkwt_basis?, job_description?, work_days?, work_hours?, weekly_hours?, notice_days?, compensation?: {base_salary, fixed_allowance}, benefits?: [{name, value?, notes?}], incident_report_hours?, non_solicit_months?, confidentiality_years?, prior_works?: [{title, description?, year?}], document_date?, document_city?}",
	},
	"GET /api/v1/hris/contracts/{contractID}/preflight": {
		Description: "What a contract still needs before its documents can be generated: ready, missing[] (scope company, identity, employee or contract) and warnings[]. Company profile and employee identity data can only be completed in the web app",
	},
	"POST /api/v1/hris/contracts/{contractID}/generate": {
		Description: "Generate the documents of a contract (PKWT + NDA/HKI). The first generation assigns the official document numbers, which then stay fixed; the PDFs render in the background, so poll the contract until render_status is ready. Fails listing the missing fields when preflight is not ready. No e-mail is sent",
		Body:        "{} (no fields)",
	},
	"POST /api/v1/hris/contracts/{contractID}/renew": {
		Description: "Create a renewal DRAFT that continues a signed or ended contract with an end date; it starts the day after that end date",
		Body:        "{} (no fields)",
	},
	"PATCH /api/v1/hris/contracts/{contractID}/status": {
		Description: "Mark a contract signed, ended or cancelled. This cannot be undone, so ask the human first",
		Body:        "{status: \"signed\" | \"ended\" | \"cancelled\", signed_at?: \"YYYY-MM-DD\" (default today, not in the future), ended_at?: \"YYYY-MM-DD\" (default today, not in the future), end_notes?: string (max 500)}",
		Destructive: true,
	},
	"GET /api/v1/hris/contracts/{contractID}/recipient": {
		Description: "Who would receive this contract e-mail: recipient address, recipient_source and is_new. Sends nothing. Through MCP only a recipient_source of login can be sent to, and without cc; anything else has to be sent from the web app",
		Query:       []QueryParam{qe("source", "Recipient source (default: login e-mail, or the employee e-mail when no account is linked).", "default", "login", "employee", "personal")},
	},
	"POST /api/v1/hris/contracts/{contractID}/send": {
		Description:    "SENDS E-MAIL and cannot be undone: sends the PKWT and the NDA/HKI PDFs together to the login e-mail of the employee. Before calling: call the recipient tool, tell the human the address and get an explicit yes; then pass confirm=true and expected_recipient with that address. Refused (nothing is sent) when the employee has no linked login account, when a cc is given (cc is web-only) or when the address differs from what the server resolves now. The response says whether it was sent (sent, error_category, error_message)",
		Body:           "{expected_recipient: the address returned by the recipient tool and approved by the human}",
		Destructive:    true,
		OpenWorld:      true,
		RequireConfirm: true,
	},

	// ---- Dokumen Legal (Operasional) ----
	"GET /api/v1/operational/legal-documents/types": {
		Description: "The five legal document types (freelance, subcontract, sow, sla, bast) with their form fields: key, label, type (text, textarea, date \"YYYY-MM-DD\", money/number/percent as integers, email, select (one of options[].value), bool, list = array of row objects with the columns' keys), required, default and show_when. Read it before create/update: fields is an object keyed by these field keys",
	},
	"GET /api/v1/operational/legal-documents": {
		Description: "List legal documents (newest change first) with type, status (draft, generated, sent, signed, cancelled), number, party and render state",
		Query: []QueryParam{
			qe("type", "Document type filter.", "freelance", "subcontract", "sow", "sla", "bast"),
			qe("status", "Status filter.", "draft", "generated", "sent", "signed", "cancelled"),
			qs("party_id", "Restrict to one party (UUID)."),
			qs("search", "Free-text search on title, party name and number."),
		},
	},
	"POST /api/v1/operational/legal-documents": {
		Description: "Create a legal document DRAFT for a party (see the legal-parties tools; freelance needs a person, the others accept a person or a company). Missing fields get the type's defaults; nothing is generated or sent yet",
		Body:        "{doc_type: \"freelance\" | \"subcontract\" | \"sow\" | \"sla\" | \"bast\", title: string (list label), party_id: uuid, related_document_id?: uuid (bast only: the SOW it hands over), fields: {field_key: value} per the types tool, document_date?: \"YYYY-MM-DD\" (default: the generate date), document_city?: string (default: the company city)}",
	},
	"GET /api/v1/operational/legal-documents/{documentID}": {
		Description: "One legal document: fields, party (identity, NPWP and account numbers masked), number, status, render state (pdf_ready), missing (required fields still empty), company_missing, deliveries, mail_ready and default_recipient (the party's stored e-mail, the only address the send tool accepts)",
	},
	"PUT /api/v1/operational/legal-documents/{documentID}": {
		Description: "Edit a legal document that is not signed or cancelled. FULL replacement: read it first and send title, party_id, related_document_id and the whole fields object again. A generated or sent document goes back to draft (same number) and must be generated again",
		Body:        "{title: string, party_id: uuid, related_document_id?: uuid | null, fields: {field_key: value}, document_date?: \"YYYY-MM-DD\" | null, document_city?: string | null}",
	},
	"DELETE /api/v1/operational/legal-documents/{documentID}": {
		Description: "Delete a draft that never received a number (use the cancel tool for numbered documents)",
	},
	"POST /api/v1/operational/legal-documents/{documentID}/generate": {
		Description: "Check the document is complete (422 lists the missing fields), assign its number once (kept by later edits) and queue the PDF. The PDF is ready when the document's pdf_ready is true (usually within a minute)",
		Body:        "{} (no fields)",
	},
	"POST /api/v1/operational/legal-documents/{documentID}/cancel": {
		Description: "Cancel a document that is not signed. It can no longer be edited, generated or sent; the number stays recorded",
		Body:        "{} (no fields)",
		Destructive: true,
	},
	"POST /api/v1/operational/legal-documents/{documentID}/signed": {
		Description: "Record that a generated or sent document has been signed, with the signing date. Uploading the scanned signed copy is web-only",
		Body:        "{signed_at: \"YYYY-MM-DD\" (not in the future)}",
	},
	"POST /api/v1/operational/legal-documents/{documentID}/send": {
		Description:    "SENDS E-MAIL to a party outside the company and cannot be undone: attaches the document PDF. Before calling: get the document, tell the human its default_recipient and the document number, and get an explicit yes; then pass confirm=true with recipient and expected_recipient both set to that address. Through MCP only the party's stored e-mail is accepted (another address is web-only). The response says whether it was sent (sent, error_category, error_message)",
		Body:           "{recipient: the party's stored e-mail (default_recipient), expected_recipient: the same address, approved by the human}",
		Destructive:    true,
		OpenWorld:      true,
		RequireConfirm: true,
	},
	"GET /api/v1/operational/legal-parties": {
		Description: "List the parties of legal documents (freelancers, subcontractors, clients) with masked identity, NPWP and account numbers and their document count",
		Query: []QueryParam{
			qs("search", "Search on name or e-mail."),
			qe("type", "Party type filter.", "person", "company"),
		},
	},
	"POST /api/v1/operational/legal-parties": {
		Description: "Add a party. The identity number (NIK for a person, NIB for a company), NPWP and account number are stored encrypted and only ever returned masked",
		Body:        "{party_type: \"person\" | \"company\", name: string, address?: string, jurisdiction?: string (company: the law it was established under; default Indonesia), id_number?: string, tax_id?: string, representative_name?: string (company signatory), representative_title?: string, contact_name?: string, email?: string (default recipient of documents), phone?: string, bank_name?: string, bank_account_number?: string, bank_account_holder?: string, bank_swift?: string (foreign banks), notes?: string}",
	},
	"GET /api/v1/operational/legal-parties/{partyID}": {
		Description: "One party with masked identity, NPWP and account numbers",
	},
	"PUT /api/v1/operational/legal-parties/{partyID}": {
		Description: "Edit a party. FULL replacement of the plain fields (send them all again); id_number, tax_id and bank_account_number keep the stored value when omitted and are cleared when sent as \"\"",
		Body:        "{party_type: \"person\" | \"company\", name, address?, jurisdiction?, id_number?, tax_id?, representative_name?, representative_title?, contact_name?, email?, phone?, bank_name?, bank_account_number?, bank_account_holder?, bank_swift?, notes?}",
	},
	"DELETE /api/v1/operational/legal-parties/{partyID}": {
		Description: "Delete a party that has no documents (409 otherwise)",
	},

	// ---- Marketing ----
	"GET /api/v1/marketing/campaigns": {
		Description: "List marketing campaigns with filters",
		Paginated:   true, PerPageDefault: 12, PerPageMax: 100,
		Query: []QueryParam{
			qs("search", "Free-text search."),
			qe("channel", "Channel filter.", marketingdto.CampaignChannels...),
			qe("status", "Stage filter (the campaign's status).", marketingdto.CampaignStages...),
			qs("pic", "Person-in-charge filter (employee UUID from the pic-options tool)."),
			qs("date_from", "On/after this date (YYYY-MM-DD)."),
			qs("date_to", "On/before this date (YYYY-MM-DD)."),
		},
	},
	"POST /api/v1/marketing/campaigns": {
		Description: "Create a marketing campaign. status is the stage; the card is placed at the end of the board column that stands for that stage (the column whose stage equals the status, whatever its name)",
		Body:        campaignBodyHint,
	},
	"PUT /api/v1/marketing/campaigns/{campaignID}": {
		Description: "Update a marketing campaign. This is a FULL replacement of the editable fields: read the campaign first and send every field again. The card only moves when status changes (to the end of that stage's column); with an unchanged status it stays where it is, custom columns included",
		Body:        campaignBodyHint,
	},
	"GET /api/v1/marketing/campaigns/pic-options": {
		Description: "Employees that can be the person in charge (PIC) of a campaign: id, full_name, position. Use an id as pic_employee_id or as the pic filter",
	},
	"PATCH /api/v1/marketing/campaigns/{campaignID}/move": {
		Description: "Move a campaign card to a board column. A column with a stage sets the campaign's status to that stage; a custom column (stage null) keeps the status unchanged",
		Body:        "{column_id: column uuid from the columns tool, position: integer >= 1 (1 = top of the column)}",
	},
	"GET /api/v1/marketing/columns": {
		Description: "List the campaign board columns in order. stage is the campaign status a column stands for (" + strings.Join(marketingdto.CampaignStages, ", ") + "); exactly one column carries each stage. stage null is a custom column",
	},
	"POST /api/v1/marketing/columns": {
		Description: "Add a custom column (stage null) to the campaign board. Campaigns parked in a custom column keep their status. Column names are unique",
		Body:        "{name: string (2-80), color?: string (e.g. \"#0EA5E9\"), position?: integer >= 1 (default: after the last column)}",
	},
	"PUT /api/v1/marketing/columns/{columnID}": {
		Description: "Rename or recolour a campaign board column. Renaming a stage column is safe: it keeps its stage, so campaigns with that status still land in it. Omit color to keep the current one",
		Body:        "{name: string (2-80), color?: string (\"\" clears it)}",
	},
	"DELETE /api/v1/marketing/columns/{columnID}": {
		Description: "Delete an empty custom column of the campaign board. A column with a stage cannot be deleted (409 CAMPAIGN_COLUMN_PROTECTED; rename it instead), nor a column that still holds campaigns (409 CAMPAIGN_COLUMN_IN_USE)",
	},
	"PATCH /api/v1/marketing/columns/reorder": {
		Description: "Set the order of the campaign board columns",
		Body:        "{column_ids: [column uuid]} listing EVERY column of the board exactly once, in the new order",
	},
	"GET /api/v1/marketing/ads-metrics": {
		Description: "List ads metrics with filters",
		Paginated:   true, PerPageDefault: 20, PerPageMax: 100,
		Query: []QueryParam{
			qs("campaign_id", "Filter by campaign (UUID)."),
			qe("platform", "Ad platform filter.", marketingdto.AdsMetricPlatforms...),
			qs("date_from", "On/after this date (YYYY-MM-DD)."),
			qs("date_to", "On/before this date (YYYY-MM-DD)."),
		},
	},
	"POST /api/v1/marketing/ads-metrics": {
		Description: "Record ad spend and results of a campaign on one platform for a period",
		Body:        adsMetricBodyHint,
	},
	"PUT /api/v1/marketing/ads-metrics/{metricID}": {
		Description: "Update an ads metric. FULL replacement: send every field again",
		Body:        adsMetricBodyHint,
	},
	"GET /api/v1/marketing/ads-metrics/summary": {
		Description: "Aggregated ads metrics summary",
		Query: []QueryParam{
			qe("group_by", "Grouping dimension (default month).", "campaign", "platform", "month"),
			qs("date_from", "On/after this date (YYYY-MM-DD)."),
			qs("date_to", "On/before this date (YYYY-MM-DD)."),
		},
	},
	"GET /api/v1/marketing/leads": {
		Description: "List leads with pipeline filters. idle_days counts the days without any activity (status change, note, call); needs_follow_up is true for an open lead that has been idle longer than the company's follow-up setting",
		Paginated:   true, PerPageDefault: 20, PerPageMax: 100,
		Query: []QueryParam{
			qb("needs_follow_up", "true lists only the open leads that need a follow-up."),
			qs("pipeline_status", "Pipeline stage filter, in board order: new, contacted, follow_up, initial_meeting, proposal, qualified, negotiation, won or lost."),
			qe("source_channel", "Where the lead came from.", marketingdto.LeadSources...),
			qs("campaign_id", "Filter by campaign (UUID)."),
			qs("assigned_to", "Filter by assignee."),
			qs("search", "Free-text search."),
			qs("date_from", "On/after this date (YYYY-MM-DD)."),
			qs("date_to", "On/before this date (YYYY-MM-DD)."),
		},
	},
	"POST /api/v1/marketing/leads": {
		Description: "Record a lead by hand",
		Body:        leadBodyHint,
	},
	"PUT /api/v1/marketing/leads/{leadID}": {
		Description: "Update a lead. FULL replacement: read the lead first and send every field again",
		Body:        leadBodyHint,
	},

	// ---- Operational ----
	"GET /api/v1/operational/projects": {
		Description: "List projects with filters",
		Paginated:   true, PerPageDefault: 10, PerPageMax: 100,
		Query: []QueryParam{
			qs("search", "Free-text search."),
			qs("status", "Status filter."),
			qs("priority", "Priority filter."),
		},
	},
	"GET /api/v1/operational/projects/{projectID}/contract": {
		Description: "The contract of a project: start and end date, linked SOW, agreed number of client revisions (revision_quota), revisions_used, and every revision with out_of_contract (true for the ones after the agreed number was used up). state is not_set, upcoming, active, ending_soon, overdue or finished; days_left is negative once the end date has passed",
	},
	"PUT /api/v1/operational/projects/{projectID}/contract": {
		Description: "Set the contract dates and the revision quota of a project. FULL replacement of the dates and the quota: read the contract first and send them again (null clears). Leaving sow_document_id out keeps the linked SOW",
		Body:        "{start_date: \"YYYY-MM-DD\" | null, end_date: \"YYYY-MM-DD\" | null (not before start_date), revision_quota: integer 0-100 | null (null = no limit agreed), sow_document_id?: uuid of a legal document of type sow (\"\" unlinks; changing it needs access to legal documents)}",
	},
	"POST /api/v1/operational/projects/{projectID}/revisions": {
		Description: "Record a revision the client asked for. It counts against the project's revision quota unless its status is rejected; the response is the whole contract with the new counts",
		Body:        projectRevisionBodyHint,
	},
	"PUT /api/v1/operational/projects/{projectID}/revisions/{revisionID}": {
		Description: "Edit a client revision. FULL replacement: read the contract first and send every field again",
		Body:        projectRevisionBodyHint,
	},
	"DELETE /api/v1/operational/projects/{projectID}/revisions/{revisionID}": {
		Description: "Delete a client revision that was recorded by mistake. To keep the history of a refused revision, set its status to rejected instead",
	},
	"GET /api/v1/operational/projects/{projectID}/timeline": {
		Description: "The tasks of a project as a timeline (gantt): start_date, due_date, status (open, done, overdue), column and assignee per task, plus the contract dates. start_estimated true means the task has no start date and the day it was made is shown instead; tasks with due_date null are not scheduled",
	},
	"POST /api/v1/operational/projects/{projectID}/tasks": {
		Description: "Create a kanban task in a project",
		Body:        "{column_id: column uuid from the columns tool, title: string (2-160), priority: \"low\" | \"medium\" | \"high\" | \"critical\", description?: string, assignee_id?: user uuid, start_date?: \"YYYY-MM-DD\" (not after due_date), due_date?: \"YYYY-MM-DDT00:00:00Z\", label?: string}",
	},
	"PUT /api/v1/operational/projects/{projectID}/tasks/{taskID}": {
		Description: "Update a kanban task. FULL replacement: read the task first and send every field again. Only start_date may be left out (keeps the stored date). Use the move tool to change its column",
		Body:        "{title: string (2-160), priority: \"low\" | \"medium\" | \"high\" | \"critical\", description?: string, assignee_id?: user uuid, start_date?: \"YYYY-MM-DD\" (\"\" clears it; not after due_date), due_date?: \"YYYY-MM-DDT00:00:00Z\", label?: string}",
	},

	// ---- Client invoices (Operasional) ----
	"GET /api/v1/operational/client-invoices": {
		Description: "List client invoices with number, client, project, SOW, due date, total, paid_amount and outstanding_amount. Amounts are whole units of the invoice's currency; never add up different currencies",
		Query: []QueryParam{
			qe("state", "State filter. partial = partly paid, overdue = past the due date with money still owed.", "draft", "issued", "partial", "overdue", "paid", "cancelled"),
			qs("party_id", "Restrict to one client (UUID of a legal party)."),
			qs("project_id", "Restrict to one project (UUID)."),
			qs("search", "Free-text search on title, client name and number."),
		},
	},
	"GET /api/v1/operational/client-invoices/summary": {
		Description: "Outstanding, overdue and received-this-month totals of client invoices, per currency",
	},
	"GET /api/v1/operational/client-invoices/options": {
		Description: "What an invoice can be made for: clients (party_id), SOW documents (sow_document_id) and projects (project_id), and the payment account and tax rate of the last invoice as a starting point",
	},
	"GET /api/v1/operational/client-invoices/sow-prefill/{documentID}": {
		Description: "Suggested invoice content from a SOW: client, title, currency and one item per payment milestone, with the milestones that an earlier invoice already bills marked. tax_note is the SOW's own tax wording: read it to the human, the tax rate is never derived from it",
	},
	"POST /api/v1/operational/client-invoices": {
		Description: "Create a client invoice DRAFT. Nothing is numbered or sent yet: use the issue tool next, then the send tool",
		Body:        clientInvoiceBodyHint,
	},
	"GET /api/v1/operational/client-invoices/{invoiceID}": {
		Description: "One client invoice: items, tax, totals, payments, bill_to, missing (what must be filled in before it can be issued), actions (what its state allows), deliveries, document_mail_ready and default_recipient (the client's stored e-mail, the only address the send tool accepts)",
	},
	"PUT /api/v1/operational/client-invoices/{invoiceID}": {
		Description: "Edit a draft, or an issued invoice without payments (it keeps its number). FULL replacement: read it first and send every field again, all items included",
		Body:        clientInvoiceBodyHint,
	},
	"DELETE /api/v1/operational/client-invoices/{invoiceID}": {
		Description: "Delete a draft invoice (use the cancel tool for an issued one)",
	},
	"POST /api/v1/operational/client-invoices/{invoiceID}/issue": {
		Description: "Issue a draft: checks it is complete, gives it its number and starts the due date reminders. Nothing is sent to the client. An issued invoice can be cancelled but not deleted, so ask the human first",
		Body:        "{} (no fields)",
	},
	"POST /api/v1/operational/client-invoices/{invoiceID}/cancel": {
		Description: "Cancel an issued invoice that has no payments. It can no longer be edited, paid or sent; the number stays recorded",
		Body:        "{} (no fields)",
		Destructive: true,
	},
	"POST /api/v1/operational/client-invoices/{invoiceID}/payments": {
		Description: "Record a payment received from the client. The invoice becomes paid once the payments reach its total. This does not create a finance record",
		Body:        "{paid_on: \"YYYY-MM-DD\" (not in the future), amount: integer >= 1 in the invoice's currency (at most the outstanding amount), method: \"transfer\" | \"cash\" | \"withholding\" (tax the client withheld) | \"other\", notes?: string}",
	},
	"DELETE /api/v1/operational/client-invoices/{invoiceID}/payments/{paymentID}": {
		Description: "Remove a payment that was recorded by mistake; a paid invoice goes back to issued",
	},
	"POST /api/v1/operational/client-invoices/{invoiceID}/send": {
		Description:    "SENDS E-MAIL to a client outside the company and cannot be undone: attaches the invoice PDF. Before calling: get the invoice, tell the human its default_recipient, number and total, and get an explicit yes; then pass confirm=true with recipient and expected_recipient both set to that address. Through MCP only the client's stored e-mail is accepted (another address is web-only). The response says whether it was sent (sent, error_category, error_message)",
		Body:           "{recipient: the client's stored e-mail (default_recipient), expected_recipient: the same address, approved by the human}",
		Destructive:    true,
		OpenWorld:      true,
		RequireConfirm: true,
	},

	"GET /api/v1/operational/vps": {
		Description: "List VPS inventory (returns all matching rows)",
		Query: []QueryParam{
			qs("status", "Status filter."),
			qs("provider", "Provider filter."),
			qs("tag", "Tag filter."),
			qs("search", "Free-text search."),
		},
	},
	"GET /api/v1/operational/domains": {
		Description: "List domain inventory (returns all matching rows)",
		Query: []QueryParam{
			qs("status", "Status filter."),
			qs("registrar", "Registrar filter."),
			qs("tag", "Tag filter."),
			qs("search", "Free-text search."),
		},
	},
	"GET /api/v1/operational/tasks/mine": {
		Description: "Your assigned tasks across all projects (status: open/done/overdue). Self-scoped to the caller.",
		Query:       []QueryParam{qe("status", "Computed status filter.", "open", "done", "overdue", "all")},
	},

	// ---- Today ----
	"GET /api/v1/today": {
		Description: "What needs the caller's attention today, in one call: their tasks (overdue, due_today, upcoming), the approvals waiting for them, leads to follow up, and deadlines of projects, client invoices and subscriptions (days_left is negative when late). Each part is limited to what the caller may see; null means no access to that module",
	},

	// ---- Tracker ----
	"GET /api/v1/tracker/my-activity": {
		Description: "Your activity-tracker overview for a date range",
		Query:       []QueryParam{qs("date_from", "Start date (YYYY-MM-DD)."), qs("date_to", "End date (YYYY-MM-DD).")},
	},
	"GET /api/v1/tracker/team-activity": {
		Description: "Team activity-tracker overview for a date range",
		Query: []QueryParam{
			qs("date_from", "Start date (YYYY-MM-DD)."),
			qs("date_to", "End date (YYYY-MM-DD)."),
			qs("user_id", "Restrict to a single user (UUID)."),
		},
	},
	"GET /api/v1/tracker/activity/{userID}": {
		Description: "A specific user's activity-tracker overview",
		Query:       []QueryParam{qs("date_from", "Start date (YYYY-MM-DD)."), qs("date_to", "End date (YYYY-MM-DD).")},
	},
	"GET /api/v1/tracker/summary": {
		Description: "Tracker summary of the team: people tracked and the top productive and unproductive sites",
		Query: []QueryParam{
			qs("date_from", "Start date (YYYY-MM-DD, default today)."),
			qs("date_to", "End date (YYYY-MM-DD, default today)."),
			qs("date", "A single day (YYYY-MM-DD); overrides the range."),
		},
	},

	// ---- WhatsApp ----
	"GET /api/v1/wa/templates": {
		Description: "List WA message templates",
		Query:       []QueryParam{qs("category", "Category filter."), qs("trigger_type", "Trigger type filter.")},
	},
	"GET /api/v1/wa/logs": {
		Description: "List WA broadcast logs",
		Paginated:   true, PerPageDefault: 20,
		Query: []QueryParam{
			qs("schedule_id", "Filter by schedule (UUID)."),
			qs("trigger_type", "Trigger type filter."),
			qs("template_slug", "Template slug filter."),
			qs("status", "Delivery status filter."),
			qs("search", "Free-text search."),
			qs("date_from", "On/after this date (YYYY-MM-DD)."),
			qs("date_to", "On/before this date (YYYY-MM-DD)."),
		},
	},

	// ---- Notifications ----
	"GET /api/v1/notifications": {
		Description: "List your notifications",
		Paginated:   true, PerPageDefault: 20, PerPageMax: 100,
		Query: []QueryParam{qb("read", "Filter by read/unread state.")},
	},

	// ---- Admin ----
	"PUT /api/v1/admin/settings/lead-follow-up": {
		Description: "Set the lead follow-up reminder: a weekday digest to each salesperson about their open leads without activity for idle_days days. Leads nobody is assigned to go to everyone who can edit leads. Read the settings first; all fields are replaced",
		Body:        "{enabled: bool, idle_days: integer 1-60, channels: {in_app: bool, whatsapp: bool}}",
	},
	"GET /api/v1/admin/audit-logs": {
		Description: "Search the audit log",
		Paginated:   true, PerPageDefault: 20,
		Query: []QueryParam{
			qs("module", "Module filter."),
			qs("action", "Action filter."),
			qs("user_id", "Actor user (UUID)."),
			qs("resource", "Resource type filter."),
			qs("resource_id", "Resource id filter."),
			qs("search", "Free-text search."),
			qs("date_from", "On/after this date (YYYY-MM-DD)."),
			qs("date_to", "On/before this date (YYYY-MM-DD)."),
		},
	},
	"GET /api/v1/admin/audit-logs/users": {
		Description: "List users that appear in the audit log",
		Query:       []QueryParam{qs("search", "Free-text search.")},
	},
	"GET /api/v1/admin/roles": {
		Description: "List roles (returns the full filtered list)",
		Query: []QueryParam{
			qs("search", "Free-text search over name/slug."),
			qb("is_system", "Filter system vs custom roles."),
			qb("is_active", "Filter active/inactive roles."),
		},
	},
	"GET /api/v1/admin/users": {
		Description: "List users with filters",
		Paginated:   true, PerPageDefault: 20,
		Query: []QueryParam{
			qs("search", "Free-text search over name/email."),
			qs("module", "Filter by assigned module."),
			qs("role", "Filter by assigned role (UUID)."),
			qb("super_admin", "Filter super admins."),
		},
	},
}

// annotationFor returns the curated metadata for a route, if any.
func annotationFor(method string, route string) *EndpointMeta {
	if meta, ok := endpointAnnotations[method+" "+route]; ok {
		copy := meta
		return &copy
	}
	return nil
}

func qs(name, desc string) QueryParam {
	return QueryParam{Name: name, Type: "string", Description: desc}
}
func qi(name, desc string) QueryParam {
	return QueryParam{Name: name, Type: "integer", Description: desc}
}
func qb(name, desc string) QueryParam {
	return QueryParam{Name: name, Type: "boolean", Description: desc}
}
func qe(name, desc string, enum ...string) QueryParam {
	return QueryParam{Name: name, Type: "string", Description: desc, Enum: enum}
}
