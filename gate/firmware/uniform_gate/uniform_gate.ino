#include <SPI.h>
#include <MFRC522.h>
#include <WiFi.h>
#include <HTTPClient.h>
#include "secrets.h"   // copy secrets.example.h -> secrets.h

// ---------- RC522 pins (from your working sketch) ----------
#define SS_PIN   5   // RC522 SDA
#define RST_PIN  22  // RC522 RST
#define SCK_PIN  18  // RC522 SCK
#define MISO_PIN 19  // RC522 MISO
#define MOSI_PIN 23  // RC522 MOSI

// ---------- output pins (change here if you wired differently) ----------
#define GREEN_PIN  25   // green LED (through ~220 ohm resistor)
#define RED_PIN    26   // red LED   (through ~220 ohm resistor)
#define BUZZER_PIN 33   // ACTIVE buzzer (a passive one needs tone() instead)

// ---------- Wi-Fi / server settings come from secrets.h (not committed) ----------
MFRC522 rfid(SS_PIN, RST_PIN);

// ---------- outputs ----------
// One "pulse" = LED and buzzer on together, then off together.
void pulse(int ledPin, int ms) {
  digitalWrite(ledPin, HIGH);
  digitalWrite(BUZZER_PIN, HIGH);
  delay(ms);
  digitalWrite(ledPin, LOW);
  digitalWrite(BUZZER_PIN, LOW);
}

void pulseBoth(int ms) {
  digitalWrite(GREEN_PIN, HIGH);
  digitalWrite(RED_PIN, HIGH);
  digitalWrite(BUZZER_PIN, HIGH);
  delay(ms);
  digitalWrite(GREEN_PIN, LOW);
  digitalWrite(RED_PIN, LOW);
  digitalWrite(BUZZER_PIN, LOW);
}

// Two quick green chirps: in uniform
void showCompliant() {
  Serial.println(">> COMPLIANT");
  pulse(GREEN_PIN, 80);
  delay(80);
  pulse(GREEN_PIN, 80);
}

// Three long red buzzes: not in uniform
void showNonCompliant() {
  Serial.println(">> NON-COMPLIANT");
  for (int i = 0; i < 3; i++) {
    pulse(RED_PIN, 350);
    if (i < 2) delay(150);
  }
}

// Quick alternating green/red blips: nothing clear detected, tap again
void showRetry() {
  Serial.println(">> RETRY: nothing clear detected, tap again");
  for (int i = 0; i < 3; i++) {
    pulse(GREEN_PIN, 120);
    delay(60);
    pulse(RED_PIN, 120);
    delay(60);
  }
}

// Red short, short, long: card not registered to any student
void showUnregistered() {
  Serial.println(">> UNREGISTERED card");
  pulse(RED_PIN, 100);
  delay(100);
  pulse(RED_PIN, 100);
  delay(100);
  pulse(RED_PIN, 600);
}

// NEW - one long green: card was just linked to a student (registration mode)
void showRegistered() {
  Serial.println(">> CARD REGISTERED");
  pulse(GREEN_PIN, 900);
}

// NEW - red, pause, red: card refused (belongs to another student / not a student)
void showRefused() {
  Serial.println(">> CARD REFUSED");
  pulse(RED_PIN, 250);
  delay(200);
  pulse(RED_PIN, 250);
}

// Check or cooldown still running: ignore the tap (no output)
void showBusy() {
  Serial.println(">> BUSY: wait a moment, ignoring tap");
}

// Both LEDs and one long beep: Wi-Fi, server or key problem
void showError(const String& why) {
  Serial.println(">> ERROR: " + why);
  pulseBoth(700);
}

// ---------- Wi-Fi ----------
void connectWifi() {
  if (WiFi.status() == WL_CONNECTED) return;
  Serial.print("Connecting to Wi-Fi");
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  unsigned long start = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - start < 15000) {
    delay(500);
    Serial.print(".");
  }
  Serial.println();
  if (WiFi.status() == WL_CONNECTED) {
    Serial.print("Wi-Fi connected, ESP32 IP: ");
    Serial.println(WiFi.localIP());
  }
}

// ---------- UID as UPPERCASE hex, no spaces: F907039E ----------
String readUid() {
  String s = "";
  for (byte i = 0; i < rfid.uid.size; i++) {
    if (rfid.uid.uidByte[i] < 0x10) s += "0";
    s += String(rfid.uid.uidByte[i], HEX);
  }
  s.toUpperCase();
  return s;
}

// Reads the value of the "status" field from the reply, e.g. {"status":"compliant",...}
String statusOf(const String& body) {
  int k = body.indexOf("\"status\"");
  if (k < 0) return "";
  int q1 = body.indexOf('"', body.indexOf(':', k) + 1);
  if (q1 < 0) return "";
  int q2 = body.indexOf('"', q1 + 1);
  if (q2 < 0) return "";
  return body.substring(q1 + 1, q2);
}

// ---------- send the tap to the kiosk backend ----------
void sendTap(const String& uid) {
  connectWifi();
  if (WiFi.status() != WL_CONNECTED) {
    showError("no Wi-Fi");
    return;
  }

  HTTPClient http;
  http.begin(String(SERVER_URL) + "/trigger?wait=true");
  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-Gate-Key", GATE_KEY);
  http.setTimeout(15000);   // the backend waits up to 12 s for the camera check

  unsigned long t0 = millis();
  int code = http.POST("{\"uid\":\"" + uid + "\"}");
  String body = (code > 0) ? http.getString() : "";
  http.end();

  Serial.print("HTTP ");
  Serial.print(code);
  Serial.print(" in ");
  Serial.print(millis() - t0);
  Serial.println(" ms");
  Serial.println(body);

  if (code <= 0) {
    showError(HTTPClient::errorToString(code));   // server unreachable, wrong IP, firewall...
    return;
  }
  String status = statusOf(body);

  if (code == 200) {
    if (status == "noncompliant")      showNonCompliant();
    else if (status == "compliant")    showCompliant();
    else if (status == "retry")        showRetry();
    else if (status == "registered")   showRegistered();
    else                               showError("unexpected reply");
  } else if (code == 404) {
    showUnregistered();
  } else if (code == 409) {
    showBusy();
  } else if (code == 403) {
    showRefused();
  } else if (code == 401) {
    showError("wrong GATE_KEY (must match gate/.env)");
  } else {
    showError("server returned " + String(code));
  }
}

void setup() {
  Serial.begin(115200);
  delay(1500);
  Serial.println();
  Serial.println("Starting TapIn uniform gate");

  pinMode(GREEN_PIN, OUTPUT);
  pinMode(RED_PIN, OUTPUT);
  pinMode(BUZZER_PIN, OUTPUT);
  digitalWrite(GREEN_PIN, LOW);
  digitalWrite(RED_PIN, LOW);
  digitalWrite(BUZZER_PIN, LOW);

  SPI.begin(SCK_PIN, MISO_PIN, MOSI_PIN, SS_PIN);
  rfid.PCD_Init();
  delay(50);

  byte v = rfid.PCD_ReadRegister(MFRC522::VersionReg);
  Serial.print("RC522 version: 0x");
  Serial.println(v, HEX);

  connectWifi();
  Serial.println("Ready. Stand in front of the camera, then tap your ID...");
}

void loop() {
  if (!rfid.PICC_IsNewCardPresent()) return;
  if (!rfid.PICC_ReadCardSerial()) return;

  String uid = readUid();
  Serial.println();
  Serial.println("==================================");
  Serial.println("Card UID: " + uid);

  rfid.PICC_HaltA();
  rfid.PCD_StopCrypto1();

  sendTap(uid);

  Serial.println("==================================");
  delay(1500);   // avoid double reads of the same tap
}
