package crypto

import (
	"bytes"
	"testing"
)

func TestEncryptDecryptRoundtrip(t *testing.T) {
	key := []byte("bytecode-c2-project-secret-key!!")
	plaintext := []byte(`{"hostname":"workstation-01","os":"windows"}`)

	ciphertext, err := Encrypt(plaintext, key)
	if err != nil {
		t.Fatalf("Encrypt failed: %v", err)
	}
	if bytes.Equal(ciphertext, plaintext) {
		t.Fatal("ciphertext should differ from plaintext")
	}

	decrypted, err := Decrypt(ciphertext, key)
	if err != nil {
		t.Fatalf("Decrypt failed: %v", err)
	}
	if !bytes.Equal(decrypted, plaintext) {
		t.Fatalf("got %q, want %q", decrypted, plaintext)
	}
}

func TestDecryptRejectsWrongKeyAndShortInput(t *testing.T) {
	key := []byte("bytecode-c2-project-secret-key!!")
	wrongKey := []byte("wrong-c2-project-secret-key!!!!!")

	ciphertext, err := Encrypt([]byte("secret"), key)
	if err != nil {
		t.Fatalf("Encrypt failed: %v", err)
	}

	if _, err := Decrypt(ciphertext, wrongKey); err == nil {
		t.Fatal("expected error when decrypting with wrong key")
	}
	if _, err := Decrypt([]byte("short"), key); err == nil {
		t.Fatal("expected error when ciphertext is too short")
	}
}
