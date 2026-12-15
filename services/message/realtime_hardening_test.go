package main

import (
    "strings"
    "testing"
)

func TestValidMessageBody(t *testing.T) {
    if err := validMessageBody("hello"); err != nil { t.Fatal(err) }
    if validMessageBody("   ") == nil { t.Fatal("expected empty body rejection") }
    if validMessageBody(string(make([]byte, messageMaxBytes+1))) == nil { t.Fatal("expected oversized body rejection") }
}

func TestValidDeviceID(t *testing.T) {
    valid := []string{"12345678", "device-1234_abcd", "aBcD0123456789"}
    for _, id := range valid {
        if !validDeviceID(id) { t.Fatalf("expected valid device ID %q", id) }
    }
    invalid := []string{"", "short", "device id with spaces", "device/segment", strings.Repeat("a", 129)}
    for _, id := range invalid {
        if validDeviceID(id) { t.Fatalf("expected invalid device ID %q", id) }
    }
}
