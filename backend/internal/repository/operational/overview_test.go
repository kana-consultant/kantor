package operational

import (
	"reflect"
	"strings"
	"testing"
)

func TestVisibleProjectsFilter(t *testing.T) {
	t.Parallel()

	filter, args := visibleProjectsFilter("user-1", true)
	for _, want := range []string{"projects.created_by = $1", "project_members", "pm.user_id = $1"} {
		if !strings.Contains(filter, want) {
			t.Fatalf("restricted filter misses %q: %s", want, filter)
		}
	}
	if !reflect.DeepEqual(args, []interface{}{"user-1"}) {
		t.Fatalf("restricted args = %#v", args)
	}

	if filter, args := visibleProjectsFilter("user-1", false); filter != "" || len(args) != 0 {
		t.Fatalf("super admin must see every project, got %q %#v", filter, args)
	}
}
