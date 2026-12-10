# Porting eperdeme/TamaPoke v5.1.0 to the Waveshare ESP32-S3-Touch-AMOLED-1.75C

Experimental port. Base: eperdeme/TamaPoke v5.1.0
(`19a3d7e57cc6d51f0853d95729bb79c6dbb0c208`, 2026-12-01). The 1.75C layer is
adapted from socquique/TamaPoke v1.22 (`a441be28270b6d48cc922454df11618fe04d1e45`),
which already runs on the 1.75C. Firmware version string: `5.1.0-175c`.

Build it with `tools/build_175c.sh` (see below). Do NOT flash the web
installer (`web/manifest.json` is the 16 MB single-build installer for the
original 1.75 and was not ported). Flash with esptool; see
`../FLASH-175C.md` — and do the 32 MB factory backup FIRST.

## Layout note (Arduino requirement)

Arduino requires the sketch folder to be named after its `.ino`, so the
sketch sources live in `TamaPoke/` (sources only). `boards/`, `tools/`,
`web/`, `docs/` stay at this project root. `tools/build_175c.sh` compiles
`TamaPoke/`; `boards/175c/partitions.csv` is the 32 MB table.

## What changed vs eperdeme v5.1.0

| File | Change |
|---|---|
| `TamaPoke/board.h` (new) | Trimmed from socquique: `BOARD_AMOLED_175C` default 0, `PANEL_ROUND`, `SD_SPI 0`. Guition/SpotPear sections dropped — this port targets the two Waveshare boards only. |
| `TamaPoke/pin_config.h` | Merged socquique's `#if BOARD_AMOLED_175C` pins: LCD reset GPIO **1**, touch reset GPIO **2**, I2S MCLK GPIO **16**, `BOOT_BUTTON_PIN 0`, `PWR_SENSE_PIN 3`. Original 1.75 pins kept as the `#else`. Adds `HAS_PMU/HAS_RTC/HAS_AUDIO/HAS_SD`, `BOARD_NAME`, `TOUCH_ADDR 0x5A`. |
| `boards/175c/partitions.csv` (new) | 32 MB table (see below). |
| `TamaPoke/collection_store.h` | Hardcoded `tpcollect` address `0xF70000` → `0x1F70000`. |
| `TamaPoke/sdmon.cpp` / `sdmon.h` | `SpriteFS` abstraction: `LittleFS` on the 1.75C, `SD_MMC` otherwise. All 29 `SD_MMC` uses go through it. Eperdeme behaviour kept: `sdScanRegionArt()` (3 probes/region), `PACK BEGIN/COMMIT`, `SUM`, `/cries` handling, `sdLoadCry()`, `sdArtDirty`/`sdThumbsDirty`/`sdTransferAt`, `PmdMon::dex` (int16_t). On the 175C `sdBegin()` NEVER formats (`LittleFS.begin(false, …)`); `SD MOUNT FORMAT` is refused (formatting LittleFS would wipe the sprites). |
| `TamaPoke/rtcbat.cpp` / `rtcbat.h` | Software clock (`time()`/`settimeofday`, floor 2025-01-01) instead of the PCF85063, which is not fitted. `pmuEnablePanel()` does NOT set BLDO1 to 3.3 V on the 1.75C (panel is on VCC3V3/DCDC1; BLDO1 is 1.2 V there). `pwrSetup()` sets the 4 s hardware off, disables all IRQs, `pinMode(GPIO3, INPUT)`. `cpuLightSleep()` also wakes on PWR (GPIO3 high) and BOOT (GPIO0 low). `pwrPoll()`/`pwrShortPressed()`/`pwrLongPressed()`/`batLowWarning()` are stubs (see "Power button" below). |
| `TamaPoke/screenlock.cpp` / `.h` (new) | Copied from socquique: PWR-press lock (`PwrButton` + `ScreenLock` state machines, with compile-time tests). Originally triple-press; changed to **single-press** on 2026-12-02 (see "Single-press lock" below). |
| `TamaPoke/bootbutton.cpp` / `.h` (new) | Copied from socquique: BOOT single = mute toggle, double/long = no-ops (with compile-time tests). |
| `TamaPoke/trainingcapture.cpp` / `.h`, `trainingtouch.cpp` / `.h` (new) | Copied from socquique: strength-training touch capture worker (samples touch during `renderSack`'s QSPI flush so rapid taps are not lost) + exit policy (hold 1 s on the BACK button at 153,384,160×48). |
| `TamaPoke/TamaPoke.ino` | `#include "board.h"` etc.; `FW_VERSION "5.1.0-175c"`; 175C control block (`pollPwrButton`, `pollBootButton`, `updateScreenLock`, `maybeDrawLockHint`, `readTrainingTouch`, `drainTrainingTouch`) wired into `setup()`/`loop()`/`handleTouch()`; lock-aware `powerCtx`/`updateBrightness`/autosave; `leaveSack()` resets the capture; `renderSack()` runs the capture `Frame` and draws the BACK exit button; serial `LOCK?` / `TRAINTRACE` commands. Clock seed on the 1.75C comes from the last saved epoch (`pet.lastSeenEpoch`), never backwards. |
| `tools/build_175c.sh` (new) | FQBN `esp32:esp32:esp32s3:CDCOnBoot=cdc,FlashSize=32M,PSRAM=opi,PartitionScheme=custom`, `-DBOARD_AMOLED_175C=1`, prebuild hook **.3** pointing at `boards/175c/partitions.csv`, verifies the table that went into the build, copies `boot_app0.bin` out (arduino-cli does not). NOTE: socquique overrides hook .1; eperdeme needs .3 because its sketch-root `partitions.csv` is copied by hook .3 *after* .1. |
| `tools/build_spritefs.sh` (new) | Stages Kanto normal sprites + `thumbs.bin` only, `mklittlefs` from the ESP32 core, image size = storage partition (0x1C40000), flash at 0x310000. |
| `tools/flash_175c.sh` (new) | esptool, `--flash_size 32MB`, offsets read from `boards/175c/partitions.csv`. |

## Partition table (32 MB)

```
nvs,        data, nvs,      0x9000,    0x5000
otadata,    data, ota,      0xe000,    0x2000
app0,       app,  ota_0,    0x10000,   0x300000    (3 MiB; app.bin is 2,099,808 bytes)
storage,    data, littlefs, 0x310000,  0x1C40000   (28.25 MiB = 29,622,272 bytes)
tpstate,    data, nvs,      0x1F50000, 0x20000
tpcollect,  data, nvs,      0x1F70000, 0x80000
coredump,   data, coredump, 0x1FF0000, 0x10000
```

This deliberately breaks eperdeme `AGENTS.md` §3.4 ("never move existing
partition offsets"). That rule protects *existing 1.75 saves*; a 1.75C build
has no existing saves, and the 16 MB table cannot hold a sprite partition.
**1.75 and 1.75C saves are NOT transferable by raw flash image; only via
`.tpsave` export/import** (which `save.cpp` supports). `app1` (second OTA
slot) and `ffat` (dead space — no code reference in v5.1.0) are dropped.

## Sprite scope — milestone 1

Kanto normal-only + thumbs in LittleFS. Measured from `web/sprites-kanto.pak`:

- 151 normal sprites: 20,807,757 bytes (~19.85 MiB)
- `thumbs.bin` (1,025 entries, empty blobs for species without art here): 1,073,167 bytes
- **Staged total: 21,880,924 bytes** in a 29,622,272-byte partition
  (~7.7 MB spare raw; LittleFS metadata takes a small cut on top)
- Image verified by round-trip: `mklittlefs -u` unpacks byte-identical files.

**Lost vs eperdeme on the 1.75:** shinies (fall back to the normal sprite,
as socquique already does), cries.pak (9.3 MiB — 19.85 + 9.3 = 29.1 MiB >
28.25 MiB, does not fit; Game Boy procedural cries in `cry_gb.h` remain),
all non-Kanto regions' art. **Kept:** all 1,025 species' *data* (dex, stats,
typings, evolutions, moves — in flash code, not the sprite partition), the
battle engine, Kanto gym ladder, wild encounters/capture for Kanto species,
the 4 minigames, jukebox (chiptune synth), step counter.

**Gating (already built into eperdeme):** `sdScanRegionArt()` probes 3
sprites per region and narrows `gRegionArt`; regions without a pack show
NEEDS PACK and stay out of the egg pool, gym chooser and Pokédex grid. On
the 175C that means Johto–Paldea are NEEDS PACK by design in milestone 1 —
do not present this as "1,025 species with art". A second region could only
be added by *swapping* the LittleFS image, not alongside Kanto.

## Power button — the honest part

On the original 1.75 the AXP2101 PEK IRQ gives three things: short press
(screen on/off), long press (flush-then-power-off warning) and low-battery
warning (flush before brownout). **On the 1.75C there is no PEK IRQ**, so:

- **Short press locks / unlocks the screen.** Single-press toggles the
  screen lock (600 ms "Locked" hint, then the CO5300 is put to sleep;
  single press again to unlock). `pwrShortPressed()` always returns
  false. (Was triple-press in the first 2026-12-02 build; changed to
  single-press the same day — see "Single-press lock" below — because
  Ham found the 350 ms triple timing too fiddly in practice.)
- **Long hold: reworked, not dropped.** `pollPwrButton()` samples GPIO3
  every loop and flushes the pending save at ~3 s of continuous hold,
  ~1 s before the AXP's 4 s hardware cut. That lead time is tight by
  construction (one NVS write takes ~1 s) and **untested on hardware** —
  a save can still be lost if the flush does not finish in time. The 4 s
  cut gives no second warning. `pwrLongPressed()` always returns false;
  do not rely on it.
- **Low battery: covered a different way.** `batLowWarning()` always
  returns false, but `batShouldShutdown()` (voltage monitor, same as the
  1.75) still flushes and powers off before the cell browns out.
- The periodic autosave (screen dim/off, sleeping, or lock-blanked) still
  runs, so the window of unsaved play is the same as on the 1.75.

## Single-press lock (2026-12-02)

Ham found the triple-press lock too fiddly (350 ms gap between taps), so
the lock is now a **single short PWR press** to lock, single press again
to unlock. Nothing else changed.

- `TamaPoke/screenlock.h`: `if (++count_ == 3)` → `if (++count_ == 1)`,
  top comment updated. `DEBOUNCE_MS` / `GAP_MS` / `TAP_MS` unchanged at
  25 / 350 / 600 ms — a tap must still be under 600 ms; a hold of 600 ms
  or more still does not lock. (`GAP_MS` is now effectively unused: the
  count resets to 0 as soon as a tap fires.)
- `TamaPoke/screenlock.cpp`: the `PwrButton` compile-time tests were
  written for triple-press and were rewritten for single-press
  (`single`, `noLong`, `heldAtBegin`, `belowTapLimit`,
  `longLateRelease`, `bounce`, `tinyGlitch`, `wrapSingle`,
  `repeatedSingles`); the triple-only tests (`triple`,
  `noSingleDouble`, `thirdReleaseOnly`, `exactGap`, `lateSecond`,
  `lateThird`, `longSecond`, `longThird`, `wrapGap`, `repeatedTriples`)
  were removed. The `ScreenLock` hint/blank tests are unchanged.
- Rebuilt 2026-12-02: 0 errors, 62 warnings (same pre-existing upstream
  warnings as the triple-press build). Sketch still 2,099,563 bytes of
  the 3 MiB app0; globals 87,760 bytes. `partitions.bin` is
  byte-identical to the triple-press build (same 32 MB table, no offsets
  moved). `storage.littlefs.bin` was not rebuilt or touched.
- Firmware-only zip: `goals/esp32-tamapoke-build/files/tamapoke-175c-v5.1.0-singlepress-fw.zip`
  (app + bootloader + boot_app0 + partitions only). Flash it with the
  firmware-only command in `../FLASH-175C.md` ("Single-press update") —
  it writes only 0x0 / 0x8000 / 0xe000 / 0x10000, so the save (`nvs`,
  `tpstate`, `tpcollect`) and the sprites at 0x310000 survive.

## Fast unlock + reliable wake on battery (2026-12-02)

Ham reported two unlock problems on the single-press build, both confirmed
from his serial log (unlock itself worked — `PWR triple: Unlocked`,
`LOCK locked=0 panel_sleep=0` — but the screen stayed dark / took a while,
and on battery alone a press often did nothing at all until he plugged in
USB / the Arduino serial monitor). Two separate root causes, both fixed in
`TamaPoke.ino` only (single-press behaviour unchanged):

1. **Brightness was never re-applied after unlock (the "stays dark"
   bug).** `updateScreenLock()` set the panel brightness to 0 directly
   (`panel->setBrightness(0)`) without updating `gBrightNow`, which still
   held the old level (e.g. 145). `displayOn()` does NOT restore
   brightness — verified in GFX 1.6.7 `Arduino_CO5300.cpp`, it only sends
   DISPON + SLPOUT. So on unlock, `updateBrightness()` computed the same
   target as the stale `gBrightNow` and skipped the write entirely; the
   panel was awake but at brightness 0 until some later event changed
   the target. Fix: `updateScreenLock()` now sets `gBrightNow = 0` when
   it blanks the panel (keeping the cache honest, same pattern as
   `setup()`), and the unlock branch in `pollPwrButton()` sets
   `gBrightNow = 255` (the sentinel `brightSetLevel()` uses) to force a
   re-apply on the next pass.
2. **A short tap could be lost entirely in light sleep (the "needs USB
   to wake" bug).** While locked/blanked, `loop()` slept the CPU for
   200 ms between 500 ms frames. A tap shorter than that sleep can
   happen and end while the CPU is asleep, and the GPIO wakeup on PWR
   did not reliably wake it on this board — so `pollPwrButton()` saw no
   edge and the tap vanished. Plugging in USB "fixed" it only because
   USB disables light sleep (`!usbPresentNow()`), so polling ran
   continuously. Fix: while locked/blanked, `cpuLightSleep()` is called
   with 20 ms instead of 200 ms, so PWR is polled every ~25 ms and any
   normal tap is sampled several times. The 4 s hardware power-off is
   untouched. Trade-off: a little more battery drain while locked (the
   CPU wakes every 20 ms instead of 200 ms); the panel — the big draw —
   is still off. Hold PWR 4 s to power off for long storage.
3. **Redraw delay.** The unlock branch in `pollPwrButton()` now also
   sets `lastInteract = millis()` (so a long lock does not wake at dim
   stage 2, brightness 8) and `lastRender = 0` (so the next frame renders
   immediately in the same loop pass instead of waiting out the 500 ms
   locked frame period). The 120 ms CO5300 settling delays in
   `displayOn()` are hardware and were deliberately left alone, so
   unlock still takes ~0.1–0.2 s, not zero.

- Rebuilt 2026-12-02: 0 errors, 62 warnings (same pre-existing upstream
  warnings). Sketch 2,099,603 bytes of the 3 MiB app0; globals 87,760
  bytes. `partitions.bin` byte-identical to the single-press build
  (SHA256 `6d2500e45433895f6bdbe7c9b19b13273ecb866455c2b157d2e98c33ba87be56`).
  `storage.littlefs.bin` not rebuilt or touched (SHA256
  `3b75df890da972dd637c6a1cfdda82b747fe65e6c0f59ae019074c26f1054ad3`).
  New app SHA256
  `be5934c5ad797f0e93acab57f1af266354bda0051eba48b475b76331abb13d4f`.
- Firmware-only zip:
  `goals/esp32-tamapoke-build/files/tamapoke-175c-v5.1.0-singlepress-fastunlock-fw.zip`
  (app + bootloader + boot_app0 + partitions only). Flash it with the
  firmware-only command in `../FLASH-175C.md` ("Fast-unlock update") —
  it writes only 0x0 / 0x8000 / 0xe000 / 0x10000, so the save and the
  sprites survive.
- **Compile-tested only, not run on hardware.** Ham must test on battery
  alone (no USB): lock with one press, wait, unlock with one normal
  press — the pet should reappear at full brightness within ~0.2 s.
  A very quick flick (<~50 ms) can still be missed; a deliberate press
  works. If unlock on battery still fails, the next step is to stop
  light-sleeping entirely while locked (more battery drain) — do not
  assume the 20 ms sleep fixed it until Ham confirms.
- Trade-off: a single press can lock the screen accidentally in a
  pocket/bag. That is the price of the easier lock.
- Known stale text (not changed in this rebuild, scope was screenlock
  only): `TamaPoke.ino` still prints `PWR triple: Locked` /
  `PWR triple: Unlocked` on serial and `triple=lock/unlock` in the boot
  line. The behaviour is single-press; only those two strings still say
  "triple". `FW_VERSION` is still `"5.1.0-175c"` — the single-press build
  is identified by its app-bin SHA256 (see `../BUILD-LOG.md`), not by a
  version bump.

## Clock

No PCF85063, so the clock is software-only and **lost on every power cut**.
On boot it is seeded from the last time the game saw
(`pet.lastSeenEpoch`), so time never goes backwards and the scene hour is
sane for the session — but the pet does not age while powered off, and
00:00–06:00 auto-sleep only works if the clock was set that session. The
clock screen must be used to set the time after a power cut (or send
`TIME <epoch>` / `RTCSET <epoch>` over serial).

## Build

```bash
# from port/
bash eperdeme-175c/tools/build_175c.sh --out port/out/
bash eperdeme-175c/tools/build_spritefs.sh port/out/storage.littlefs.bin
```

Toolchain used for this port (see `../BUILD-LOG.md` for the install notes,
including the VM egress-proxy fix): arduino-cli 1.6.0, ESP32 Arduino core
3.3.11, GFX Library for Arduino 1.6.7, SensorLib 0.4.1, XPowersLib 0.3.3.
These are the exact versions eperdeme's CI pins.

Build result (2026-12-02, verified): 0 errors, 62 warnings (all
pre-existing upstream `%u`-vs-`uint32_t` format and deprecated-`getPoint`
warnings; the two warnings this port introduced were fixed). Sketch uses
2,099,563 bytes of the 3 MiB app0; globals 87,760 bytes. The generated
`TamaPoke.ino.partitions.bin` was verified byte-identical to a fresh
`gen_esp32part.py` run over `boards/175c/partitions.csv`.

The default (non-175C) build was also re-checked after these changes: it
compiles (see `../BUILD-LOG.md`). All 175C code is behind
`#if BOARD_AMOLED_175C`; the original 1.75 build is unchanged.

## What is still untested on hardware (no board was attached here)

- Display (CO5300 init on the 1.75C reset pin GPIO1), touch (CST9217 reset
  GPIO2), audio (ES8311 MCLK GPIO16), battery gauge / charging, PWR
  single-press lock/unlock (rebuilt 2026-12-02, compile-tested only — the
  triple-press version was confirmed working by Ham on hardware, the
  single-press change itself is untested on hardware), BOOT mute,
  light-sleep wake on GPIO3/BOOT,
  LittleFS mount + sprite load + `sdScanRegionArt()` narrowing to Kanto,
  save-flush on the ~3 s PWR hold, LAN (ESP-NOW) battle between two 1.75C
  boards, clock loss across a power cut, and the strength-training capture
  worker (taps during `renderSack`, BACK-button exit hold).
- `tools/emu/` was not used: it does not model the 175C pins/RTC/LittleFS,
  so a green emulator run would not be evidence the 175C build boots.

## Sound fix: audible feeding + punch-bag hits on the 1.75C (2026-12-02)

Ham reported feeding and Strength training were silent (feeding itself
worked — tap food, select, it goes in silently; punch-bag hit counter
went up). Two separate causes, both in `TamaPoke.ino` / `audio.cpp` only:

1. **Feeding:** `sfxPlay(SFX_EAT)` was wired up, but `N_EAT` was two 45 ms
   beeps (~0.1 s total) — too short to notice next to the other jingles.
   Fixed earlier the same day (see `BUILD-LOG.md` "Sound fix"): `N_EAT`
   is now a 7-note four-bite chomp (~0.55 s) at the same volume. Not
   changed again in this build.
2. **Punch-bag:** `sackTap()` (legacy path) already plays a throttled
   `SFX_HIT` after the earlier fix, but on the 1.75C hits do **not** go
   through `sackTap()` — they go through `drainTrainingTouch()`, whose
   HIT branch counted the hit with no sound call at all. Fix: a single
   shared throttle helper `playSackHitSfx()` (file-scope, next to the
   sack globals; one `lastSackHitSfx`, 120 ms) is now called from both
   `drainTrainingTouch()` and `sackTap()`, so the two paths cannot fight
   each other and rapid mashing cannot flood the 8-deep sfx queue.
   `leaveSack()` (early exit only) now plays one short `SFX_TAP`, guarded
   by `!sackOverUntil` — the end-of-session `SFX_MEDAL`/`SFX_PLAY` in
   `renderSack()` never calls `leaveSack()`, so it cannot double-play.
   Volume unchanged (Ham hears menu taps fine at volume 4 and wants
   sounds subtle); `N_EAT`, single-press lock, fast-unlock
   brightness/light-sleep behaviour, partitions and saves are untouched.

- Rebuilt 2026-12-02: 0 errors (warnings are the same pre-existing
  upstream ones as prior builds). Sketch 2,099,683 bytes of the 3 MiB
  app0; globals 87,768 bytes. `partitions.bin` byte-identical
  (SHA256 `6d2500e45433895f6bdbe7c9b19b13273ecb866455c2b157d2e98c33ba87be56`).
  `storage.littlefs.bin` not rebuilt or touched (SHA256
  `3b75df890da972dd637c6a1cfdda82b747fe65e6c0f59ae019074c26f1054ad3`).
  New app SHA256
  `af16b59b43527cef1aacb5035bc0937c867bd82a8f5bfffddea7f3b00a5afdd1`.
- Firmware-only zip:
  `goals/esp32-tamapoke-build/files/tamapoke-175c-v5.1.0-singlepress-fastunlock-soundfix-fw.zip`
  (app + bootloader + boot_app0 + partitions only). Flash it with the
  firmware-only command in `../FLASH-175C.md` ("Sound-fix (1.75C bag)
  update") — it writes only 0x0 / 0x8000 / 0xe000 / 0x10000, so the
  save and the sprites survive.
- **Compile-tested only, not run on hardware.** Ham must test at volume
  4: feed once (clear chomp expected) and Strength training (thud per
  hit, counter still rising, short tap on early exit).

## Out of scope for milestone 1

- Web installer (`web/manifest.json`): still the 16 MB single-build
  installer for the original 1.75. A 175C installer needs a separate
  manifest/build and must not offer sprite packs over PUT that cannot fit.
- Second region / shiny / cries packs: do not fit alongside Kanto normal
  (see "Sprite scope").
- OTA updates: no `app1` slot; update via esptool only.
