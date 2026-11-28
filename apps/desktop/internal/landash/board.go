package landash

import "sync"

var (
	boardMu   sync.Mutex
	boardPage int
	boardSeq  uint64
)

func SetBoardPage(page int) {
	boardMu.Lock()
	boardPage = wrapBoardPage(page)
	boardSeq++
	boardMu.Unlock()
}

func AdvanceBoardPage(delta int) {
	if delta == 0 {
		return
	}
	boardMu.Lock()
	boardPage = wrapBoardPage(boardPage + delta)
	boardSeq++
	boardMu.Unlock()
}

func wrapBoardPage(page int) int {
	const n = 2
	page %= n
	if page < 0 {
		page += n
	}
	return page
}

func boardView() (page int, seq uint64) {
	boardMu.Lock()
	defer boardMu.Unlock()
	return boardPage, boardSeq
}
