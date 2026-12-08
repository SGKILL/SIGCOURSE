package catalog

import (
	"testing"
)

func course(id, title, category, difficulty string) Course {
	return Course{ID: id, Title: title, Category: category, Difficulty: difficulty}
}

func TestCuratePathQuotas(t *testing.T) {
	var courses []Course
	for i := 0; i < 10; i++ {
		courses = append(courses, course(
			"b"+string(rune('a'+i)), "B "+string(rune('a'+i)), "Red Team", "beginner"))
	}
	courses = append(courses,
		course("i1", "I 1", "Red Team", "intermediate"),
		course("a1", "A 1", "Red Team", "advanced"),
	)
	got := curatePath(courses, []string{"Red Team"})
	if len(got) != 7 {
		t.Fatalf("len = %d, quiero 7: %v", len(got), got)
	}
	if got[0].Difficulty != "beginner" || got[4].Difficulty != "intermediate" || got[6].Difficulty != "advanced" {
		t.Fatalf("orden inesperado: %v", got)
	}
}

func TestCuratePathFillsMissingStage(t *testing.T) {
	courses := []Course{
		course("b1", "B 1", "Cloud", "beginner"),
		course("b2", "B 2", "Cloud", "beginner"),
		course("b3", "B 3", "Cloud", "beginner"),
		course("b4", "B 4", "Cloud", "beginner"),
		course("b5", "B 5", "Cloud", "beginner"),
		course("b6", "B 6", "Cloud", "beginner"),
		course("b7", "B 7", "Cloud", "beginner"),
	}
	got := curatePath(courses, []string{"Cloud"})
	if len(got) != 7 {
		t.Fatalf("len = %d, quiero 7 (sin intermedios avanza con fundamentos)", len(got))
	}
}

func TestCuratePathIgnoresOtherCategoriesAndUnknownDifficulty(t *testing.T) {
	courses := []Course{
		course("x", "X", "Linux", "beginner"),
		course("y", "Y", "Cloud", "experto"),
		course("z", "Z", "Cloud", "advanced"),
	}
	got := curatePath(courses, []string{"Cloud"})
	if len(got) != 1 || got[0].ID != "z" {
		t.Fatalf("got %v, quiero solo el curso avanzado de Cloud", got)
	}
}

func TestCuratePathDeterministic(t *testing.T) {
	courses := []Course{
		course("2", "B", "Red Team", "beginner"),
		course("1", "A", "Red Team", "beginner"),
	}
	first := curatePath(courses, []string{"Red Team"})
	second := curatePath(courses, []string{"Red Team"})
	if first[0].ID != "1" || first[1].ID != "2" || second[0].ID != "1" || second[1].ID != "2" {
		t.Fatalf("orden no determinista: %v / %v", first, second)
	}
}

func TestNormalizeInterests(t *testing.T) {
	got := normalizeInterests([]string{" Red Team ", "red team", "", "Web Security", "web security", "  "})
	want := []string{"Red Team", "Web Security"}
	if len(got) != len(want) {
		t.Fatalf("got %v want %v", got, want)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("got %v want %v", got, want)
		}
	}
}
