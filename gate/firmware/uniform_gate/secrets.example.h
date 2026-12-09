// Copy this file to "secrets.h" (same folder) and fill in your own values.
// secrets.h is git-ignored, so your Wi-Fi password is never pushed.
#pragma once

#define WIFI_SSID "your-wifi-name"
#define WIFI_PASS "your-wifi-password"

// The laptop running gate/backend (run `ipconfig` there, use the IPv4 address).
#define SERVER_URL "http://192.168.1.50:8000"

// Must be the same value as GATE_KEY in gate/.env on the laptop.
#define GATE_KEY "change-me-to-a-long-random-string"
