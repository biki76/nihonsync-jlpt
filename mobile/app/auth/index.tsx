import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CheckCircle2, Circle, Eye, EyeOff, Lock, Mail, ShieldCheck } from 'lucide-react-native';
import { useAuth } from '@/context/AuthContext';
import { usePreferences } from '@/context/PreferencesContext';
import { RADII } from '@/theme/tokens';
import { getSafeErrorMessage } from '@/utils/safeError';

export default function AuthScreen() {
  const router = useRouter();
  const { session, signIn, signInWithOAuth, signUp, signOut, mfaRequired, verifyMfaLogin } = useAuth();
  const { colors } = usePreferences();
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [oauthProvider, setOauthProvider] = useState<'google' | 'facebook' | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  useEffect(() => {
    if (session && !mfaRequired) {
      router.replace('/(tabs)' as never);
    }
  }, [session, mfaRequired, router]);

  const handleSubmit = async () => {
    setErrorMsg(null);
    setInfoMsg(null);

    if (mfaRequired) {
      if (totpCode.trim().length < 6) {
        setErrorMsg('Enter the 6-digit code from your authenticator app.');
        return;
      }
      setBusy(true);
      try {
        await verifyMfaLogin(totpCode);
        router.replace('/(tabs)' as never);
      } catch (err) {
        setErrorMsg(getSafeErrorMessage(err, 'Invalid or expired 6-digit code.'));
      } finally {
        setBusy(false);
      }
      return;
    }

    if (!email.includes('@') || password.length < 6) {
      setErrorMsg('Enter a valid email address and a password of at least 6 characters.');
      return;
    }

    if (mode === 'signup' && !ageConfirmed) {
      setErrorMsg('Please confirm you are 18+ (or have parental consent) under DPDP rules.');
      return;
    }

    setBusy(true);
    try {
      if (mode === 'signin') {
        const res = await signIn(email, password);
        if (res.mfaRequired) {
          setInfoMsg('Enter the 6-digit code from your authenticator app to finish signing in.');
        } else {
          router.replace('/(tabs)' as never);
        }
      } else {
        const res = await signUp(email, password);
        if (res.needsEmailConfirm) {
          setInfoMsg('Account created. Confirm your email from your inbox, then sign in.');
          setMode('signin');
        } else {
          router.replace('/(tabs)' as never);
        }
      }
    } catch (err) {
      setErrorMsg(getSafeErrorMessage(err, 'Unable to sign in. Check your details.'));
    } finally {
      setBusy(false);
    }
  };

  const handleOAuth = async (provider: 'google' | 'facebook') => {
    if (busy) return;
    setErrorMsg(null);
    setInfoMsg(null);
    setBusy(true);
    setOauthProvider(provider);
    try {
      const res = await signInWithOAuth(provider);
      if (res.mfaRequired) {
        setInfoMsg('Enter the 6-digit code from your authenticator app to finish signing in.');
      } else {
        router.replace('/(tabs)' as never);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg !== 'Sign-in was cancelled.') {
        setErrorMsg(getSafeErrorMessage(err, `Unable to continue with ${provider}.`));
      }
    } finally {
      setBusy(false);
      setOauthProvider(null);
    }
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.canvas }]}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <View style={styles.brandBlock}>
            <View style={[styles.logoPill, { backgroundColor: colors.brandSoft }]}>
              <Text style={[styles.logoText, { color: colors.brand }]}>日本語 · JLPT N5–N1</Text>
            </View>
            <Text style={[styles.title, { color: colors.inkPrimary }]}>NihonSync</Text>
            <Text style={[styles.sub, { color: colors.inkSecondary }]}>
              Timed JLPT mock exams with synced progress and 8-language explanations.
            </Text>
          </View>

          <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            {mfaRequired ? (
              <>
                <View style={styles.mfaHeader}>
                  <ShieldCheck size={20} color={colors.brand} />
                  <Text style={[styles.label, { color: colors.inkPrimary, fontSize: 16 }]}>
                    Two-Factor Verification
                  </Text>
                </View>
                <View style={styles.fieldGroup}>
                  <Text style={[styles.label, { color: colors.inkSecondary }]}>
                    6-Digit Authenticator Code
                  </Text>
                  <View
                    style={[
                      styles.inputWrap,
                      { backgroundColor: colors.surfaceSubtle, borderColor: colors.border },
                    ]}
                  >
                    <Lock size={18} color={colors.inkMuted} />
                    <TextInput
                      value={totpCode}
                      onChangeText={setTotpCode}
                      placeholder="123456"
                      placeholderTextColor={colors.inkMuted}
                      keyboardType="number-pad"
                      maxLength={6}
                      style={[styles.input, { color: colors.inkPrimary, letterSpacing: 4 }]}
                    />
                  </View>
                </View>
                <Pressable onPress={() => void signOut()} style={styles.cancelMfaBtn}>
                  <Text style={[styles.consentText, { color: colors.inkMuted }]}>
                    Use a different account
                  </Text>
                </Pressable>
              </>
            ) : (
              <>
                <View style={[styles.modeBar, { backgroundColor: colors.surfaceSubtle }]}>
                  {(['signin', 'signup'] as const).map((m) => {
                    const active = mode === m;
                    return (
                      <Pressable
                        key={m}
                        onPress={() => {
                          setMode(m);
                          setErrorMsg(null);
                        }}
                        accessibilityRole="tab"
                        accessibilityState={{ selected: active }}
                        style={[styles.modeBtn, active && { backgroundColor: colors.brand }]}
                      >
                        <Text
                          style={[
                            styles.modeLabel,
                            { color: active ? '#FFFFFF' : colors.inkSecondary },
                          ]}
                        >
                          {m === 'signin' ? 'Sign In' : 'Create Account'}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                <View style={styles.fieldGroup}>
                  <Text style={[styles.label, { color: colors.inkSecondary }]}>Email</Text>
                  <View
                    style={[
                      styles.inputWrap,
                      { backgroundColor: colors.surfaceSubtle, borderColor: colors.border },
                    ]}
                  >
                    <Mail size={18} color={colors.inkMuted} />
                    <TextInput
                      value={email}
                      onChangeText={setEmail}
                      placeholder="student@example.com"
                      placeholderTextColor={colors.inkMuted}
                      autoCapitalize="none"
                      keyboardType="email-address"
                      autoComplete="email"
                      textContentType="emailAddress"
                      style={[styles.input, { color: colors.inkPrimary }]}
                    />
                  </View>
                </View>

                <View style={styles.fieldGroup}>
                  <Text style={[styles.label, { color: colors.inkSecondary }]}>Password</Text>
                  <View
                    style={[
                      styles.inputWrap,
                      { backgroundColor: colors.surfaceSubtle, borderColor: colors.border },
                    ]}
                  >
                    <Lock size={18} color={colors.inkMuted} />
                    <TextInput
                      value={password}
                      onChangeText={setPassword}
                      placeholder="At least 6 characters"
                      placeholderTextColor={colors.inkMuted}
                      secureTextEntry={!showPassword}
                      autoComplete={mode === 'signin' ? 'password' : 'new-password'}
                      textContentType={mode === 'signin' ? 'password' : 'newPassword'}
                      style={[styles.input, { color: colors.inkPrimary }]}
                    />
                    <Pressable
                      onPress={() => setShowPassword((prev) => !prev)}
                      accessibilityRole="button"
                      accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
                      style={styles.eyeBtn}
                    >
                      {showPassword ? (
                        <EyeOff size={18} color={colors.inkMuted} />
                      ) : (
                        <Eye size={18} color={colors.inkMuted} />
                      )}
                    </Pressable>
                  </View>
                </View>

                {mode === 'signup' ? (
                  <Pressable
                    onPress={() => setAgeConfirmed((prev) => !prev)}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: ageConfirmed }}
                    style={styles.consentRow}
                  >
                    {ageConfirmed ? (
                      <CheckCircle2 size={20} color={colors.brand} />
                    ) : (
                      <Circle size={20} color={colors.inkMuted} />
                    )}
                    <Text style={[styles.consentText, { color: colors.inkSecondary }]}>
                      I confirm I am 18+ (or have parental consent) and accept the DPDP Privacy & Breach Policy.
                    </Text>
                  </Pressable>
                ) : null}
              </>
            )}

            {errorMsg ? (
              <View style={[styles.alertBox, { backgroundColor: colors.dangerSoft }]}>
                <Text style={[styles.alertText, { color: colors.danger }]}>{errorMsg}</Text>
              </View>
            ) : null}

            {infoMsg ? (
              <View style={[styles.alertBox, { backgroundColor: colors.successSoft }]}>
                <Text style={[styles.alertText, { color: colors.success }]}>{infoMsg}</Text>
              </View>
            ) : null}

            <Pressable
              disabled={busy}
              onPress={handleSubmit}
              accessibilityRole="button"
              style={[styles.submitBtn, { backgroundColor: colors.brand, opacity: busy ? 0.75 : 1 }]}
            >
              {busy && !oauthProvider ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.submitText}>
                  {mfaRequired
                    ? 'Verify & Sign In'
                    : mode === 'signin'
                      ? 'Sign In'
                      : 'Create Free Account'}
                </Text>
              )}
            </Pressable>

            {!mfaRequired ? (
              <>
                <View style={styles.dividerRow}>
                  <View style={[styles.dividerLine, { backgroundColor: colors.border }]} />
                  <Text style={[styles.dividerText, { color: colors.inkMuted }]}>or continue with</Text>
                  <View style={[styles.dividerLine, { backgroundColor: colors.border }]} />
                </View>

                <View style={styles.oauthGroup}>
                  <Pressable
                    disabled={busy}
                    onPress={() => void handleOAuth('google')}
                    accessibilityRole="button"
                    accessibilityLabel="Continue with Google"
                    style={[
                      styles.oauthBtn,
                      {
                        backgroundColor: colors.surfaceSubtle,
                        borderColor: colors.border,
                        opacity: busy ? 0.65 : 1,
                      },
                    ]}
                  >
                    {oauthProvider === 'google' ? (
                      <ActivityIndicator color={colors.inkPrimary} />
                    ) : (
                      <>
                        <View style={[styles.oauthBadge, { backgroundColor: '#FFFFFF', borderColor: colors.border, borderWidth: 1 }]}>
                          <Text style={[styles.oauthBadgeText, { color: '#4285F4' }]}>G</Text>
                        </View>
                        <Text style={[styles.oauthText, { color: colors.inkPrimary }]}>
                          Continue with Google
                        </Text>
                      </>
                    )}
                  </Pressable>
                </View>
              </>
            ) : null}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  flex: { flex: 1 },
  scroll: { flexGrow: 1, justifyContent: 'center', padding: 24, gap: 24 },
  brandBlock: { alignItems: 'center', gap: 8 },
  logoPill: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: RADII.pill },
  logoText: { fontSize: 12, fontWeight: '800', letterSpacing: 0.6 },
  title: { fontSize: 32, fontWeight: '800', letterSpacing: -0.6 },
  sub: { fontSize: 15, textAlign: 'center', maxWidth: 300, lineHeight: 22 },
  card: {
    padding: 24,
    borderRadius: 24,
    borderWidth: 1,
    gap: 16,
    shadowColor: '#0F172A',
    shadowOpacity: 0.06,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 4,
  },
  mfaHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cancelMfaBtn: { alignSelf: 'flex-start', paddingVertical: 4 },
  modeBar: { flexDirection: 'row', padding: 4, borderRadius: RADII.pill, gap: 4 },
  modeBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: RADII.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modeLabel: { fontSize: 14, fontWeight: '700' },
  fieldGroup: { gap: 8 },
  label: { fontSize: 14, fontWeight: '700' },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    minHeight: 52,
    borderRadius: RADII.md,
    borderWidth: 1,
  },
  input: { flex: 1, fontSize: 17 },
  eyeBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  consentRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  consentText: { flex: 1, fontSize: 13, lineHeight: 19, fontWeight: '500' },
  alertBox: { padding: 12, borderRadius: RADII.sm },
  alertText: { fontSize: 14, fontWeight: '600', lineHeight: 20 },
  submitBtn: {
    minHeight: 52,
    borderRadius: RADII.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitText: { color: '#FFFFFF', fontSize: 17, fontWeight: '700' },
  dividerRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginVertical: 4 },
  dividerLine: { flex: 1, height: 1 },
  dividerText: { fontSize: 12, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.6 },
  oauthGroup: { gap: 10 },
  oauthBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    minHeight: 50,
    borderRadius: RADII.md,
    borderWidth: 1,
    paddingHorizontal: 16,
  },
  oauthBadge: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  oauthBadgeText: { fontSize: 15, fontWeight: '800' },
  oauthText: { fontSize: 15, fontWeight: '700' },
});
