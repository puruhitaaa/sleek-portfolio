package config

import "testing"

func TestLoadNodeEnvInference(t *testing.T) {
	t.Run("defaults to development locally when NODE_ENV and VERCEL envs are unset", func(t *testing.T) {
		t.Setenv("NODE_ENV", "")
		t.Setenv("VERCEL_ENV", "")
		t.Setenv("VERCEL", "")

		cfg := Load()
		if cfg.NodeEnv != "development" || cfg.IsProduction() {
			t.Fatalf("got NodeEnv=%q IsProduction=%v, want development/false", cfg.NodeEnv, cfg.IsProduction())
		}
	})

	t.Run("infers production from VERCEL_ENV=production when NODE_ENV is unset", func(t *testing.T) {
		t.Setenv("NODE_ENV", "")
		t.Setenv("VERCEL_ENV", "production")
		t.Setenv("VERCEL", "")

		cfg := Load()
		if cfg.NodeEnv != "production" || !cfg.IsProduction() {
			t.Fatalf("got NodeEnv=%q IsProduction=%v, want production/true", cfg.NodeEnv, cfg.IsProduction())
		}
	})

	t.Run("infers production from VERCEL_ENV=preview when NODE_ENV is unset", func(t *testing.T) {
		t.Setenv("NODE_ENV", "")
		t.Setenv("VERCEL_ENV", "preview")
		t.Setenv("VERCEL", "")

		cfg := Load()
		if cfg.NodeEnv != "production" || !cfg.IsProduction() {
			t.Fatalf("got NodeEnv=%q IsProduction=%v, want production/true", cfg.NodeEnv, cfg.IsProduction())
		}
	})

	t.Run("infers production from VERCEL=1 when NODE_ENV is unset", func(t *testing.T) {
		t.Setenv("NODE_ENV", "")
		t.Setenv("VERCEL_ENV", "")
		t.Setenv("VERCEL", "1")

		cfg := Load()
		if cfg.NodeEnv != "production" || !cfg.IsProduction() {
			t.Fatalf("got NodeEnv=%q IsProduction=%v, want production/true", cfg.NodeEnv, cfg.IsProduction())
		}
	})

	t.Run("respects explicit NODE_ENV=development even if VERCEL=1", func(t *testing.T) {
		t.Setenv("NODE_ENV", "development")
		t.Setenv("VERCEL_ENV", "preview")
		t.Setenv("VERCEL", "1")

		cfg := Load()
		if cfg.NodeEnv != "development" || cfg.IsProduction() {
			t.Fatalf("got NodeEnv=%q IsProduction=%v, want development/false", cfg.NodeEnv, cfg.IsProduction())
		}
	})
}
