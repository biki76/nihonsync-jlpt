# NihonSync Privacy, DPDP Compliance & 72-Hour Breach Policy

**Effective Date:** December 13, 2026  
**Grievance & Security Contact:** Biki Akram (via in-app Profile links or GitHub `@biki76`)

## 1. Data We Collect & Purpose
- **Account Data:** Email address and encrypted authentication tokens (stored in iOS Keychain / Android Keystore via `expo-secure-store`, never plain `AsyncStorage` or `localStorage`).
- **Study Progress:** JLPT mock exam attempts, section scores, language preference, and Furigana settings stored in Supabase with Row Level Security (RLS).
- **No Unconsented Tracking:** Rewarded ads and ad-related identifiers only load after explicit user consent.

## 2. Age Gate (DPDP Act Compliance)
- Users must confirm they are **18 years or older** (or have verified parental/guardian consent) before creating an account.

## 3. User Rights
- You may withdraw ad consent at any time in **Settings -> Privacy & Security**, export/review your attempt history, or request account and data deletion.

## 4. 72-Hour Data Breach Notification Protocol
1. **Detection & Containment (0–6h):** Revoke compromised credentials, rotate keys, and isolate affected services.
2. **Impact Assessment (6–24h):** Audit RLS logs, auth events, and affected user records.
3. **Notification (Within 72 Hours):** Notify affected users via email/in-app notice and report eligible incidents to CERT-In / the Data Protection Board of India with scope, impact, and remediation steps.
