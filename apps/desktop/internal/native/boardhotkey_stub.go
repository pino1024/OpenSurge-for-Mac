//go:build !darwin

package native

func RegisterBoardHotKey(func(int)) {}

func UnregisterBoardHotKey() {}
