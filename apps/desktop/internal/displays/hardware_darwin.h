#ifndef OPENSURGE_DISPLAYS_HARDWARE_DARWIN_H
#define OPENSURGE_DISPLAYS_HARDWARE_DARWIN_H

#include <stdint.h>

typedef struct {
	uint32_t serial;
	int32_t originX;
	int32_t originY;
	int pointW;
	int pointH;
	int pixelW;
	int pixelH;
	double refreshHz;
	int main;
} OpenSurgeDisplay;

int openSurgeSnapshotDisplays(OpenSurgeDisplay *out, int capacity);
int openSurgeRestoreDisplays(const OpenSurgeDisplay *displays, int count);
int openSurgeGatherOffscreenWindows(int *moved);
void openSurgeWatchDisplayWake(void);

#endif
