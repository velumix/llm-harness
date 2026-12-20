//go:build android

package main

import (
	"fmt"
	"net/http"
	"strings"
	"time"

	_ "tailscale.com/feature/androidbin"
	"tailscale.com/ipn/localapi"
)

// Tailscale's upstream ipn/localapi/cert.go currently carries a `!android`
// build tag, even though tailscale.com/feature/acme and LocalBackend's ACME
// cert provisioning are compiled in on Android. Registering the `/cert/`
// LocalAPI route here enables tsnet.Server.ListenTLS to issue and renew
// real *.ts.net Let's Encrypt certificates natively on GOOS=android.
func init() {
	localapi.Register("cert/", func(h *localapi.Handler, w http.ResponseWriter, r *http.Request) {
		if !h.PermitWrite && !h.PermitCert {
			http.Error(w, "cert access denied", http.StatusForbidden)
			return
		}
		domain, ok := strings.CutPrefix(r.URL.Path, "/localapi/v0/cert/")
		if !ok || domain == "" {
			http.Error(w, "invalid cert domain path", http.StatusBadRequest)
			return
		}
		var minValidity time.Duration
		if v := r.URL.Query().Get("min_validity"); v != "" {
			d, err := time.ParseDuration(v)
			if err != nil {
				http.Error(w, fmt.Sprintf("invalid validity parameter: %v", err), http.StatusBadRequest)
				return
			}
			minValidity = d
		}
		pair, err := h.LocalBackend().GetCertPEMWithValidity(r.Context(), domain, minValidity)
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		w.Header().Set("Content-Type", "text/plain")
		switch r.URL.Query().Get("type") {
		case "", "crt", "cert":
			_, _ = w.Write(pair.CertPEM)
		case "key":
			_, _ = w.Write(pair.KeyPEM)
		case "pair":
			_, _ = w.Write(pair.KeyPEM)
			_, _ = w.Write(pair.CertPEM)
		default:
			http.Error(w, `invalid type; want "cert", "key", or "pair"`, http.StatusBadRequest)
		}
	})
}
