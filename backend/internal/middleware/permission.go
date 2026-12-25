package middleware

// Can reports whether the caller holds a permission: a super admin always
// does. Use it where a permission changes what a response contains; routes
// are guarded with RequirePermission.
func (p Principal) Can(permission string) bool {
	return p.IsSuperAdmin || hasPermission(p, permission)
}

// CanInModule is Can for data served outside the module's own routes: like
// those routes, it also asks for a role in the module.
func (p Principal) CanInModule(moduleID string, permission string) bool {
	if p.IsSuperAdmin {
		return true
	}
	if _, member := p.ModuleRoles[moduleID]; !member {
		return false
	}
	return hasPermission(p, permission)
}
