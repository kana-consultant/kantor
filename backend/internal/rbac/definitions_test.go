package rbac

import (
	"slices"
	"testing"
)

var hrDocumentPermissions = []string{
	"hris:employee_identity:view",
	"hris:employee_identity:edit",
	"hris:contract:view",
	"hris:contract:manage",
	"hris:contract:send",
	"hris:payslip:view",
	"hris:payslip:manage",
	"hris:payslip:send",
}

func TestHRDocumentPermissionsAreSensitiveAndAdminOnly(t *testing.T) {
	defined := map[string]PermissionDefinition{}
	for _, permission := range DefaultPermissions() {
		if _, dup := defined[permission.ID]; dup {
			t.Fatalf("permission %s defined twice", permission.ID)
		}
		defined[permission.ID] = permission
	}

	admin := SystemRolePermissionIDs(RoleAdmin)
	for _, id := range hrDocumentPermissions {
		permission, ok := defined[id]
		if !ok {
			t.Fatalf("permission %s is not defined", id)
		}
		if !permission.IsSensitive {
			t.Errorf("%s must be IsSensitive", id)
		}
		if permission.ModuleID != ModuleHRIS {
			t.Errorf("%s module = %s, want hris", id, permission.ModuleID)
		}
		if permission.Description == "" {
			t.Errorf("%s needs a description", id)
		}
		if !slices.Contains(admin, id) {
			t.Errorf("Admin must get %s", id)
		}
		for _, role := range []string{RoleManager, RoleStaff, RoleViewer} {
			if slices.Contains(SystemRolePermissionIDs(role), id) {
				t.Errorf("%s must not get %s", role, id)
			}
		}
	}
}

var legalDocumentPermissions = []string{
	"operational:legal_document:view",
	"operational:legal_document:manage",
	"operational:legal_document:send",
}

var invoicePermissions = []string{
	"operational:invoice:view",
	"operational:invoice:manage",
	"operational:invoice:send",
}

func TestLegalDocumentPermissionsAreSensitiveAndAdminOnly(t *testing.T) {
	assertSensitiveAdminOnly(t, legalDocumentPermissions, 3)
}

func TestInvoicePermissionsAreSensitiveAndAdminOnly(t *testing.T) {
	assertSensitiveAdminOnly(t, invoicePermissions, 6)
}

// assertSensitiveAdminOnly checks operational permissions that only Admin gets
// by default and that baseline version adds.
func assertSensitiveAdminOnly(t *testing.T, permissions []string, version int) {
	t.Helper()
	defined := map[string]PermissionDefinition{}
	for _, permission := range DefaultPermissions() {
		defined[permission.ID] = permission
	}
	admin := SystemRolePermissionIDs(RoleAdmin)
	for _, id := range permissions {
		permission, ok := defined[id]
		if !ok {
			t.Fatalf("permission %s is not defined", id)
		}
		if !permission.IsSensitive || permission.ModuleID != ModuleOperational {
			t.Errorf("%s must be a sensitive operational permission", id)
		}
		if !slices.Contains(admin, id) {
			t.Errorf("Admin must get %s", id)
		}
		for _, role := range []string{RoleManager, RoleStaff, RoleViewer} {
			if slices.Contains(SystemRolePermissionIDs(role), id) {
				t.Errorf("%s must not get %s", role, id)
			}
		}
	}
	got := slices.Clone(baselinePermissionVersions[version])
	want := slices.Clone(permissions)
	slices.Sort(got)
	slices.Sort(want)
	if !slices.Equal(got, want) {
		t.Fatalf("baseline v%d = %v, want %v", version, got, want)
	}
}

func TestBaselineV2GrantsHRDocumentPermissions(t *testing.T) {
	if currentBaselineVersion != 6 {
		t.Fatalf("currentBaselineVersion = %d, want 6", currentBaselineVersion)
	}
	got := slices.Clone(baselinePermissionVersions[2])
	want := slices.Clone(hrDocumentPermissions)
	slices.Sort(got)
	slices.Sort(want)
	if !slices.Equal(got, want) {
		t.Fatalf("baseline v2 = %v, want %v", got, want)
	}
	for version := 1; version <= currentBaselineVersion; version++ {
		if len(baselinePermissionVersions[version]) == 0 && len(baselineFollowers[version]) == 0 {
			t.Fatalf("baseline version %d is empty", version)
		}
	}
}

func TestDebtPermissionsDefaults(t *testing.T) {
	defined := map[string]PermissionDefinition{}
	for _, permission := range DefaultPermissions() {
		defined[permission.ID] = permission
	}
	own := []string{"hris:debt:view", "hris:debt:create"}
	all := []string{"hris:debt:view_all", "hris:debt:manage"}
	for _, id := range append(slices.Clone(own), all...) {
		if _, ok := defined[id]; !ok {
			t.Fatalf("permission %s is not defined", id)
		}
		if !slices.Contains(SystemRolePermissionIDs(RoleAdmin), id) {
			t.Errorf("Admin must get %s", id)
		}
	}
	for _, id := range all {
		if !defined[id].IsSensitive {
			t.Errorf("%s must be sensitive", id)
		}
		for _, role := range []string{RoleManager, RoleStaff, RoleViewer} {
			if slices.Contains(SystemRolePermissionIDs(role), id) {
				t.Errorf("%s must not get %s", role, id)
			}
		}
	}
	staff := SystemRolePermissionIDs(RoleStaff)
	for _, id := range own {
		if !slices.Contains(staff, id) {
			t.Errorf("Staff must get %s to file their own kasbon", id)
		}
	}
	if !slices.Contains(SystemRolePermissionIDs(RoleViewer), "hris:debt:view") {
		t.Errorf("Viewer must get hris:debt:view")
	}
	got := slices.Clone(baselinePermissionVersions[4])
	want := append(slices.Clone(own), all...)
	slices.Sort(got)
	slices.Sort(want)
	if !slices.Equal(got, want) {
		t.Fatalf("baseline v4 = %v, want %v", got, want)
	}
}

func TestBaselineV5LetsReimbursementRolesFileKasbon(t *testing.T) {
	want := []permissionFollower{
		{grant: "hris:debt:view", ifHolds: "hris:reimbursement:view"},
		{grant: "hris:debt:create", ifHolds: "hris:reimbursement:create"},
	}
	if !slices.Equal(baselineFollowers[5], want) {
		t.Fatalf("baseline v5 followers = %v, want %v", baselineFollowers[5], want)
	}
	defined := map[string]PermissionDefinition{}
	for _, permission := range DefaultPermissions() {
		defined[permission.ID] = permission
	}
	for version, followers := range baselineFollowers {
		for _, follower := range followers {
			granted, ok := defined[follower.grant]
			if !ok {
				t.Fatalf("v%d grants unknown permission %s", version, follower.grant)
			}
			if _, ok := defined[follower.ifHolds]; !ok {
				t.Fatalf("v%d follows unknown permission %s", version, follower.ifHolds)
			}
			// Followers reach custom roles admins built by hand: never hand
			// out anything sensitive this way.
			if granted.IsSensitive {
				t.Errorf("v%d follower grants sensitive %s", version, follower.grant)
			}
		}
	}
}
