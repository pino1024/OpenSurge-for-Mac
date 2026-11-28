//go:build !darwin

package landash

func startScreenLockWatch() {}

func screenLocked() bool { return false }
