package operational

import (
	"reflect"
	"strings"
	"testing"
)

func TestVisibleProjectsFilter(t *testing.T) {
	t.Parallel()

	filter, args := visibleProjectsFilter("user-1", true, 2)
	for _, want := range []string{"projects.created_by = $2::uuid", "project_members", "pm.user_id = $2::uuid"} {
		if !strings.Contains(filter, want) {
			t.Fatalf("restricted filter misses %q: %s", want, filter)
		}
	}
	if !reflect.DeepEqual(args, []interface{}{"user-1"}) {
		t.Fatalf("restricted args = %#v", args)
	}

	if filter, args := visibleProjectsFilter("user-1", false, 1); filter != "" || len(args) != 0 {
		t.Fatalf("super admin must see every project, got %q %#v", filter, args)
	}
}
