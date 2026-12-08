package ingest

import "testing"

func TestInferLang(t *testing.T) {
	cases := []struct {
		want  string
		texts []string
	}{
		{"EN", []string{"@Ecs~S1-Real Ethical Hacking in 46 Hours Certificated CSEH-CEH PRO"}},
		{"ES", []string{"Curso de Hacking Etico desde cero"}},
		{"EN", []string{"AWS Certified Solutions Architect Associate", "Introduction to the cloud", "Networking basics for beginners"}},
		{"ES", []string{"Introducción a Redes", "Clases practicas del curso", "Como configurar un router paso a paso"}},
		{"ES", []string{"Python desde cero"}},
		{"EN", []string{"Python for Beginners: The Complete Course part 1"}},
	}
	for _, c := range cases {
		if got := InferLang(c.texts...); got != c.want {
			t.Errorf("InferLang(%q) = %s, quiero %s", c.texts, got, c.want)
		}
	}
}

func TestInferCourseLang(t *testing.T) {
	cases := []struct {
		want    string
		title   string
		lessons []string
	}{
		{"EN", "@HackingAssets - Red Team Operator Malware Development Essentials", []string{"Intro - HackingAssets", "VM-setup", "PE-format"}},
		{"ES", "Introducción al Curso de Ethical Hacking, Seguridad Ofensiva y Pentesting", []string{"Intro", "the basics", "how to scan"}},
		{"ES", "Curso de Python", []string{"Install", "Variables and types"}},
		{"EN", "AWS Certified Solutions Architect Associate", []string{"Introduction to the cloud", "Networking basics"}},
		{"ES", "Udemy - Curso de Raspberry Pi 4 Model B con Python, IoT y Domotica", nil},
		{"ES", "Curso de Docker", nil},
		{"EN", "Python for Beginners: The Complete Course part 1", nil},
		{"EN", "Android Application Static Analysis", nil},
	}
	for _, c := range cases {
		if got := InferCourseLang(c.title, c.lessons); got != c.want {
			t.Errorf("InferCourseLang(%q) = %s, quiero %s", c.title, got, c.want)
		}
	}
}
