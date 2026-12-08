// api/auth.ts
import { BASE_URL } from "@/config";
import { UserProfile } from "@/types/user";

// The signed-in user, read once per session (see hooks/usePermissions)
let currentUserRequest: Promise<UserProfile> | null = null;

export function loadCurrentUserOnce(): Promise<UserProfile> {
  if (!currentUserRequest) {
    currentUserRequest = getCurrentUser().catch((error) => {
      currentUserRequest = null;
      throw error;
    });
  }
  return currentUserRequest;
}

export function forgetCurrentUser() {
  currentUserRequest = null;
}

export interface UserCreatePayload {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  institution: string;
}

/**
 * User login - stores access and refresh tokens
 */
export async function login(email: string, password: string, keepSignedIn = false) {
  const res = await fetch(`${BASE_URL}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
    credentials: "include",
    cache: "no-store",
    redirect: "follow",
  });

  const data = await res.json();

  if (!res.ok) {
    throw new Error(data.detail || "Login failed");
  }

  localStorage.setItem("accessToken", data.accessToken);
  if (data.refreshToken) {
    localStorage.setItem("refreshToken", data.refreshToken);
  }
  // A password session has no institution to sign out of
  localStorage.removeItem("signOutUrl");
  rememberSignInChoice(keepSignedIn);
  forgetCurrentUser();

  return data;
}

// Signing in with an institution's account (none until an administrator sets one up) --------------------------

export type SignInProvider = { key: string; label: string };

/** The institutions one may sign in with: the buttons of the sign-in page (none with an older API). */
export async function listSignInProviders(): Promise<SignInProvider[]> {
  try {
    const res = await fetch(`${BASE_URL}/auth/providers`, { cache: "no-store" });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

/** Where a provider's button sends the browser: the institution's sign-in page, then back to /auth/sso. */
export function signInWithProviderUrl(key: string): string {
  const back = `${window.location.origin}/auth/sso`;
  return `${BASE_URL}/auth/oidc/${encodeURIComponent(key)}/start?returnTo=${encodeURIComponent(back)}`;
}

/** The session for the one-time code the institution's sign-in came back with. */
export async function exchangeSignInCode(code: string) {
  const res = await fetch(`${BASE_URL}/auth/oidc/exchange`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code }),
    cache: "no-store",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.detail || "The sign-in could not be finished");
  localStorage.setItem("accessToken", data.accessToken);
  if (data.refreshToken) localStorage.setItem("refreshToken", data.refreshToken);
  if (data.signOutUrl) localStorage.setItem(SIGN_OUT_URL_KEY, data.signOutUrl);
  else localStorage.removeItem(SIGN_OUT_URL_KEY);
  // "Keep me logged in" was chosen before leaving for the institution's page
  markSignedInHere();
  forgetCurrentUser();
  return data;
}

/**
 * User registration
 */
export async function register(userData: UserCreatePayload) {
  const res = await fetch(`${BASE_URL}/auth/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(userData),
  });

  let data;
  try {
    data = await res.json();
  } catch {
    throw new Error("Server returned invalid response");
  }

  if (!res.ok) {
    throw new Error(data.detail || "Registration failed");
  }

  return data;
}

/**
 * Get stored access token
 */
export function getAccessToken(): string | null {
  return localStorage.getItem("accessToken");
}

/**
 * Get stored refresh token
 */
export function getRefreshToken(): string | null {
  return localStorage.getItem("refreshToken");
}

/**
 * Refresh access token using refresh token
 */
export async function refreshAccessToken(): Promise<string | null> {
  const refreshToken = getRefreshToken();
  if (!refreshToken) return null;

  const res = await fetch(`${BASE_URL}/auth/refresh`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token: refreshToken }),
    credentials: "include",
    cache: "no-store",
    redirect: "follow",
  });

  if (!res.ok) {
    logout(); // clear session if refresh fails
    return null;
  }

  const data = await res.json();
  if (data.accessToken) {
    localStorage.setItem("accessToken", data.accessToken);
    return data.accessToken;
  }

  return null;
}

/**
 * Get current user profile from backend
 */
export async function getCurrentUser() {
  const token = getAccessToken();
  if (!token) throw new Error("No token found");

  const res = await fetch(`${BASE_URL}/auth/me`, {
    headers: { Authorization: `Bearer ${token}` },
    credentials: "include",
    cache: "no-store",
    redirect: "follow",
  });

  const data = await res.json();

  if (!res.ok) {
    throw new Error(data.detail || "Failed to fetch user");
  }

  return data;
}

/**
 * Logout - clear tokens
 */
// After signing in with an institution: its address that ends its session in this browser (see logout)
const SIGN_OUT_URL_KEY = "signOutUrl";

/**
 * Sign out: forget the tokens and the cached user. Answers the institution's sign-out address when the session
 * came from one set up to sign out there too: the caller sends the browser there, so the next person at this
 * browser is asked who they are (else its button would let them in as the one before).
 */
export function logout(): string | null {
  const signOutUrl = localStorage.getItem(SIGN_OUT_URL_KEY);
  localStorage.removeItem("accessToken");
  localStorage.removeItem("refreshToken");
  localStorage.removeItem(SIGN_OUT_URL_KEY);
  localStorage.removeItem(KEEP_SIGNED_IN_KEY);
  try { sessionStorage.removeItem(TAB_SIGNED_IN_KEY); } catch { /* no session storage */ }
  forgetCurrentUser();
  return signOutUrl;
}

// "Keep me logged in" ----------------------------------------------------------------------------------------
// Ticked, the session outlives the browser. Not ticked, it ends when the browser is closed: a tab opened
// later finds no other open tab of this session and signs out. A session from before this choice existed is
// kept, as it always was.

const KEEP_SIGNED_IN_KEY = "keepSignedIn";
const TAB_SIGNED_IN_KEY = "signedInInThisTab";
const SESSION_CHANNEL = "scipionweb-session";
const OTHER_TABS_WAIT_MS = 300;

function markSignedInHere() {
  try { sessionStorage.setItem(TAB_SIGNED_IN_KEY, "1"); } catch { /* no session storage */ }
  answerOtherTabs();
}

/** Whether to keep the session after the browser is closed; set before signing in (also with an institution). */
export function rememberSignInChoice(keepSignedIn: boolean) {
  localStorage.setItem(KEEP_SIGNED_IN_KEY, keepSignedIn ? "1" : "0");
  markSignedInHere();
}

function signedInHere(): boolean {
  try { return sessionStorage.getItem(TAB_SIGNED_IN_KEY) === "1"; } catch { return false; }
}

let sessionChannel: BroadcastChannel | null = null;

/** A tab of the session tells a new tab that the browser was not closed. */
function answerOtherTabs() {
  if (sessionChannel || typeof BroadcastChannel === "undefined") return;
  sessionChannel = new BroadcastChannel(SESSION_CHANNEL);
  sessionChannel.onmessage = (event) => {
    if (event.data === "anyone signed in?" && signedInHere()) sessionChannel?.postMessage("signed in");
  };
}

function anotherTabIsSignedIn(): Promise<boolean> {
  if (typeof BroadcastChannel === "undefined") return Promise.resolve(false);
  return new Promise((resolve) => {
    const channel = new BroadcastChannel(SESSION_CHANNEL);
    const done = (answer: boolean) => {
      clearTimeout(timer);
      channel.close();
      resolve(answer);
    };
    const timer = setTimeout(() => done(false), OTHER_TABS_WAIT_MS);
    channel.onmessage = (event) => {
      if (event.data === "signed in") done(true);
    };
    channel.postMessage("anyone signed in?");
  });
}

/** On opening the app: signs out a session that was not to be kept if the browser was closed since. */
export async function endSessionIfBrowserWasClosed(): Promise<void> {
  answerOtherTabs();
  if (!getAccessToken() && !getRefreshToken()) return;
  if (localStorage.getItem(KEEP_SIGNED_IN_KEY) !== "0" || signedInHere()) return;
  if (await anotherTabIsSignedIn()) {
    markSignedInHere();
    return;
  }
  logout();
}

/**
 * Email verification
 */
export async function verifyEmail(code: string) {
  const res = await fetch(`${BASE_URL}/auth/verify`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    cache: "no-store",
    redirect: "follow",
    body: JSON.stringify({ code }),
  });

  const data = await res.json();

  if (!res.ok) {
    throw new Error(data.detail || "Verification failed");
  }

  return data;
}

/**
 * Resend verification code
 */
export async function resendVerificationCode(email: string) {
  const res = await fetch(`${BASE_URL}/auth/resend-code`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email }),
    credentials: "include",
    cache: "no-store",
    redirect: "follow",
  });

  const data = await res.json();

  if (!res.ok) {
    throw new Error(data.detail || "Failed to resend verification code");
  }

  return data;
}

/**
 * Get user profile
 */
export async function getUserProfile() {
  const token = getAccessToken();
  if (!token) throw new Error("No token found");

  const res = await fetch(`${BASE_URL}/auth/me`, {
    headers: { Authorization: `Bearer ${token}` },
    credentials: "include",
    cache: "no-store",
    redirect: "follow",
  });

  if (!res.ok) {
    throw new Error("Failed to fetch user profile");
  }

  return await res.json();
}

/**
 * Update user profile
 */
export async function updateUserProfile(data: Partial<UserProfile>) {
  const token = getAccessToken();
  if (!token) throw new Error("No token found");

  const res = await fetch(`${BASE_URL}/auth/me`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(data),
  });

  if (!res.ok) {
    throw new Error("Failed to update profile");
  }

  return await res.json();
}


/**
 * Change current user's password
 */
export async function changePassword(currentPassword: string, newPassword: string) {
  const res = await fetchWithAuth(`${BASE_URL}/auth/me/password`, {
    method: "PUT",
    body: JSON.stringify({ currentPassword, newPassword }),
  });

  let data: any = {};
  try {
    data = await res.json();
  } catch {
    // Keep default error message below.
  }

  if (!res.ok) {
    throw new Error(typeof data?.detail === "string" ? data.detail : "Failed to change password");
  }

  return data;
}


/**
 * Wrapper for fetch that automatically refreshes tokens on 401
 */
export async function fetchWithAuth(input: RequestInfo, init: RequestInit = {}): Promise<Response> {
  const token = getAccessToken();
  const headers = new Headers(init.headers || {});
  const method = (init.method || "GET").toUpperCase();
  const hasBody = !!init.body && method !== "GET" && method !== "HEAD";

  if (token && !headers.has("Authorization")) headers.set("Authorization", `Bearer ${token}`);
  if (hasBody && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  if (!headers.has("Accept")) headers.set("Accept", "*/*");

  // Defaults to "no-store" (unchanged behavior for every existing caller);
  // a caller can opt into normal browser HTTP caching (ETag revalidation,
  // etc.) by passing its own `cache` value explicitly.
  const req: RequestInit = { ...init, headers, credentials: "include", mode: "cors", cache: init.cache ?? "no-store", redirect: "follow" };

  let res = await fetch(input, req);
  if (res.status === 401) {
    const newToken = await refreshAccessToken();
    if (!newToken) { logout(); throw new Error("Session expired. Please login again."); }
    headers.set("Authorization", `Bearer ${newToken}`);
    res = await fetch(input, { ...req, headers });
  }
  return res;
}

async function postPublic(path: string, body: unknown, fallback: string): Promise<{ message: string }> {
  const res = await fetch(`${BASE_URL}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = Array.isArray(data?.detail)
      ? data.detail.map((item: any) => String(item?.msg || "").replace(/^Value error, /, "")).join(" ")
      : data?.detail;
    throw new Error(detail || fallback);
  }
  return data;
}

/** Whether a forgotten password can be reset by mail (the mail is on and the web's address set). */
export async function passwordResetAvailable(): Promise<boolean> {
  try {
    const res = await fetch(`${BASE_URL}/auth/password-reset`, { cache: "no-store" });
    return res.ok ? Boolean((await res.json())?.available) : false;
  } catch {
    return false;
  }
}

/** Ask for a link to choose a new password; answers the same whether the address has an account. */
export const forgotPassword = (email: string) =>
  postPublic("/auth/forgot-password", { email }, "The request did not go: try again");

/** Choose a new password with the token of the mailed link. */
export const resetPassword = (token: string, password: string) =>
  postPublic("/auth/reset-password", { token, password }, "The new password could not be set");
