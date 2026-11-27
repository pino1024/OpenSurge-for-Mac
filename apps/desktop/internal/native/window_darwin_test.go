package native

import "testing"

func TestHostMemoryPercent(t *testing.T) {
	p, ok := HostMemoryPercent()
	if !ok {
		t.Fatal("host memory statistics unavailable")
	}
	if p < 0 || p > 100 {
		t.Fatalf("implausible memory percent %.1f", p)
	}
	t.Logf("host memory %.1f%%", p)
}

func TestHostDiskPercent(t *testing.T) {
	p, ok := HostDiskPercent()
	if !ok {
		t.Fatal("host disk statistics unavailable")
	}
	if p < 0 || p > 100 {
		t.Fatalf("implausible disk percent %.1f", p)
	}
	t.Logf("host disk %.1f%%", p)
}

func TestHostMemoryTotal(t *testing.T) {
	total, ok := HostMemoryTotal()
	if !ok || total < 1<<30 {
		t.Fatalf("host memory total %d ok=%v", total, ok)
	}
	t.Logf("host memory total %d", total)
}

func TestHostDiskBytes(t *testing.T) {
	used, total, ok := HostDiskBytes()
	if !ok || total == 0 || used > total {
		t.Fatalf("host disk used=%d total=%d ok=%v", used, total, ok)
	}
	t.Logf("host disk %d / %d", used, total)
}

func TestHostGPUPercent(t *testing.T) {
	p, ok := HostGPUPercent()
	if !ok {
		t.Log("host GPU utilization unavailable")
		return
	}
	if p < 0 || p > 100 {
		t.Fatalf("implausible GPU percent %.1f", p)
	}
	t.Logf("host GPU %.1f%%", p)
}

func TestHostGPUInfo(t *testing.T) {
	device, renderer, tiler, cores, memUsed, memAlloc, ok := HostGPUInfo()
	if !ok {
		t.Log("host GPU utilization unavailable")
		return
	}
	if device < 0 || device > 100 || renderer < 0 || renderer > 100 || tiler < 0 || tiler > 100 {
		t.Fatalf("implausible GPU info device=%.1f renderer=%.1f tiler=%.1f", device, renderer, tiler)
	}
	if cores < 0 || cores > 64 {
		t.Fatalf("implausible GPU core count %d", cores)
	}
	if memAlloc > 0 && memUsed > memAlloc*4 {
		t.Fatalf("implausible GPU memory %d / %d", memUsed, memAlloc)
	}
	t.Logf("host GPU device %.1f%% renderer %.1f%% tiler %.1f%% cores %d memory %d / %d", device, renderer, tiler, cores, memUsed, memAlloc)
}

func TestHostNPUPercent(t *testing.T) {
	HostNPUPercent()
	p, ok := HostNPUPercent()
	if !ok {
		t.Log("host NPU occupancy unavailable")
		return
	}
	if p < 0 || p > 100 {
		t.Fatalf("implausible NPU percent %.1f", p)
	}
	t.Logf("host NPU %.1f%%", p)
}

func TestFanSample(t *testing.T) {
	c, cOK, rpm, rpmOK, minRPM, maxRPM := FanSample()
	if !rpmOK {
		t.Fatal("fan speed unavailable")
	}
	if rpm < 0 || rpm > 20000 {
		t.Fatalf("implausible fan rpm %.0f", rpm)
	}
	if maxRPM <= minRPM || minRPM < 0 || maxRPM > 20000 {
		t.Fatalf("implausible fan range %.0f–%.0f", minRPM, maxRPM)
	}
	if cOK && (c < 5 || c > 130) {
		t.Fatalf("implausible fan sensor %.1fC", c)
	}
	t.Logf("fan sensor %.1fC ok=%v rpm %.0f range %.0f–%.0f", c, cOK, rpm, minRPM, maxRPM)
}

func TestCoreCPUTicks(t *testing.T) {
	used, total, ok := CoreCPUTicks()
	if !ok || len(used) < 2 || len(used) != len(total) {
		t.Fatalf("cores used=%d total=%d ok=%v", len(used), len(total), ok)
	}
	for i := range used {
		if total[i] < used[i] || total[i] == 0 {
			t.Fatalf("core %d ticks used=%d total=%d", i, used[i], total[i])
		}
	}
	t.Logf("cores %d", len(used))
}

func TestCoreTemps(t *testing.T) {
	temps := CoreTemps()
	used, _, ok := CoreCPUTicks()
	if !ok || len(temps) != len(used) || len(temps) < 2 {
		t.Fatalf("core temps %d ticks %d ok=%v", len(temps), len(used), ok)
	}
	for i, temp := range temps {
		if temp < 5 || temp > 130 {
			t.Fatalf("core %d temp %.1f", i, temp)
		}
	}
	t.Logf("core temps %v", temps)
}

func TestSensorGroupTemps(t *testing.T) {
	power, gpu, performance, ok := SensorGroupTemps()
	if !ok {
		t.Fatal("sensor groups unavailable")
	}
	for _, temp := range []float64{power, gpu, performance} {
		if temp < 5 || temp > 130 {
			t.Fatalf("group temps power=%.1f gpu=%.1f performance=%.1f", power, gpu, performance)
		}
	}
	t.Logf("groups power %.1f gpu %.1f performance %.1f", power, gpu, performance)
}

func TestCPUTempC(t *testing.T) {
	c, ok := CPUTempC()
	if !ok {
		t.Fatal("CPU core temperature sensor not found")
	}
	if c < 10 || c > 120 {
		t.Fatalf("implausible CPU temp %.1fC", c)
	}
	t.Logf("CPU core temp %.1fC", c)
}

func TestExternalURLBoundary(t *testing.T) {
	for _, url := range []string{"https://github.com/YTwsy/OpenSurge-for-Mac", "http://192.0.2.1/"} {
		if !ExternalURLAllowed(url) {
			t.Fatalf("valid link rejected: %s", url)
		}
	}
	for _, url := range []string{"file:///etc/passwd", "javascript:alert(1)", "wails://localhost/api/v1/overview", "https://user:secret@example.com", "mailto:me@example.com", "https:", ""} {
		if ExternalURLAllowed(url) {
			t.Fatalf("unsafe link accepted: %s", url)
		}
	}
}
