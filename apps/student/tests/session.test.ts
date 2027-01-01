import { Session, type Transport, type TokenStore } from "../src/auth/session";
import { ApiError } from "../src/auth/transport";
import { clearReport, handReport, handedReport } from "../src/report/handoff";
import {
  clearStartRequest,
  readStartRequest,
  setStartRequest,
} from "../src/session/startRequest";

const notDeleted =
  "Your sign-in expired, so your account was not deleted. Sign in again to request deletion.";
const unconfirmed =
  "We couldn't confirm your deletion request because your sign-in ended. If you can still sign in, please request deletion again.";
const expired = "Your sign-in expired. Please sign in again.";
const signInFailed = "We couldn't sign you in. Please try again in a moment.";
const beingDeleted = "This account is being deleted, so you can't sign in to it.";
const deletionReceived =
  "We received your request to delete your account. Your account and saved scores will be permanently deleted within 30 days.";

// Moves the clock past the one-hour ID token lifetime so the next access token refreshes.
function expireIdToken() {
  const now = Date.now();
  jest.spyOn(Date, "now").mockReturnValue(now + 3600000);
}

afterEach(() => {
  jest.restoreAllMocks();
});

function setup() {
  let saved: string | null = null;
  const store: TokenStore = {
    read: async () => saved,
    write: async (v) => {
      saved = v;
    },
    clear: async () => {
      saved = null;
    },
  };
  const api = jest.fn<Promise<unknown>, Parameters<Transport>>(async (path) => {
    if (path === "/v1/access") return { state: "approved" };
    if (path.endsWith("/deletion")) return { accepted: true };
    if (path === "/v1/auth/google" || path === "/v1/auth/refresh")
      return {
        id_token: "id-token",
        refresh_token: "refresh-token",
        expires_in: 3600,
      };
    throw new ApiError(404);
  });
  return { session: new Session(api, store), api, store, saved: () => saved };
}

describe("student session", () => {
  it("does not sign out a newer session when an earlier deletion finishes", async () => {
    const { session, api } = setup();
    await session.signIn("first");
    let resolve!: (value: unknown) => void;
    api.mockImplementationOnce(
      () =>
        new Promise((r) => {
          resolve = r;
        }),
    );
    const deletion = session.deleteAccount(true);
    await Promise.resolve();
    await session.signIn("newer");
    resolve({ accepted: true });
    await deletion;
    expect(session.state.status).toBe("authenticated");
  });
  it("starts signed out and holds no account identifier", () => {
    expect(setup().session.state.status).toBe("anonymous");
  });
  it("authenticates with the server and persists only the refresh token", async () => {
    const { session, api, saved } = setup();
    await session.signIn("google-credential");
    expect(session.state).toEqual({
      status: "authenticated",
      account: expect.any(Number),
      access: "approved",
    });
    expect(api).toHaveBeenCalledWith("/v1/access", "GET", undefined, "id-token");
    expect(api).not.toHaveBeenCalledWith("/v1/me", expect.anything(), undefined, expect.anything());
    expect(saved()).toBe("refresh-token");
  });
  it("sends the web nonce with the credential, and nothing in its place without one", async () => {
    const { session, api, saved } = setup();
    await session.signIn("google-credential", "raw-nonce");
    expect(api).toHaveBeenCalledWith("/v1/auth/google", "POST", { credential: "google-credential", nonce: "raw-nonce" });
    expect(saved()).toBe("refresh-token");
    await session.signIn("google-credential");
    expect(api).toHaveBeenLastCalledWith("/v1/access", "GET", undefined, "id-token");
    expect(api.mock.calls.filter(([path]) => path === "/v1/auth/google")[1]).toEqual(["/v1/auth/google", "POST", { credential: "google-credential" }]);
  });
  it("clears credentials and hides protected state on sign-out", async () => {
    const { session, saved } = setup();
    await session.signIn("google-credential");
    await session.signOut();
    expect(session.state.status).toBe("anonymous");
    expect(saved()).toBeNull();
    await expect(session.accessToken()).rejects.toThrow();
  });
  describe("a start handed to the session screen", () => {
    afterEach(() => clearStartRequest());
    const startAs = async (session: Session) => {
      await session.signIn("google-credential");
      setStartRequest({ scenarioId: "crisis_risk", format: "text", optedIn: true });
    };
    it("is forgotten on sign-out, so the next student never inherits it", async () => {
      const { session } = setup();
      await startAs(session);
      await session.signOut();
      expect(readStartRequest()).toBeUndefined();
    });
    it("is forgotten when the account is deleted", async () => {
      const { session } = setup();
      await startAs(session);
      await session.deleteAccount(true);
      expect(readStartRequest()).toBeUndefined();
    });
    it("is forgotten when the sign-in expires", async () => {
      const { session, api } = setup();
      await startAs(session);
      expireIdToken();
      api.mockRejectedValueOnce(new ApiError(401));
      await expect(session.accessToken()).rejects.toThrow();
      expect(session.state.status).toBe("anonymous");
      expect(readStartRequest()).toBeUndefined();
    });
    it("stays while the student is still signed in", async () => {
      const { session } = setup();
      await startAs(session);
      await session.accessToken();
      expect(readStartRequest()).toEqual({ scenarioId: "crisis_risk", format: "text", optedIn: true });
    });
  });
  describe("a report handed to the report screen (#68, REP-1)", () => {
    afterEach(() => clearReport());
    const report = { kind: "report", document: { contract: "cst.report" } } as const;
    const handAs = async (session: Session) => {
      await session.signIn("google-credential");
      handReport(report);
    };
    it("is forgotten on sign-out, so the next student never opens it", async () => {
      const { session } = setup();
      await handAs(session);
      await session.signOut();
      expect(handedReport()).toBeUndefined();
    });
    it("is forgotten when the sign-in expires", async () => {
      const { session, api } = setup();
      await handAs(session);
      expireIdToken();
      api.mockRejectedValueOnce(new ApiError(401));
      await expect(session.accessToken()).rejects.toThrow();
      expect(handedReport()).toBeUndefined();
    });
    it("is forgotten when access stops being approved", async () => {
      const { session, api } = setup();
      await handAs(session);
      api.mockRejectedValueOnce(new ApiError(403, "access_denied"));
      await expect(session.protectedRequest("/v1/sessions/end", "POST", {})).rejects.toThrow();
      // The access screens re-read access; the report is gone even if it is approved again.
      expect(handedReport()).toBeUndefined();
    });
    it("stays while the same student is still approved", async () => {
      const { session } = setup();
      await handAs(session);
      await session.accessToken();
      expect(handedReport()).toEqual(report);
    });
  });
  it("requires explicit deletion confirmation and clears the session after acceptance", async () => {
    const { session, api, saved } = setup();
    await session.signIn("google-credential");
    await expect(session.deleteAccount(false)).rejects.toThrow();
    expect(
      api.mock.calls.filter(([p]) => p.endsWith("/deletion")),
    ).toHaveLength(0);
    await session.deleteAccount(true);
    expect(api).toHaveBeenCalledWith(
      "/v1/account/deletion",
      "POST",
      { confirmation: "DELETE" },
      "id-token",
    );
    expect(session.state.status).toBe("anonymous");
    expect(saved()).toBeNull();
  });
  it("does not claim deletion or sign out when the server rejects the request", async () => {
    const { session, api } = setup();
    await session.signIn("google-credential");
    api.mockRejectedValueOnce(new Error("unavailable"));
    await expect(session.deleteAccount(true)).rejects.toThrow();
    expect(session.state.status).toBe("authenticated");
  });
  it("discards a late sign-in response after sign-out", async () => {
    const { session, api, saved } = setup();
    let resolve!: (value: unknown) => void;
    api.mockImplementationOnce(
      () =>
        new Promise((r) => {
          resolve = r;
        }),
    );
    const pending = session.signIn("credential");
    await session.signOut();
    resolve({
      id_token: "late-id",
      refresh_token: "late-refresh",
      expires_in: 3600,
    });
    await pending;
    expect(session.state.status).toBe("anonymous");
    expect(saved()).toBeNull();
  });
  it("restores through a rotated refresh token and verifies the current user", async () => {
    const { session, store, api } = setup();
    await store.write("old-refresh");
    await session.restore();
    expect(api).toHaveBeenCalledWith("/v1/auth/refresh", "POST", {
      refresh_token: "old-refresh",
    });
    expect(session.state.status).toBe("authenticated");
    expect(await store.read()).toBe("refresh-token");
  });
  it("rejects malformed token responses and exposes no provider error details", async () => {
    const { session, api, saved } = setup();
    api.mockResolvedValueOnce({ id_token: "private-marker" });
    await session.signIn("credential");
    expect(session.state.status).toBe("error");
    expect(JSON.stringify(session.state)).not.toContain("private-marker");
    expect(saved()).toBeNull();
  });
  it("invalidates a failed restore", async () => {
    const { session, store, api } = setup();
    await store.write("revoked");
    api.mockRejectedValueOnce(new Error("private-provider-details"));
    await session.restore();
    expect(session.state.status).toBe("anonymous");
    expect(await store.read()).toBeNull();
  });
  it("coalesces an expired-token refresh and signs out on revocation", async () => {
    const { session, api } = setup();
    await session.signIn("credential");
    const realNow = Date.now();
    jest.spyOn(Date, "now").mockReturnValue(realNow + 3600000);
    try {
      const tokens = await Promise.all([
        session.accessToken(),
        session.accessToken(),
      ]);
      expect(tokens).toEqual(["id-token", "id-token"]);
      expect(
        api.mock.calls.filter(([path]) => path === "/v1/auth/refresh"),
      ).toHaveLength(1);
      jest.spyOn(Date, "now").mockReturnValue(realNow + 7200000);
      api.mockRejectedValueOnce(new Error("revoked"));
      await expect(session.accessToken()).rejects.toThrow("Sign in again");
      expect(session.state.status).toBe("anonymous");
    } finally {
      jest.restoreAllMocks();
    }
  });
  it("retains the deletion confirmation after the protected screen unmounts", async () => {
    const { session } = setup();
    await session.signIn("credential");
    await session.deleteAccount(true);
    expect(
      session.state.status === "anonymous" && session.state.notice,
    ).toBe(deletionReceived);
  });
});

describe("why the session ended", () => {
  const deletionCalls = (api: ReturnType<typeof setup>["api"]) =>
    api.mock.calls.filter(([path]) => path === "/v1/account/deletion");

  it("says the account was not deleted when the sign-in cannot be refreshed before the request", async () => {
    const { session, api, saved } = setup();
    await session.signIn("credential");
    expireIdToken();
    api.mockRejectedValueOnce(new ApiError(401));
    await expect(session.deleteAccount(true)).rejects.toThrow();
    expect(deletionCalls(api)).toHaveLength(0);
    expect(session.state).toEqual({ status: "anonymous", notice: notDeleted });
    expect(saved()).toBeNull();
  });

  it("says the request could not be confirmed when the deletion request itself returns 401", async () => {
    const { session, api, saved } = setup();
    await session.signIn("credential");
    api.mockRejectedValueOnce(new ApiError(401));
    await expect(session.deleteAccount(true)).rejects.toThrow();
    expect(deletionCalls(api)).toHaveLength(1);
    expect(session.state).toEqual({ status: "anonymous", notice: unconfirmed });
    expect(saved()).toBeNull();
  });

  it("keeps the student signed in when the deletion request fails for another reason", async () => {
    const { session, api, saved } = setup();
    await session.signIn("credential");
    api.mockRejectedValueOnce(new ApiError(503));
    await expect(session.deleteAccount(true)).rejects.toThrow();
    expect(session.state.status).toBe("authenticated");
    expect(saved()).toBe("refresh-token");
  });

  it("does not end a newer session when an earlier deletion request returns 401", async () => {
    const { session, api } = setup();
    await session.signIn("first");
    let reject!: (error: unknown) => void;
    api.mockImplementationOnce(
      () =>
        new Promise((_, r) => {
          reject = r;
        }),
    );
    const deletion = session.deleteAccount(true);
    await Promise.resolve();
    await session.signIn("newer");
    reject(new ApiError(401));
    await expect(deletion).rejects.toThrow();
    expect(session.state).toEqual({
      status: "authenticated",
      account: expect.any(Number),
      access: "approved",
    });
  });

  it("explains an expired sign-in when a token refresh is rejected", async () => {
    const { session, api } = setup();
    await session.signIn("credential");
    expireIdToken();
    api.mockRejectedValueOnce(new ApiError(401));
    await expect(session.accessToken()).rejects.toThrow("Sign in again.");
    expect(session.state).toEqual({ status: "anonymous", notice: expired });
  });

  it("explains an expired sign-in when a saved sign-in is rejected", async () => {
    const { session, store, api } = setup();
    await store.write("revoked");
    api.mockRejectedValueOnce(new ApiError(401));
    await session.restore();
    expect(session.state).toEqual({ status: "anonymous", notice: expired });
  });

  it("shows no notice when there was no saved sign-in to restore", async () => {
    const { session, api } = setup();
    await session.restore();
    expect(api).not.toHaveBeenCalled();
    expect(session.state).toEqual({ status: "anonymous" });
  });

  it("asks the student to try again when sign-in fails", async () => {
    const { session, api } = setup();
    api.mockRejectedValueOnce(new ApiError(503));
    await session.signIn("credential");
    expect(session.state).toEqual({ status: "error", error: signInFailed });
  });

  it.each([
    ["signing in", (session: Session) => session.signIn("credential")],
    [
      "restoring a saved sign-in",
      async (session: Session, store: TokenStore) => {
        await store.write("saved");
        await session.restore();
      },
    ],
  ])(
    "explains that the account is being deleted when %s hits a pending deletion",
    async (_, start) => {
      const { session, store, api, saved } = setup();
      api.mockRejectedValueOnce(new ApiError(403, "account_deletion_pending"));
      await start(session, store);
      expect(session.state).toEqual({ status: "error", error: beingDeleted });
      expect(saved()).toBeNull();
    },
  );

  it("explains that the account is being deleted when a token refresh hits a pending deletion", async () => {
    const { session, api } = setup();
    await session.signIn("credential");
    expireIdToken();
    api.mockRejectedValueOnce(new ApiError(403, "account_deletion_pending"));
    await expect(session.accessToken()).rejects.toThrow();
    expect(session.state).toEqual({ status: "error", error: beingDeleted });
  });

  it("does not explain a deliberate sign-out", async () => {
    const { session } = setup();
    await session.signIn("credential");
    await session.signOut();
    expect(session.state).toEqual({ status: "anonymous" });
  });
});
