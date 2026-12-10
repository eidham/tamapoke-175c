#pragma once
#include <Arduino.h>

// RTC PCF85063: hora persistente mientras la placa tenga alimentacion
// 1.75C (BOARD_AMOLED_175C): no PCF85063, software clock (time()/settimeofday),
// lost when the AXP cuts power; the sketch seeds it from the last saved epoch.
bool rtcBegin();
uint32_t rtcEpoch();             // segundos unix; 0 si el RTC no es valido
void rtcSetEpoch(uint32_t e);

// PMU AXP2101: estado de la bateria
bool batBegin();
void pmuEnablePanel();           // enciende BLDO1 (OLED VDD 3.3V); llamar antes de gfx->begin()
int batPercent();                // 0-100, -1 si no hay bateria conectada
bool batCharging();
bool usbPresent();
void cpuLightSleep(uint32_t ms);   // light sleep; wakes on timer or touch (TP_INT)
                                   // 1.75C: also wakes on PWR (GPIO3, high) and BOOT (GPIO0, low)
bool usbPresentNow();              // sin cache (una lectura I2C): para decidir si se puede dormir
bool batShouldShutdown();          // descargada hasta el limite seguro (batcurve.h): guardar y apagar
void batPowerOff();                // apagado fisico del PMU
void batSetPollMs(uint32_t ms);    // cada cuanto se lee el PMU por I2C (se alarga con la pantalla apagada)

// boton PWR del AXP2101: pulsacion larga 4s = apagado fisico (RTC sigue vivo);
// la pulsacion corta la captura el firmware (pantalla on/off)
//
// 1.75C: there is no PEK IRQ. pwrPoll() is a no-op, pwrShortPressed() is always
// false (a single press does nothing; the triple press toggles the screen
// lock, see screenlock.h), pwrLongPressed() is always false, and
// batLowWarning() is always false. The flush-before-power-loss paths are
// reworked, not dropped: the sketch samples GPIO3 in pollPwrButton() and
// flushes at ~3 s of continuous hold, ~1 s before the AXP's 4 s hardware
// cut; low battery is still covered by batShouldShutdown() (voltage).
void pwrSetup();
// Reads the PMU's latched interrupts ONCE and remembers them. Call this exactly
// once per loop pass, before the accessors below -- they consume what it saw and
// do no I2C of their own. See the note in rtcbat.cpp for why there can only be
// one poller.
void pwrPoll();
bool pwrShortPressed();  // screen on/off
// The hold is on its way to the AXP2101's own power-off. This is the only
// warning the firmware gets that the rails are about to drop, so it is the one
// chance to flush a pending save.
bool pwrLongPressed();
// The gauge has dropped past its low-battery warning level. Same purpose: flush
// before a brownout rather than after it.
bool batLowWarning();
uint32_t pmuReadErrors();  // IRQ status reads that failed on I2C (HEALTH pmu_err=)
