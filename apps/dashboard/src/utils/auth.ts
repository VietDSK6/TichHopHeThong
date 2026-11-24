import { ErrorResponse, UserManager, WebStorageStateStore, type User } from 'oidc-client-ts';

const TAB_KEY = 'campusflow.tab';

/** Holds the lock for as long as this document lives. False when another tab holds it. */
const holdLock = (name: string): Promise<boolean> =>
	new Promise((resolve, reject) => {
		navigator.locks
			.request(name, { ifAvailable: true }, (lock) => {
				resolve(lock !== null);
				return lock ? new Promise<void>(() => undefined) : undefined;
			})
			.catch(reject);
	});

/** Duplicating a tab copies sessionStorage, including the ID that the first tab has locked. */
async function isDuplicatedTab(): Promise<boolean> {
	if (!('locks' in navigator)) return false;
	const known = sessionStorage.getItem(TAB_KEY);
	if (known && (await holdLock(TAB_KEY + known))) return false;
	const id = crypto.randomUUID();
	sessionStorage.setItem(TAB_KEY, id);
	await holdLock(TAB_KEY + id);
	return known !== null;
}

let site: Site.IConfig | undefined;
let manager: UserManager | undefined;

/** Which portal this origin is, and where the SSO lives. Loaded before the first render. */
export async function initSite(): Promise<Site.IConfig> {
	const response = await fetch('/app-config.json');
	if (!response.ok) throw new Error(`app-config.json: ${response.status}`);
	site = (await response.json()) as Site.IConfig;
	if (site.authMode === 'required') {
		const me = portalOf(site.portal);
		manager = new UserManager({
			authority: site.authority,
			client_id: me?.clientId ?? '',
			redirect_uri: `${window.location.origin}/auth/callback`,
			post_logout_redirect_uri: `${window.location.origin}/`,
			response_type: 'code', // authorization code with PKCE
			scope: 'openid',
			// Renewed below, so that every renewal in this tab goes through the same single flight.
			automaticSilentRenew: false,
			// Per tab and per origin; see ADR 0006 for what this does and does not protect against.
			userStore: new WebStorageStateStore({ store: window.sessionStorage }),
			stateStore: new WebStorageStateStore({ store: window.sessionStorage }),
		});
		manager.events.addAccessTokenExpiring(() => void renew());
		// A duplicated tab starts with a copy of the first tab's tokens, and a refresh token works
		// only once. The copy is dropped; the SSO then signs this tab in without asking anything.
		if (await isDuplicatedTab()) await manager.removeUser();
	}
	return site;
}

export function getSite(): Site.IConfig {
	if (!site) throw new Error('Site configuration is not loaded');
	return site;
}

export const portalOf = (id: Site.TPortal): Site.IPortal | undefined =>
	site?.portals.find((portal) => portal.id === id);

/** undefined when the lab runs in the emergency mode without SSO. */
export const getManager = (): UserManager | undefined => manager;

/** Signing out clears the local user first; that must not be taken for "please sign in again". */
let leaving = false;

/** Remember where the person was going, then leave for the shared login page. */
export async function signIn(): Promise<void> {
	if (leaving) return;
	const { pathname, search } = window.location;
	// The login page speaks the language chosen in the portal.
	const language = document.documentElement.lang === 'en' ? 'en' : 'vi';
	await manager?.signinRedirect({ state: { returnTo: pathname + search }, ui_locales: language });
}

/** Ends the shared session, not only this portal's. */
export async function signOut(): Promise<void> {
	leaving = true;
	try {
		await manager?.signoutRedirect();
	} catch (error) {
		// The SSO did not answer: the person is still signed in there, so do not pretend otherwise.
		leaving = false;
		throw error;
	}
}

type Renewal = { user: User | null; ended: boolean };
let renewing: Promise<Renewal> | undefined;

/** One renewal at a time: a refresh token can be used only once. A refused one is never retried. */
function renew(): Promise<Renewal> {
	renewing ??= (manager?.signinSilent() ?? Promise.resolve(null))
		.then(
			(user) => ({ user, ended: false }),
			// The SSO answered "this session is over". Anything else may be a passing network problem.
			(error: unknown) => ({ user: null, ended: error instanceof ErrorResponse }),
		)
		.then(async (renewal) => {
			if (renewal.ended && !leaving) await manager?.removeUser();
			return renewal;
		})
		.finally(() => (renewing = undefined));
	return renewing;
}

/** A token that is still good. */
export async function accessToken(): Promise<string | undefined> {
	if (!manager) return undefined;
	const user = await manager.getUser();
	if (user && !user.expired) return user.access_token;
	if (!user) return undefined;
	return (await renew()).user?.access_token;
}

/**
 * Ask the SSO whether the shared session still exists: someone may have signed out in another
 * portal. Access tokens already issued stay valid for the API until they expire (2 minutes).
 */
export async function checkSession(): Promise<void> {
	if (!manager || leaving || !(await manager.getUser())) return;
	await renew();
}

/** Only a path on this site; anything else could send the person elsewhere after login. */
export const safeReturnTo = (value: unknown): string =>
	typeof value === 'string' && /^\/(?![/\\])/.test(value) && !value.startsWith('/auth/') ? value : '/';
