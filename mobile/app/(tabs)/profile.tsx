import React from 'react';
import {
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ExternalLink, Sparkles, User } from 'lucide-react-native';
import { useAuth } from '@/context/AuthContext';
import { usePreferences } from '@/context/PreferencesContext';
import { SpringPressable, StaggeredEntrance } from '@/components/MotionPrimitives';
import { NihonSyncMark } from '@/components/NihonSyncMark';
import {
  FacebookIcon,
  GitHubIcon,
  InstagramIcon,
  TelegramIcon,
  WhatsAppIcon,
  XSocialIcon,
} from '@/components/SocialIcons';
import { RADII } from '@/theme/tokens';
import { TYPE } from '@/theme/typography';

export default function ProfileScreen() {
  const router = useRouter();
  const { user, hasActivePro, signOut } = useAuth();
  const { colors, themeMode } = usePreferences();

  const openLink = (url: string) => {
    void Linking.openURL(url).catch(() => {});
  };

  const creatorLinks = [
    {
      label: 'Instagram',
      handle: '@bikiakram7',
      url: 'https://instagram.com/bikiakram7',
      bg: 'rgba(228, 64, 95, 0.13)',
      icon: <InstagramIcon size={18} color="#E4405F" />,
    },
    {
      label: 'Telegram',
      handle: '@Biki7612',
      url: 'https://t.me/Biki7612',
      bg: 'rgba(34, 158, 217, 0.13)',
      icon: <TelegramIcon size={18} color="#229ED9" />,
    },
    {
      label: 'Facebook',
      handle: '@biki76',
      url: 'https://facebook.com/biki76',
      bg: 'rgba(24, 119, 242, 0.13)',
      icon: <FacebookIcon size={18} color="#1877F2" />,
    },
    {
      label: 'WhatsApp',
      handle: '@biki7204',
      url: 'https://wa.me/biki7204',
      bg: 'rgba(37, 211, 102, 0.14)',
      icon: <WhatsAppIcon size={18} color="#25D366" />,
    },
    {
      label: 'GitHub',
      handle: '@biki76',
      url: 'https://github.com/biki76',
      bg: themeMode === 'dark' ? 'rgba(250, 248, 244, 0.12)' : 'rgba(15, 23, 42, 0.08)',
      icon: <GitHubIcon size={18} color={colors.inkPrimary} />,
    },
    {
      label: 'X (Twitter)',
      handle: '@VickyAkram7',
      url: 'https://x.com/VickyAkram7',
      bg: themeMode === 'dark' ? 'rgba(250, 248, 244, 0.12)' : 'rgba(15, 23, 42, 0.08)',
      icon: <XSocialIcon size={16} color={colors.inkPrimary} />,
    },
  ];

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.canvas }]} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.headerRow}>
          <View>
            <Text style={[TYPE.overline, { color: colors.brand }]}>ACCOUNT</Text>
            <Text style={[TYPE.display, { color: colors.inkPrimary, marginTop: 2 }]}>
              Profile
            </Text>
          </View>
          <NihonSyncMark size={28} variant={themeMode === 'dark' ? 'dark' : 'light'} />
        </View>

        <StaggeredEntrance index={0}>
          <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={styles.profileRow}>
              <View style={[styles.avatar, { backgroundColor: colors.brandSoft }]}>
                <User size={26} color={colors.brand} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[TYPE.title, { color: colors.inkPrimary, fontSize: 17 }]} numberOfLines={1}>
                  {user?.email ?? 'Guest Learner'}
                </Text>
                <View style={styles.planRow}>
                  <View
                    style={[
                      styles.planPill,
                      { backgroundColor: hasActivePro ? colors.proSoft : colors.surfaceSubtle },
                    ]}
                  >
                    <Text
                      style={[
                        styles.planPillText,
                        { color: hasActivePro ? colors.pro : colors.inkSecondary },
                      ]}
                    >
                      {hasActivePro ? 'PRO MEMBER' : 'FREE PLAN'}
                    </Text>
                  </View>
                </View>
              </View>
            </View>

            <View style={styles.actionRow}>
              {!hasActivePro && (
                <SpringPressable
                  cadence="frequent"
                  onPress={() => router.push('/pro' as never)}
                  style={[styles.primaryBtn, { backgroundColor: colors.brand }]}
                >
                  <Sparkles size={16} color="#FFFFFF" />
                  <Text style={styles.primaryBtnText}>Upgrade to Pro</Text>
                </SpringPressable>
              )}
              <SpringPressable
                cadence="frequent"
                onPress={() => (user ? void signOut() : router.push('/auth' as never))}
                style={[
                  styles.secondaryBtn,
                  { backgroundColor: colors.surfaceSubtle, borderColor: colors.border },
                ]}
              >
                <Text style={[styles.secondaryBtnText, { color: colors.inkPrimary }]}>
                  {user ? 'Sign Out' : 'Sign In'}
                </Text>
              </SpringPressable>
            </View>
          </View>
        </StaggeredEntrance>

        <StaggeredEntrance index={1} style={styles.bottomSection}>
          <Text style={[TYPE.overline, { color: colors.inkMuted, paddingHorizontal: 4 }]}>
            CONNECT WITH THE DEVELOPER
          </Text>
          <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border, gap: 4 }]}>
            {creatorLinks.map((item, idx) => (
              <React.Fragment key={item.label}>
                <Pressable onPress={() => openLink(item.url)} style={styles.socialRow}>
                  <View style={[styles.socialBadge, { backgroundColor: item.bg }]}>
                    {item.icon}
                  </View>
                  <Text style={[TYPE.bodyStrong, { color: colors.inkPrimary, flex: 1 }]}>
                    {item.label}
                  </Text>
                  <Text style={[TYPE.bodyStrong, { color: colors.brand }]}>
                    {item.handle}
                  </Text>
                  <ExternalLink size={15} color={colors.inkMuted} />
                </Pressable>
                {idx < creatorLinks.length - 1 && (
                  <View style={[styles.divider, { backgroundColor: colors.border }]} />
                )}
              </React.Fragment>
            ))}
          </View>

          <Text style={[TYPE.caption, styles.devNote, { color: colors.inkMuted }]}>
            Built with care for JLPT learners worldwide. Reach out anytime for feedback, bug reports, or new mock-set requests.
          </Text>
        </StaggeredEntrance>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: {
    flexGrow: 1,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 124,
    gap: 20,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  card: {
    borderRadius: RADII.card,
    borderWidth: 1,
    padding: 18,
  },
  profileRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  avatar: {
    width: 54,
    height: 54,
    borderRadius: 27,
    alignItems: 'center',
    justifyContent: 'center',
  },
  planRow: { flexDirection: 'row', marginTop: 6 },
  planPill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  planPillText: { fontSize: 11, fontWeight: '800', letterSpacing: 0.7 },
  actionRow: { flexDirection: 'row', gap: 10, marginTop: 16 },
  primaryBtn: {
    flex: 1,
    height: 46,
    borderRadius: RADII.button,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  primaryBtnText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  secondaryBtn: {
    flex: 1,
    height: 46,
    borderRadius: RADII.button,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: { fontSize: 14, fontWeight: '700' },
  bottomSection: { marginTop: 'auto', gap: 10 },
  divider: { height: 1, width: '100%' },
  socialRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 11,
    gap: 12,
  },
  socialBadge: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  devNote: {
    textAlign: 'center',
    lineHeight: 19,
    paddingHorizontal: 12,
    marginTop: 4,
  },
});
