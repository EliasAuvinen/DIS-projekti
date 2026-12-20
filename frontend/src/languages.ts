/** Display names for language codes, countries and avatars used in the UI. */
import type { Country } from './api/types';

export const LANGUAGE_NAMES: Record<string, string> = {
  fi: 'Suomi', sv: 'Svenska', en: 'English', no: 'Norsk', da: 'Dansk', is: 'Íslenska',
};
export const LANGUAGE_CODES = Object.keys(LANGUAGE_NAMES);

export const COUNTRY_NAMES: Record<Country, string> = {
  FI: 'Finland', SE: 'Sweden', NO: 'Norway', DK: 'Denmark', IS: 'Iceland',
};
export const COUNTRIES = Object.keys(COUNTRY_NAMES) as Country[];

export const AVATARS = ['avatar-1', 'avatar-2', 'avatar-3', 'avatar-4', 'avatar-5', 'avatar-6'] as const;
