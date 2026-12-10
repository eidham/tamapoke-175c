#pragma once

// Target board for this firmware (1.75C port of eperdeme/TamaPoke v5.1.0).
//
//   0 = Waveshare ESP32-S3-Touch-AMOLED-1.75  (original TamaPoke board, microSD) - default
//   1 = Waveshare ESP32-S3-Touch-AMOLED-1.75C (aluminium case, no microSD, 32 MB flash)
//       Experimental port. Build with -DBOARD_AMOLED_175C=1 and the partition
//       table in boards/175c/partitions.csv (tools/build_175c.sh does both).
//
// The default build is the original 1.75 and is unchanged by the 1.75C code,
// which is all behind this flag. Trimmed from socquique/TamaPoke v1.22's
// board.h: the Guition 4848S040 and SpotPear Ball128 sections were dropped;
// this port targets the two Waveshare boards only.
//
// HAS_SD means "there is sprite storage" (microSD on the 1.75; LittleFS in
// flash on the 1.75C), not necessarily an SD card. Rule: game/UI code never
// touches raw GPIOs; only board macros, and the firmware degrades whatever
// is 0.
#ifndef BOARD_AMOLED_175C
#define BOARD_AMOLED_175C 0
#endif

// Round panel (AMOLED 466).
#ifndef PANEL_ROUND
#define PANEL_ROUND 1
#endif

// SD over SPI (instead of SDMMC); only enabled by a board that needs it.
#ifndef SD_SPI
#define SD_SPI 0
#endif
