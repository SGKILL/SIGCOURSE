package ingest

import (
	"context"
	"fmt"
	"strings"
	"testing"
)

type mapFetcher struct {
	pages map[string]string
	calls int
}

func (m *mapFetcher) Fetch(_ context.Context, rawURL string) (string, error) {
	m.calls++
	if page, ok := m.pages[rawURL]; ok {
		return page, nil
	}
	return "", fmt.Errorf("unexpected fetch: %s", rawURL)
}

func listingRow(href, name string) string {
	return `<tr><td colspan="2" class="link"><a href="` + href + `" title="` + name + `">` + name + `</a></td><td class="size">-</td><td class="date">2024-Jan-01 00:00</td></tr>`
}

func page(rows ...string) string {
	return `<html><body><table><tbody>` + strings.Join(rows, "\n") + `</tbody></table></body></html>`
}

func TestParseListingResolvesAndDecodes(t *testing.T) {
	body := page(
		listingRow("../", "Parent directory/"),
		listingRow("%28Tutorial%29%20Hacking/", "(Tutorial) Hacking/"),
		listingRow("001%20Intro.mp4", "001 Intro.mp4"),
		listingRow("?C=N&amp;O=A", "Name"),
	)
	entries, err := ParseListing("https://example.test/Cursos/demo/", body)
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 2 {
		t.Fatalf("want 2 entries, got %d: %+v", len(entries), entries)
	}
	if !entries[0].IsDir || entries[0].URL != "https://example.test/Cursos/demo/%28Tutorial%29%20Hacking/" {
		t.Fatalf("bad dir entry: %+v", entries[0])
	}
	if entries[1].IsDir || !strings.HasSuffix(entries[1].URL, "/001%20Intro.mp4") {
		t.Fatalf("bad file entry: %+v", entries[1])
	}
}

func TestCrawlAndNormalizeNestedCourse(t *testing.T) {
	root := "https://example.test/Cursos/demo/"
	wrapper := root + "%5BSite%5D%20-%20Demo%20Course/"
	module1 := wrapper + "01%20Intro/"
	module2 := wrapper + "02%20Deep%20Dive/"
	sub := module2 + "Video%20Clase/"
	sub2 := sub + "Sesion%201/"
	f := &mapFetcher{pages: map[string]string{
		root:    page(listingRow("%5BSite%5D%20-%20Demo%20Course/", "[Site] - Demo Course/")),
		wrapper: page(listingRow("01%20Intro/", "01 Intro/"), listingRow("02%20Deep%20Dive/", "02 Deep Dive/")),
		module1: page(listingRow("001%20Welcome.mp4", "001 Welcome.mp4"), listingRow("001%20Welcome.srt", "001 Welcome.srt")),
		module2: page(listingRow("Video%20Clase/", "Video Clase/")),
		sub:     page(listingRow("Sesion%201/", "Sesion 1/")),
		sub2:    page(listingRow("10%20-%20Tools.mp4", "10 - Tools.mp4"), listingRow("2.%20Setup.mp4", "2. Setup.mp4")),
	}}
	tree, stats, err := CrawlCourse(context.Background(), f, root, "Demo Course", 8, 50)
	if err != nil {
		t.Fatal(err)
	}
	if stats.Pages != 6 {
		t.Fatalf("want 6 pages, got %d", stats.Pages)
	}
	modules := Normalize(tree, "Demo Course")
	if len(modules) != 2 {
		t.Fatalf("want 2 modules, got %d: %+v", len(modules), modules)
	}
	if modules[0].Title != "01 Intro" {
		t.Fatalf("wrapper should be transparent, got %q", modules[0].Title)
	}
	if modules[0].Lessons[0].Title != "Welcome" {
		t.Fatalf("numeric prefix not stripped: %q", modules[0].Lessons[0].Title)
	}
	if modules[0].Lessons[0].Kind != "video" || !strings.HasSuffix(modules[0].Lessons[0].SourceURL, "001%20Welcome.mp4") {
		t.Fatalf("bad lesson: %+v", modules[0].Lessons[0])
	}
	if modules[1].Title != "02 Deep Dive / Sesion 1" {
		t.Fatalf("unexpected nested module title %q", modules[1].Title)
	}
	if len(modules[1].Lessons) != 2 || modules[1].Lessons[0].Title != "Setup" || modules[1].Lessons[1].Title != "Tools" {
		t.Fatalf("unexpected nested lessons: %+v", modules[1].Lessons)
	}
}

func TestNormalizeFlatCourse(t *testing.T) {
	root := &CrawlNode{
		Name: "Curso plano",
		Videos: []Video{
			{Name: "2. Segundo.mp4", URL: "https://x/2.mp4"},
			{Name: "10. Decimo.mp4", URL: "https://x/10.mp4"},
			{Name: "1. Primero.mp4", URL: "https://x/1.mp4"},
		},
	}
	mods := Normalize(root, "Curso plano")
	if len(mods) != 1 {
		t.Fatalf("want 1 module, got %d", len(mods))
	}
	if mods[0].Title != "Curso plano" {
		t.Fatalf("flat module should use course title, got %q", mods[0].Title)
	}
	got := []string{mods[0].Lessons[0].Title, mods[0].Lessons[1].Title, mods[0].Lessons[2].Title}
	want := []string{"Primero", "Segundo", "Decimo"}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("lesson order: want %v, got %v", want, got)
		}
	}
}

func TestNaturalLess(t *testing.T) {
	in := []string{"10. x", "2. y", "1. z"}
	for i := 1; i < len(in); i++ {
		for j := i; j > 0 && naturalLess(in[j], in[j-1]); j-- {
			in[j], in[j-1] = in[j-1], in[j]
		}
	}
	want := []string{"1. z", "2. y", "10. x"}
	for i := range want {
		if in[i] != want[i] {
			t.Fatalf("want %v, got %v", want, in)
		}
	}
}

func TestLessonTitleKeepsMeaningfulText(t *testing.T) {
	cases := map[string]string{
		"001 Introduction.mp4":         "Introduction",
		"1. Sobre esta sección.mp4":    "Sobre esta sección",
		"45.The Scenario hide01.ir.ts": "The Scenario hide01.ir",
	}
	for in, want := range cases {
		if got := lessonTitle(in); got != want {
			t.Fatalf("lessonTitle(%q) = %q, want %q", in, got, want)
		}
	}
}
