package landash

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"sync"
	"time"
)

const Port = 8788

type Snapshot struct {
	Enabled bool   `json:"enabled"`
	Running bool   `json:"running"`
	URL     string `json:"url,omitempty"`
	Error   string `json:"error,omitempty"`
}

type Server struct {
	dir     string
	mu      sync.Mutex
	enabled bool
	http    *http.Server
	ln      net.Listener
	lastErr string
}

func New(directory string) *Server {
	s := &Server{dir: directory}
	s.enabled = s.load()
	return s
}

func (s *Server) Snapshot() Snapshot {
	s.mu.Lock()
	defer s.mu.Unlock()
	snap := Snapshot{Enabled: s.enabled, Running: s.ln != nil, Error: s.lastErr}
	if snap.Running {
		snap.URL = fmt.Sprintf("http://%s:%d", lanHost(), Port)
	}
	return snap
}

func (s *Server) ApplySaved() {
	s.mu.Lock()
	on := s.enabled
	s.mu.Unlock()
	if on {
		_ = s.start()
	}
}

func (s *Server) SetEnabled(enabled bool) Snapshot {
	s.mu.Lock()
	s.enabled = enabled
	s.mu.Unlock()
	_ = s.save()
	if enabled {
		_ = s.start()
	} else {
		s.stop()
	}
	return s.Snapshot()
}

func (s *Server) Close() {
	s.stop()
}

func (s *Server) path() string {
	return filepath.Join(s.dir, "landash.json")
}

func (s *Server) load() bool {
	raw, err := os.ReadFile(s.path())
	if err != nil {
		return false
	}
	var cfg struct {
		Enabled bool `json:"enabled"`
	}
	if json.Unmarshal(raw, &cfg) != nil {
		return false
	}
	return cfg.Enabled
}

func (s *Server) save() error {
	s.mu.Lock()
	enabled := s.enabled
	s.mu.Unlock()
	if err := os.MkdirAll(s.dir, 0o700); err != nil {
		return err
	}
	raw, _ := json.Marshal(struct {
		Enabled bool `json:"enabled"`
	}{enabled})
	return os.WriteFile(s.path(), raw, 0o600)
}

func (s *Server) start() error {
	s.mu.Lock()
	if s.ln != nil {
		s.lastErr = ""
		s.mu.Unlock()
		return nil
	}
	s.mu.Unlock()
	ln, err := net.Listen("tcp", fmt.Sprintf("0.0.0.0:%d", Port))
	if err != nil {
		s.mu.Lock()
		s.lastErr = "port_busy"
		s.mu.Unlock()
		return err
	}
	srv := &http.Server{Handler: s.handler(), ReadHeaderTimeout: 8 * time.Second}
	s.mu.Lock()
	s.ln = ln
	s.http = srv
	s.lastErr = ""
	s.mu.Unlock()
	startHostSampler()
	startTrafficPacker()
	startScreenLockWatch()
	go func() {
		err := srv.Serve(ln)
		if err != nil && !errors.Is(err, http.ErrServerClosed) {
			s.mu.Lock()
			s.lastErr = "listen_failed"
			s.ln = nil
			s.http = nil
			s.mu.Unlock()
		}
	}()
	return nil
}

func (s *Server) stop() {
	s.mu.Lock()
	srv := s.http
	s.http = nil
	s.ln = nil
	s.mu.Unlock()
	stopHostSampler()
	stopTrafficPacker()
	if srv == nil {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	_ = srv.Shutdown(ctx)
}

func lanHost() string {
	ifaces, err := net.Interfaces()
	if err != nil {
		return "127.0.0.1"
	}
	for _, iface := range ifaces {
		addrs, _ := iface.Addrs()
		for _, addr := range addrs {
			ip, ok := addr.(*net.IPNet)
			if !ok || ip.IP.To4() == nil || ip.IP.IsLoopback() || ip.IP.IsLinkLocalUnicast() {
				continue
			}
			return ip.IP.String()
		}
	}
	return "127.0.0.1"
}
