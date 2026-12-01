# Android release identity (public files only)

This directory holds **public** Android release metadata only — never keystores, passwords, or service account JSON keys.

- `identity.txt`: public package ID and (once the owner creates the upload key with `swift -suppress-warnings tools/android-key.swift make --login`) the `upload-cert-sha256` fingerprint.
- `upload_certificate.pem` (created on `make --login`): the public X.509 certificate of the `mythseal-android-upload` key stored in the owner's macOS login Keychain.

The private upload key never enters Git, GitHub Secrets, or any CI runner. See [`docs/ANDROID-RELEASE.md`](../../docs/ANDROID-RELEASE.md).
