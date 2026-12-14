import { Fragment, useState, type ReactNode, type Ref } from 'react';
import { Feather } from '@expo/vector-icons';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, TextInput, View, type PressableProps, type TextInputProps } from 'react-native';
import { colors, radius } from '../lib/theme';
import { GLOW, LIFT } from '../lib/palette';
import { errorMessage } from '../lib/connection';
import { useSession } from '../lib/session';
import { textEntryDefaults } from '../lib/textEntry';
import { useTvFocus } from './useTvFocus';

/**
 * A Pressable that shows where the focus is: on Android TV / Google TV the remote's arrows move the
 * focus from one to the next and OK presses it. On a phone the focus never lands on it. With children
 * as a function it draws no ring of its own: the children show the focus (a poster with its title
 * under it rings only the poster, see `FocusRing`).
 */
export function FocusPressable({
  style,
  onFocus,
  onBlur,
  ref,
  children,
  ...props
}: Omit<PressableProps, 'children'> & { ref?: Ref<View>; children?: ReactNode | ((focused: boolean) => ReactNode) }) {
  const [focused, setFocused] = useState(false);
  const tvFocus = useTvFocus();
  return (
    <Pressable
      ref={ref}
      hasTVPreferredFocus={tvFocus.preferred}
      {...props}
      onFocus={(e) => {
        setFocused(true);
        tvFocus.remember();
        onFocus?.(e);
      }}
      onBlur={(e) => {
        setFocused(false);
        onBlur?.(e);
      }}
      style={(state) => [typeof style === 'function' ? style(state) : style, focused && typeof children !== 'function' && styles.focused]}
    >
      {typeof children === 'function' ? children(focused) : children}
    </Pressable>
  );
}

/** The focus ring over artwork, following its rounded corners (lay it over the artwork, not the card). */
export function FocusRing({ focused, radius: r = radius.md }: { focused: boolean; radius?: number }) {
  if (!focused) return null;
  return <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: r, borderWidth: 3, borderColor: colors.accent }} />;
}

/**
 * On a TV: artwork that rises a little with a purple glow under it while it has the focus (posters,
 * cards, episodes, cast). Put the artwork inside; it keeps its own rounded corners. On a phone it is a plain View.
 */
export function Lift({ focused, radius: r = radius.md, scale = 1, style, children }: { focused: boolean; radius?: number; scale?: number; style?: object; children: ReactNode }) {
  const on = focused && Platform.isTV;
  return <View style={[{ borderRadius: r }, style, on && { boxShadow: GLOW.focus, transform: [{ translateY: LIFT }, { scale }] }]}>{children}</View>;
}

export function Button({ label, onPress, busy, disabled, variant = 'primary' }: { label: string; onPress: () => void; busy?: boolean; disabled?: boolean; variant?: 'primary' | 'ghost' }) {
  const off = disabled || busy;
  return (
    <FocusPressable
      accessibilityRole="button"
      accessibilityState={{ disabled: Boolean(off), busy: Boolean(busy) }}
      onPress={off ? undefined : onPress}
      style={({ pressed }) => [styles.button, variant === 'primary' ? buttonLook.filled : buttonLook.outlined, (pressed || off) && { opacity: off ? 0.5 : 0.8 }]}
    >
      {busy ? <ActivityIndicator color={variant === 'primary' ? colors.buttonInk : OUTLINE_INK} /> : <Text style={[styles.buttonText, { color: variant === 'primary' ? colors.buttonInk : OUTLINE_INK }]}>{label}</Text>}
    </FocusPressable>
  );
}

export function Field({ label, ref, ...props }: TextInputProps & { label: string; ref?: Ref<TextInput> }) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.label}>{label}</Text>
      <TextInput ref={ref} placeholderTextColor={colors.faint} style={styles.input} accessibilityLabel={label} {...textEntryDefaults(props.secureTextEntry)} {...props} />
    </View>
  );
}

export function Loading() {
  const { t } = useSession();
  return (
    <View style={styles.center} accessibilityLabel={t('common.loading')}>
      <ActivityIndicator color={colors.accent} size="large" />
    </View>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const { t } = useSession();
  const message = errorMessage(error, t);
  return (
    <View style={[styles.center, { gap: 16, padding: 24 }]}>
      <Text style={[styles.body, { textAlign: 'center' }]}>{message}</Text>
      {onRetry && <Button label={t('common.retry')} onPress={onRetry} variant="ghost" />}
    </View>
  );
}

/** The colour of a rating star, the same as the website (`--color-amber`). */
export const STAR_COLOR = '#f2c46d';

/** A part of a fact line: text, or a rating that shows as a star icon with the number. */
export type FactPart = string | number | null | undefined | false | { rating: number };

/**
 * Facts in one line (inside a `Text`), separated by `sep`. A rating becomes a star icon and the number:
 * never an emoji or a text symbol for an icon, those look different on every device.
 */
export function FactParts({ parts, sep = ' · ', size = 13 }: { parts: FactPart[]; sep?: string; size?: number }) {
  const shown = parts.filter((p) => p !== null && p !== undefined && p !== false && (typeof p === 'object' || String(p).trim() !== ''));
  return (
    <>
      {shown.map((p, i) => (
        <Fragment key={i}>
          {i > 0 ? sep : ''}
          {typeof p === 'object' && p !== null ? (
            <>
              <Feather name="star" size={size} color={STAR_COLOR} />
              {` ${p.rating.toFixed(1)}`}
            </>
          ) : (
            String(p)
          )}
        </Fragment>
      ))}
    </>
  );
}

export function Heading({ children }: { children: ReactNode }) {
  return <Text style={styles.heading}>{children}</Text>;
}

export function ProgressLine({ fraction }: { fraction: number }) {
  if (fraction <= 0) return null;
  return (
    <View style={styles.progressTrack}>
      <View style={[styles.progressFill, { width: `${Math.round(fraction * 100)}%` }]} />
    </View>
  );
}

/** A row of posters: on a TV with room above and below for the chosen one, which rises with its glow. */
export const shelfPadding = Platform.isTV ? { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 28, gap: 12 } : { paddingHorizontal: 16, gap: 12 };

/** Text on an outlined button. */
export const OUTLINE_INK = '#ddd3ff';

/**
 * Buttons, as in the owner's design (phone, TV and website alike): filled ones grey-purple with a
 * small glow, the others outlined in purple; rounded corners instead of pills.
 */
export const buttonLook = StyleSheet.create({
  filled: { borderRadius: radius.md, backgroundColor: colors.button, boxShadow: GLOW.button },
  outlined: { borderRadius: radius.md, backgroundColor: 'rgba(38,36,47,0.4)', borderWidth: 2, borderColor: colors.outline },
});

export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg },
  button: { height: 48, paddingHorizontal: 24, alignItems: 'center', justifyContent: 'center' },
  buttonText: { fontSize: 16, fontWeight: '600' },
  label: { color: colors.muted, fontSize: 14 },
  input: { height: 48, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface, color: colors.ink, paddingHorizontal: 14, fontSize: 16 },
  title: { color: colors.ink, fontSize: 26, fontWeight: '700' },
  heading: { color: colors.ink, fontSize: 20, fontWeight: '700', paddingHorizontal: 16, marginBottom: 10 },
  body: { color: colors.ink, fontSize: 16, lineHeight: 23 },
  muted: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  error: { color: colors.danger, fontSize: 14, lineHeight: 20 },
  progressTrack: { height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.2)', overflow: 'hidden' },
  progressFill: { height: 3, backgroundColor: colors.accent },
  // On a TV the ring is drawn inside the item: outside it, a list that clips its children (a scroll
  // view, a dialog) cut off its sides, leaving two loose lines above and below.
  /** On the TV a text link gets room around it, so the focus ring (drawn inside) does not cross the text. */
  tvLink: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: radius.sm },
  // White on the TV: many buttons are filled with the accent colour, and a ring in that colour vanished on them.
  focused: { outlineWidth: 3, outlineColor: Platform.isTV ? colors.ink : colors.accent, outlineOffset: Platform.isTV ? -3 : 3, outlineStyle: 'solid' },
});
