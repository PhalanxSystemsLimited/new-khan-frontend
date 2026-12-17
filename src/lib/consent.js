/**
 * Cookie consent: what the visitor allowed, kept in this browser (localStorage "nk_cookie_consent").
 *
 * Strictly necessary storage (sign-in, the booking in progress, the language the visitor picked) always works and
 * needs no consent. The three optional categories start OFF and only turn on when the visitor says so. Nothing
 * optional runs before that: scripts are added by ConsentScripts (trackers.js) only for allowed categories.
 *
 * The saved choice records each category, when it was made and the policy version. It runs out after
 * CONSENT_MONTHS, and a new POLICY_VERSION asks everyone again. A browser sending Global Privacy Control or
 * Do Not Track is treated as "reject all" until the visitor opts in themselves in Cookie settings.
 *
 * @typedef {"functional" | "analytics" | "marketing"} Category
 * @typedef {{ functional: boolean, analytics: boolean, marketing: boolean }} Categories
 * @typedef {{ v: string, at: string, expires: string, categories: Categories }} Choice
 */
import { useSyncExternalStore } from "react";
import { removeTrackers } from "./trackers";

const KEY = "nk_cookie_consent";
/** Change this when the cookie list in the Privacy policy changes: everyone is asked again. */
export const POLICY_VERSION = "2026-12";
const CONSENT_MONTHS = 12;
export const CATEGORIES = /** @type {Category[]} */ (["functional", "analytics", "marketing"]);
const NONE = /** @type {Categories} */ ({ functional: false, analytics: false, marketing: false });

/** @returns {Choice | null} the saved choice, if it is still valid */
function readChoice() {
  try {
    const c = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (!c || c.v !== POLICY_VERSION || !c.categories || Date.parse(c.expires) <= Date.now()) return null;
    return { ...c, categories: { ...NONE, ...pick(c.categories) } };
  } catch {
    return null;
  }
}
const pick = (o) => Object.fromEntries(CATEGORIES.map((k) => [k, o?.[k] === true]));

/** Global Privacy Control or Do Not Track is switched on in this browser. */
export function privacySignal() {
  if (typeof navigator === "undefined") return false;
  return navigator.globalPrivacyControl === true || navigator.doNotTrack === "1" || (typeof window !== "undefined" && window.doNotTrack === "1");
}

let state = { choice: null, modalOpen: false, ready: false };
const listeners = new Set();
const emit = () => listeners.forEach((l) => l());
function load() {
  if (!state.ready && typeof window !== "undefined") state = { ...state, choice: readChoice(), ready: true };
}
const subscribe = (l) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const SERVER = { choice: null, modalOpen: false, ready: false };

/** What optional storage is allowed right now (all false until the visitor chooses). @returns {Categories} */
export function consentState() {
  load();
  return state.choice ? state.choice.categories : NONE;
}
/** The visitor has made a choice that is still valid. */
export function hasConsented() {
  load();
  return Boolean(state.choice);
}

/** Saves a choice. Turning a category OFF that was on removes its scripts and cookies and reloads the page. */
export function savePreferences(prefs) {
  load();
  const before = consentState();
  const categories = { ...NONE, ...pick(prefs) };
  const now = new Date();
  const expires = new Date(now);
  expires.setMonth(expires.getMonth() + CONSENT_MONTHS);
  const choice = { v: POLICY_VERSION, at: now.toISOString(), expires: expires.toISOString(), categories };
  try {
    localStorage.setItem(KEY, JSON.stringify(choice));
  } catch {
    // storage blocked: the choice holds for this visit only
  }
  state = { ...state, choice, modalOpen: false };
  emit();
  const withdrawn = CATEGORIES.filter((k) => before[k] && !categories[k]);
  if (withdrawn.length) {
    // A tracker that has started cannot be stopped from outside: remove what it left and start the page again.
    removeTrackers(withdrawn);
    window.location.reload();
  }
}
export const acceptAll = () => savePreferences({ functional: true, analytics: true, marketing: true });
export const rejectAll = () => savePreferences(NONE);
export function openPreferencesModal() {
  load();
  state = { ...state, modalOpen: true };
  emit();
}
export function closePreferencesModal() {
  state = { ...state, modalOpen: false };
  emit();
}

/** React: re-renders when the choice or the Cookie settings window changes. */
export function useConsent() {
  const s = useSyncExternalStore(
    subscribe,
    () => (load(), state),
    () => SERVER,
  );
  return { ready: s.ready, choice: s.choice, consent: s.choice ? s.choice.categories : NONE, modalOpen: s.modalOpen };
}
