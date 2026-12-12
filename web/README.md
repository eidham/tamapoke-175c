# TamaPoke 175C web installer (staged, not published)

Mirror of the plain 1.75 installer, retargeted to `eidham/tamapoke-175c`,
firmware v6.0.4-175c. **Do not publish until the pending binaries land.**

## Pending binaries (parent supplies, then replace every `?v=pending`)

`web/firmware/{bootloader,partitions,boot_app0,app,storage-a,storage-b}.bin`, flashed at
0x0 / 0x8000 / 0xe000 / 0x10000 / 0x610000. Storage is a 25.25MiB LittleFS image
(0x610000..0x1F50000). No part overlaps nvs (0x9000-0xe000), tpstate (0x1F50000)
or tpcollect (0x1F70000); app must stay below 0x610000. Also fill
`ota/manifest.json` sha256/size (PENDING placeholders) after the build.

## Board detection / wrong-board block

`board-detect.js`: WebSerial ROM protocol (vendored esp-web-tools bundles
esptool-js internally with no standalone export, so this replicates its
constants): reset to download mode (USB-JTAG then classic DTR/RTS), SYNC,
chip magic at 0x40001000 (ESP32-S3 = 9), SPI_ATTACH, JEDEC flash ID (SPI
command 0x9F via SPI registers at 0x60002000), size from the ID capacity byte.
32MB = 1.75C, 16MB = plain 1.75. A detected mismatch hard-blocks Install and
points plain boards to https://eidham.github.io/tamapoke-175/web/ . If
detection is unavailable/fails, Install stays blocked until the user picks
1.75C in the board picker AND ticks the explicit board-confirm checkbox.

## Migration

One-time USB install; `.tpsave` backup mandatory first (Save vault). Storage
image flash erases old sprites only; save partitions untouched; leave Erase
device unchecked. Later updates via OTA:
https://eidham.github.io/tamapoke-175c/ota/manifest.json

Sprite packs are not hosted here: `paks.json` points at eperdeme's hosted
packs. Sprites PMD SpriteCollab (CC BY-NC); Pokemon (c) Nintendo / Game Freak /
The Pokemon Company. Personal, non-commercial fan project.
