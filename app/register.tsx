import { useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  KeyboardAvoidingView,
  ScrollView,
  ActivityIndicator,
  TouchableWithoutFeedback,
  Keyboard,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Link, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import AppButton from '@/components/AppButton';
import ChipPicker from '@/components/ChipPicker';
import Header from '@/components/Header';
import PasswordInput from '@/components/PasswordInput';
import PasswordRequirements from '@/components/PasswordRequirements';
import TextField from '@/components/TextField';
import ErrorBanner from '@/components/ui/ErrorBanner';
import FadeIn from '@/components/ui/FadeIn';
import { COLORS } from '@/constants/colors';
import { signUp } from '@/lib/auth';
import { MAJOR_OPTIONS, needsMajor, programName, PROGRAM_OPTIONS } from '@/lib/programs';
import { PASSWORD_MAX_LENGTH, validateEmail, validatePassword } from '@/lib/validation';

type SignUpRole = 'student' | 'teacher';

export default function RegisterScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [role, setRole] = useState<SignUpRole>('student');
  const [program, setProgram] = useState<string | null>(null);
  const [major, setMajor] = useState<string | null>(null);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleRegister = async () => {
    setError(null);

    if (!fullName.trim() || !email.trim() || !password || !confirmPassword) {
      setError('All fields are required.');
      return;
    }

    const emailError = validateEmail(email);
    if (emailError) {
      setError(emailError);
      return;
    }

    const passwordError = validatePassword(password, { email, fullName });
    if (passwordError) {
      setError(passwordError);
      return;
    }

    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    if (role === 'student') {
      if (!program) {
        setError('Please choose your program.');
        return;
      }
      if (needsMajor(program) && !major) {
        setError('Please choose your major.');
        return;
      }
    }

    setLoading(true);

    try {
      const { data, error: authError } = await signUp(email.trim(), password, {
        full_name: fullName.trim(),
        role,
        program: role === 'student' ? program : null,
        major: role === 'student' && needsMajor(program) ? major : null,
      });

      if (authError) {
        setError(authError.message);
      } else if (data.session) {
        router.replace('/(tabs)');
      } else {
        setSuccess(true);
      }
    } catch (err) {
      setError('An unexpected error occurred. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <KeyboardAvoidingView
        style={styles.keyboardView}
        behavior="padding"
      >
        <TouchableWithoutFeedback onPress={Keyboard.dismiss}>
          <ScrollView
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.headerContainer}>
              <Header title="Smart QR & RFID Campus Attendance System" />
            </View>

            <FadeIn>
            <Text style={styles.title}>Create Account</Text>
            <Text style={styles.subtitle}>Register to start recording attendance</Text>

            {success ? (
              <View style={styles.successContainer}>
                <Ionicons name="mail-open-outline" size={44} color={COLORS.primary} />
                <Text style={styles.successTitle}>Check your email!</Text>
                <Text style={styles.successText}>
                  We sent a confirmation link to {email}. Click the link to verify your
                  account, then come back and sign in.
                </Text>
                <Link href="/login" style={styles.link}>
                  Back to Sign In
                </Link>
              </View>
            ) : (
              <View style={styles.form}>
                <TextField
                  label="Full Name"
                  icon="person-outline"
                  value={fullName}
                  onChangeText={setFullName}
                  placeholder="e.g. Juan Dela Cruz"
                  autoCapitalize="words"
                  editable={!loading}
                />

                <Text style={styles.label}>I am a</Text>
                <View style={styles.roleRow}>
                  {(['student', 'teacher'] as const).map((r) => (
                    <Pressable
                      key={r}
                      style={[styles.roleChip, role === r && styles.roleChipActive]}
                      onPress={() => setRole(r)}
                      disabled={loading}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: role === r }}
                    >
                      <Ionicons
                        name={r === 'student' ? 'school-outline' : 'easel-outline'}
                        size={20}
                        color={role === r ? COLORS.primary : COLORS.textSecondary}
                      />
                      <Text style={[styles.roleChipText, role === r && styles.roleChipTextActive]}>
                        {r === 'student' ? 'Student' : 'Teacher'}
                      </Text>
                    </Pressable>
                  ))}
                </View>

                {role === 'student' ? (
                  <>
                    <Text style={styles.label}>Program</Text>
                    <ChipPicker
                      options={PROGRAM_OPTIONS}
                      value={program}
                      onChange={(p) => {
                        setProgram(p);
                        if (!needsMajor(p)) setMajor(null);
                      }}
                      disabled={loading}
                    />
                    {program && <Text style={styles.hint}>{programName(program)}</Text>}

                    {needsMajor(program) && (
                      <>
                        <Text style={styles.label}>Major</Text>
                        <ChipPicker
                          options={MAJOR_OPTIONS}
                          value={major}
                          onChange={setMajor}
                          disabled={loading}
                        />
                      </>
                    )}
                    <Text style={styles.hint}>
                      Your program decides which events you can attend. Only an
                      administrator can change it later.
                    </Text>
                  </>
                ) : (
                  <Text style={styles.hint}>
                    Teacher accounts need an administrator&apos;s approval before you can
                    create events.
                  </Text>
                )}

                <TextField
                  label="Email"
                  icon="mail-outline"
                  value={email}
                  onChangeText={setEmail}
                  placeholder="your.email@school.edu"
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="email-address"
                  editable={!loading}
                />

                <Text style={styles.label}>Password</Text>
                <PasswordInput
                  value={password}
                  onChangeText={setPassword}
                  placeholder="Create a strong password"
                  maxLength={PASSWORD_MAX_LENGTH}
                  editable={!loading}
                />
                <PasswordRequirements password={password} context={{ email, fullName }} />

                <Text style={styles.label}>Confirm Password</Text>
                <PasswordInput
                  value={confirmPassword}
                  onChangeText={setConfirmPassword}
                  placeholder="Re-enter your password"
                  editable={!loading}
                />

                {error && <ErrorBanner message={error} />}

                <View style={styles.actions}></View>
                {loading ? (
                  <ActivityIndicator size="large" color={COLORS.primary} style={styles.loader} />
                ) : (
                  <AppButton
                    theme="primary"
                    title="Sign Up"
                    icon="person-add-outline"
                    onPress={handleRegister}
                  />
                )}
              </View>
            )}

            {!success && (
              <Link href="/login" style={styles.link}>
                Already have an account? Sign In
              </Link>
            )}
            </FadeIn>
          </ScrollView>
        </TouchableWithoutFeedback>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  keyboardView: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: 24,
    paddingBottom: 40,
  },
  headerContainer: {
    alignItems: 'center',
    marginTop: 20,
    marginBottom: 16,
  },
  title: {
    fontSize: 28,
    fontWeight: '700',
    color: COLORS.textPrimary,
    marginBottom: 4,
  },
  subtitle: {
    fontSize: 15,
    lineHeight: 21,
    color: COLORS.textSecondary,
    marginBottom: 32,
  },
  form: {
    marginBottom: 24,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.textPrimary,
    marginBottom: 6,
    marginTop: 10,
  },
  input: {
    backgroundColor: COLORS.card,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    color: COLORS.textPrimary,
  },
  hint: {
    fontSize: 13,
    color: COLORS.textSecondary,
    marginTop: 12,
  },
  roleRow: {
    flexDirection: 'row',
    gap: 10,
  },
  roleChip: {
    flex: 1,
    backgroundColor: COLORS.card,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  roleChipActive: {
    backgroundColor: COLORS.primary + '14',
    borderColor: COLORS.primary,
  },
  roleChipText: {
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
  roleChipTextActive: {
    fontWeight: '700',
    color: COLORS.primary,
  },
  error: {
    fontSize: 14,
    color: COLORS.danger,
    marginTop: 12,
    marginBottom: 4,
  },
    actions: {
    marginTop: 12,
  },
  loader: {
    marginVertical: 16,
  },
  link: {
    fontSize: 14,
    color: COLORS.primary,
    textAlign: 'center',
    fontWeight: '600',
  },
  successContainer: {
    alignItems: 'center',
    gap: 8,
    marginBottom: 24,
    padding: 20,
    backgroundColor: COLORS.card,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  successTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: COLORS.textPrimary,
    marginBottom: 8,
  },
  successText: {
    fontSize: 14,
    color: COLORS.textSecondary,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 16,
  },
});