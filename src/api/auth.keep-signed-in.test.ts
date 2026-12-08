import { afterEach, describe, expect, it, vi } from "vitest";

import { endSessionIfBrowserWasClosed, login, rememberSignInChoice } from "./auth";

function answer(body: unknown) {
    return Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } }));
}

async function signIn(keep: boolean) {
    vi.spyOn(globalThis, "fetch").mockImplementation(() => answer({ accessToken: "a", refreshToken: "r" }));
    await login("ana@example.org", "secret", keep);
}

/** The browser closed: this tab's session storage is gone and no other tab is open. */
function closeBrowser() {
    sessionStorage.clear();
}

describe("Keep me logged in", () => {
    afterEach(() => {
        vi.restoreAllMocks();
        localStorage.clear();
        sessionStorage.clear();
    });

    it("signs out a session not to be kept once the browser was closed", async () => {
        await signIn(false);
        await endSessionIfBrowserWasClosed();
        expect(localStorage.getItem("accessToken")).toBe("a");

        closeBrowser();
        await endSessionIfBrowserWasClosed();
        expect(localStorage.getItem("accessToken")).toBeNull();
        expect(localStorage.getItem("refreshToken")).toBeNull();
    });

    it("keeps a ticked session, and one from before the choice existed", async () => {
        await signIn(true);
        closeBrowser();
        await endSessionIfBrowserWasClosed();
        expect(localStorage.getItem("accessToken")).toBe("a");

        localStorage.removeItem("keepSignedIn");
        await endSessionIfBrowserWasClosed();
        expect(localStorage.getItem("accessToken")).toBe("a");
    });

    it("keeps the choice made before signing in with an institution", () => {
        rememberSignInChoice(true);
        expect(localStorage.getItem("keepSignedIn")).toBe("1");
        rememberSignInChoice(false);
        expect(localStorage.getItem("keepSignedIn")).toBe("0");
    });
});
