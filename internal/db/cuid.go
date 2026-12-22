package db

import (
	"sync"

	"github.com/nrednav/cuid2"
)

var (
	cuidOnce sync.Once
	cuidGen  func() string
)

// NewID generates a 24-character CUID2 matching drizzle-cuid2's varchar(24) primary keys.
func NewID() string {
	cuidOnce.Do(func() {
		gen, err := cuid2.Init(cuid2.WithLength(24))
		if err != nil {
			cuidGen = cuid2.Generate
			return
		}
		cuidGen = gen
	})
	return cuidGen()
}
