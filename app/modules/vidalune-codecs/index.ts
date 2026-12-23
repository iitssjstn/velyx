import { requireOptionalNativeModule } from 'expo';

export interface Decoders {
  videoCodecs: string[];
  tenBitCodecs: string[];
  audioCodecs: string[];
  /** Surround formats the TV or soundbar behind the device takes untouched, with the most channels it takes. */
  passthrough?: Record<string, number>;
  hdr: boolean;
}

const Native = requireOptionalNativeModule<{ decoders(): Decoders }>('VidaluneCodecs');

/** What this device decodes (Android's decoder list) and passes on to the TV, or null where the module is not available. */
export function deviceDecoders(): Decoders | null {
  try {
    return Native?.decoders() ?? null;
  } catch {
    return null;
  }
}
