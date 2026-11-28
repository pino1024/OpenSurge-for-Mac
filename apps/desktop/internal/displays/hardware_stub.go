//go:build !darwin

package displays

import "errors"

type stubHardware struct{}

func platformHardware() Hardware { return stubHardware{} }

func (stubHardware) Snapshot() ([]Target, error) { return nil, nil }
func (stubHardware) Restore([]Target) error {
	return errors.New("display restore is only available on macOS")
}
func (stubHardware) WatchWake(func()) {}
func (stubHardware) GatherOffscreen() (int, error) {
	return 0, errors.New("display restore is only available on macOS")
}
